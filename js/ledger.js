import { accountById, ASSET_CLASSES, CASH_ACCOUNT_IDS, PREPAID_TYPES } from "./accounts.js";
import { markFutureScheduleSkipped } from "./loans.js";
import {
  addMonths,
  firstDayOfNextMonth,
  isValidDateString,
  monthIndexBetween,
  monthKey,
} from "./money.js";
import { assertDateOpen } from "./periods.js";
import { audit } from "./store.js";

export function newId(prefix = "id") {
  return `${prefix}_${crypto.randomUUID()}`;
}

function validateLines(lines) {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new Error("分录至少需要两条借贷行");
  }

  let debit = 0;
  let credit = 0;
  for (const line of lines) {
    const account = accountById(line.accountId);
    if (!account) throw new Error(`未知科目：${line.accountId}`);
    const lineDebit = Math.max(0, Math.round(Number(line.debit || 0)));
    const lineCredit = Math.max(0, Math.round(Number(line.credit || 0)));
    if (!lineDebit && !lineCredit) throw new Error("分录金额不能为零");
    debit += lineDebit;
    credit += lineCredit;
  }

  if (debit !== credit) {
    throw new Error(`借贷不平衡：借方 ${debit}，贷方 ${credit}`);
  }
  return { debit, credit };
}

export function postEntry(state, payload) {
  if (!isValidDateString(payload.date)) throw new Error("交易日期无效");
  assertDateOpen(state, payload.date);
  const { debit, credit } = validateLines(payload.lines);
  const entry = {
    id: newId("entry"),
    date: payload.date,
    description: payload.description || "未命名交易",
    kind: payload.kind || "expense",
    source: payload.source || "manual",
    cashFlowCategory: payload.cashFlowCategory || "noncash",
    tags: Array.isArray(payload.tags) ? payload.tags.filter(Boolean) : [],
    lines: payload.lines.map((line) => ({
      accountId: line.accountId,
      debit: Math.max(0, Math.round(Number(line.debit || 0))),
      credit: Math.max(0, Math.round(Number(line.credit || 0))),
    })),
    metadata: {
      ...(payload.metadata || {}),
      amountCents: payload.metadata?.amountCents ?? debit,
    },
    createdAt: new Date().toISOString(),
    reversalOf: payload.reversalOf || null,
    reversedBy: null,
  };

  state.entries.push(entry);
  audit(state, "post", `${entry.date} ${entry.description} ${debit / 100}元`);
  return entry;
}

export function postExpense(
  state,
  {
    date,
    amountCents,
    description,
    expenseAccountId,
    paymentAccountId,
    tags = [],
    source = "manual",
  },
) {
  const cashFlowCategory = paymentAccountId === "credit_card" ? "noncash" : "operating";
  return postEntry(state, {
    date,
    description,
    kind: "expense",
    source,
    cashFlowCategory,
    tags,
    lines: [
      { accountId: expenseAccountId, debit: amountCents, credit: 0 },
      { accountId: paymentAccountId, debit: 0, credit: amountCents },
    ],
    metadata: { amountCents, paymentAccountId },
  });
}

export function postIncome(
  state,
  {
    date,
    amountCents,
    description,
    incomeAccountId,
    paymentAccountId,
    tags = [],
    source = "manual",
  },
) {
  return postEntry(state, {
    date,
    description,
    kind: "income",
    source,
    cashFlowCategory: "operating",
    tags,
    lines: [
      { accountId: paymentAccountId, debit: amountCents, credit: 0 },
      { accountId: incomeAccountId, debit: 0, credit: amountCents },
    ],
    metadata: { amountCents, paymentAccountId },
  });
}

export function postTransfer(
  state,
  {
    date,
    amountCents,
    description,
    fromAccountId,
    toAccountId,
    source = "manual",
    investmentName = "",
  },
) {
  if (fromAccountId === toAccountId) throw new Error("转出和转入账户不能相同");
  const fromAccount = accountById(fromAccountId);
  const toAccount = accountById(toAccountId);
  if (!fromAccount || fromAccount.category !== "cash") {
    throw new Error("转出账户必须是现金账户");
  }
  if (!toAccount || !["cash", "investment"].includes(toAccount.category)) {
    throw new Error("目标账户必须是现金账户或投资资产");
  }
  const isInvestment = toAccount.category === "investment";
  return postEntry(state, {
    date,
    description,
    kind: isInvestment ? "investment_transfer" : "transfer",
    source,
    cashFlowCategory: isInvestment ? "investing" : "internal",
    tags: isInvestment ? ["投资"] : [],
    lines: [
      { accountId: toAccountId, debit: amountCents, credit: 0 },
      { accountId: fromAccountId, debit: 0, credit: amountCents },
    ],
    metadata: {
      amountCents,
      fromAccountId,
      toAccountId,
      transferSubtype: isInvestment ? "investment_transfer" : "cash_transfer",
      investmentName,
    },
  });
}

export function postAssetPurchase(
  state,
  {
    date,
    amountCents,
    description,
    assetClass,
    paymentAccountId,
    usefulLifeMonths,
    residualPercent = 0,
    source = "manual",
  },
) {
  const definition = ASSET_CLASSES[assetClass] || ASSET_CLASSES.other;
  const residualCents = Math.round(amountCents * (Number(residualPercent || 0) / 100));
  const cashFlowCategory = paymentAccountId === "credit_card" ? "noncash" : "investing";
  const entry = postEntry(state, {
    date,
    description,
    kind: "asset_purchase",
    source,
    cashFlowCategory,
    tags: ["资本支出"],
    lines: [
      { accountId: definition.accountId, debit: amountCents, credit: 0 },
      { accountId: paymentAccountId, debit: 0, credit: amountCents },
    ],
    metadata: { amountCents, paymentAccountId, assetClass },
  });

  const asset = {
    id: newId("asset"),
    name: description,
    assetClass,
    assetAccountId: definition.accountId,
    costCents: amountCents,
    residualCents,
    lifeMonths: Math.max(1, Math.round(Number(usefulLifeMonths || definition.defaultMonths))),
    purchaseDate: date,
    depreciationStartDate: firstDayOfNextMonth(date),
    paymentAccountId,
    purchaseEntryId: entry.id,
    status: "active",
    disposedAt: null,
    disposalProceedsCents: 0,
    disposalReason: "",
    disposalEntryId: null,
    impairmentCents: 0,
    impairmentDate: null,
    impairmentEntryId: null,
    impairmentReason: "",
    lastDepreciationMonth: null,
    notes: "",
  };
  state.assets.push(asset);
  entry.metadata.assetId = asset.id;
  return { entry, asset };
}

export function postPrepaidPurchase(
  state,
  {
    date,
    amountCents,
    description,
    prepaidType,
    paymentAccountId,
    months,
    source = "manual",
  },
) {
  const definition = PREPAID_TYPES[prepaidType] || PREPAID_TYPES.service;
  const lifeMonths = Math.max(1, Math.round(Number(months || definition.defaultMonths)));
  const endDate = addMonths(date, lifeMonths);
  const cashFlowCategory = paymentAccountId === "credit_card" ? "noncash" : "operating";
  const entry = postEntry(state, {
    date,
    description,
    kind: "prepaid_purchase",
    source,
    cashFlowCategory,
    tags: ["预付"],
    lines: [
      { accountId: definition.assetAccountId, debit: amountCents, credit: 0 },
      { accountId: paymentAccountId, debit: 0, credit: amountCents },
    ],
    metadata: { amountCents, paymentAccountId, prepaidType },
  });

  const prepaid = {
    id: newId("prepaid"),
    name: description,
    prepaidType,
    assetAccountId: definition.assetAccountId,
    expenseAccountId: definition.expenseAccountId,
    costCents: amountCents,
    months: lifeMonths,
    startDate: date,
    endDate,
    paymentAccountId,
    purchaseEntryId: entry.id,
    status: "active",
  };
  state.prepaids.push(prepaid);
  entry.metadata.prepaidId = prepaid.id;
  return { entry, prepaid };
}

export function postDebtPayment(
  state,
  {
    date,
    principalCents,
    interestCents = 0,
    description,
    liabilityAccountId,
    paymentAccountId,
    source = "manual",
  },
) {
  const total = principalCents + interestCents;
  if (total <= 0) throw new Error("还款金额不能为零");
  const lines = [
    { accountId: liabilityAccountId, debit: principalCents, credit: 0 },
    { accountId: paymentAccountId, debit: 0, credit: total },
  ];
  if (interestCents > 0) {
    lines.push({ accountId: "interest_expense", debit: interestCents, credit: 0 });
  }

  return postEntry(state, {
    date,
    description,
    kind: "debt_payment",
    source,
    cashFlowCategory: "financing",
    tags: ["债务"],
    lines,
    metadata: {
      amountCents: total,
      principalCents,
      interestCents,
      liabilityAccountId,
      paymentAccountId,
    },
  });
}

export function postLoanPayment(
  state,
  {
    loanId,
    date,
    paymentCents,
    principalCents,
    interestCents,
    feeCents = 0,
    paymentAccountId,
    liabilityAccountId,
    scheduleSequence = null,
    description = "",
    note = "",
    early = false,
    source = "manual",
  },
) {
  const loan = (state.loans || []).find((item) => item.id === loanId);
  if (!loan) throw new Error("找不到借款卡片");
  if (loan.status === "paid_off") throw new Error("借款已经结清");
  if (loan.status === "cancelled") throw new Error("借款已经取消");
  if (!Number.isInteger(principalCents) || principalCents < 0) throw new Error("本金金额无效");
  if (!Number.isInteger(interestCents) || interestCents < 0) throw new Error("利息金额无效");
  if (!Number.isInteger(feeCents) || feeCents < 0) throw new Error("手续费金额无效");
  const remainingBefore = Number(loan.remainingPrincipalCents ?? loan.principalCents);
  if (!Number.isInteger(remainingBefore) || remainingBefore < 0) {
    throw new Error("借款剩余本金无效");
  }
  if (principalCents > remainingBefore) throw new Error("还款本金不能超过剩余本金");

  let scheduleItem = null;
  if (early) {
    if (principalCents !== remainingBefore) {
      throw new Error("提前结清必须一次偿还全部剩余本金");
    }
  } else {
    const schedule = Array.isArray(loan.generatedSchedule) ? loan.generatedSchedule : [];
    scheduleItem = scheduleSequence
      ? schedule.find((item) => item.sequence === scheduleSequence)
      : schedule.find((item) => ["planned", "partial"].includes(item.status));
    if (!scheduleItem) throw new Error("找不到待还期次");
    if (!["planned", "partial"].includes(scheduleItem.status)) {
      throw new Error("该期次已经还款或跳过，请勿重复提交");
    }
    if (
      (state.loanPayments || []).some(
        (payment) =>
          payment.loanId === loanId &&
          payment.scheduleSequence === scheduleItem.sequence,
      )
    ) {
      throw new Error("该期次已经存在还款记录，请勿重复提交");
    }
    if (principalCents !== scheduleItem.principalCents) {
      throw new Error("偿还本金必须与当前期还款计划一致");
    }
  }
  const total = principalCents + interestCents + feeCents;
  if (total !== paymentCents || total <= 0) throw new Error("还款总额与本金、利息和手续费不一致");

  const lines = [
    { accountId: liabilityAccountId || loan.liabilityAccountId, debit: principalCents, credit: 0 },
    { accountId: paymentAccountId, debit: 0, credit: total },
  ];
  if (interestCents) lines.push({ accountId: "interest_expense", debit: interestCents, credit: 0 });
  if (feeCents) lines.push({ accountId: "loan_fee_expense", debit: feeCents, credit: 0 });

  const entry = postEntry(state, {
    date,
    description: description || `偿还${loan.name}`,
    kind: "loan_payment",
    source,
    cashFlowCategory: "financing",
    tags: ["借款", early ? "提前还款" : "正常还款"].filter(Boolean),
    lines,
    metadata: {
      amountCents: total,
      loanId,
      principalCents,
      interestCents,
      feeCents,
      paymentAccountId,
    },
  });

  loan.remainingPrincipalCents = Math.max(0, remainingBefore - principalCents);
  loan.updatedAt = new Date().toISOString();
  if (scheduleItem) {
    scheduleItem.status = "paid";
    scheduleItem.entryId = entry.id;
    scheduleItem.principalCents = principalCents;
    scheduleItem.interestCents = interestCents;
    scheduleItem.paymentCents = total;
    scheduleItem.remainingPrincipalCents = loan.remainingPrincipalCents;
  }
  if (early || loan.remainingPrincipalCents === 0) {
    markFutureScheduleSkipped(loan, "0000-00-00");
  }
  if (loan.remainingPrincipalCents === 0) loan.status = "paid_off";

  state.loanPayments.push({
    id: crypto.randomUUID(),
    loanId,
    date,
    paymentCents: total,
    principalCents,
    interestCents,
    feeCents,
    entryId: entry.id,
    scheduleSequence: scheduleItem?.sequence || null,
    note,
    createdAt: new Date().toISOString(),
  });
  return entry;
}

export function postEquityContribution(
  state,
  { date, amountCents, description, paymentAccountId, source = "manual", note = "" },
) {
  return postEntry(state, {
    date,
    description: description || "资本性投入",
    kind: "equity_contribution",
    source,
    cashFlowCategory: "financing",
    tags: ["权益"],
    lines: [
      { accountId: paymentAccountId, debit: amountCents, credit: 0 },
      { accountId: "equity_contribution", debit: 0, credit: amountCents },
    ],
    metadata: { amountCents, paymentAccountId, note },
  });
}

export function postEquityWithdrawal(
  state,
  { date, amountCents, description, paymentAccountId, source = "manual", note = "" },
) {
  return postEntry(state, {
    date,
    description: description || "资本性提款",
    kind: "equity_withdrawal",
    source,
    cashFlowCategory: "financing",
    tags: ["权益"],
    lines: [
      { accountId: "equity_withdrawal", debit: amountCents, credit: 0 },
      { accountId: paymentAccountId, debit: 0, credit: amountCents },
    ],
    metadata: { amountCents, paymentAccountId, note },
  });
}

export function postAssetRevaluation(
  state,
  { date, amountCents, description, assetAccountId = "investment_asset", source = "manual" },
) {
  if (!amountCents) throw new Error("重估金额不能为零");
  const increase = amountCents > 0;
  return postEntry(state, {
    date,
    description: description || (increase ? "资产重估增加" : "资产重估减少"),
    kind: "asset_revaluation",
    source,
    cashFlowCategory: "noncash",
    tags: ["重估"],
    lines: increase
      ? [
          { accountId: assetAccountId, debit: amountCents, credit: 0 },
          { accountId: "equity_revaluation", debit: 0, credit: amountCents },
        ]
      : [
          { accountId: "equity_revaluation", debit: Math.abs(amountCents), credit: 0 },
          { accountId: assetAccountId, debit: 0, credit: Math.abs(amountCents) },
        ],
    metadata: { amountCents: Math.abs(amountCents), assetAccountId },
  });
}

export function postOpeningBalance(state, balances) {
  const existing = state.entries.find((entry) => entry.kind === "opening");
  if (existing) throw new Error("期初余额已经设置");

  const lines = [];
  let assetTotal = 0;
  let liabilityTotal = 0;

  const assetAccounts = ["cash", "bank", "wechat", "alipay", "money_fund", "investment_asset"];
  const liabilityAccounts = ["credit_card", "loan", "other_payable"];

  for (const accountId of assetAccounts) {
    const amount = Math.max(0, Math.round(Number(balances[accountId] || 0)));
    if (amount) {
      lines.push({ accountId, debit: amount, credit: 0 });
      assetTotal += amount;
    }
  }
  for (const accountId of liabilityAccounts) {
    const amount = Math.max(0, Math.round(Number(balances[accountId] || 0)));
    if (amount) {
      lines.push({ accountId, debit: 0, credit: amount });
      liabilityTotal += amount;
    }
  }

  const difference = assetTotal - liabilityTotal;
  if (difference > 0) {
    lines.push({ accountId: "opening_equity", debit: 0, credit: difference });
  } else if (difference < 0) {
    lines.push({ accountId: "opening_equity", debit: Math.abs(difference), credit: 0 });
  }

  if (lines.length < 2) throw new Error("请至少填写一个期初余额");
  return postEntry(state, {
    date: "2000-01-01",
    description: "期初余额",
    kind: "opening",
    source: "manual",
    cashFlowCategory: "internal",
    lines,
    metadata: { amountCents: assetTotal },
  });
}

export function reverseEntry(state, entryId) {
  const original = state.entries.find((entry) => entry.id === entryId);
  if (!original) throw new Error("找不到原交易");
  if (original.reversedBy) throw new Error("该交易已经冲销");
  if (original.kind === "reversal") throw new Error("冲销记录不能再冲销");
  if (original.metadata?.assetId || original.metadata?.prepaidId) {
    throw new Error("资产和预付交易暂不支持直接冲销");
  }

  const reversal = postEntry(state, {
    date: original.date,
    description: `冲销：${original.description}`,
    kind: "reversal",
    source: "manual",
    cashFlowCategory: original.cashFlowCategory,
    tags: ["冲销"],
    lines: original.lines.map((line) => ({
      accountId: line.accountId,
      debit: line.credit,
      credit: line.debit,
    })),
    metadata: { amountCents: original.metadata?.amountCents || 0 },
    reversalOf: original.id,
  });
  original.reversedBy = reversal.id;
  return reversal;
}

function isUnreversedAdjustment(state, adjustmentKey) {
  return state.entries.some(
    (entry) => entry.metadata?.adjustmentKey === adjustmentKey && !entry.reversedBy,
  );
}

export function assetAccumulatedDepreciation(state, assetId, endDate = null) {
  return state.entries
    .filter(
      (entry) =>
        entry.kind === "depreciation" &&
        entry.metadata?.assetId === assetId &&
        !entry.reversedBy &&
        (!endDate || entry.date <= endDate),
    )
    .reduce((total, entry) => {
      const line = entry.lines.find((item) => item.accountId === "accumulated_depreciation");
      return total + Math.max(0, Number(line?.credit || 0) - Number(line?.debit || 0));
    }, 0);
}

export function assetAccumulatedImpairment(state, assetId, endDate = null) {
  return state.entries
    .filter(
      (entry) =>
        entry.kind === "asset_impairment" &&
        entry.metadata?.assetId === assetId &&
        !entry.reversedBy &&
        (!endDate || entry.date <= endDate),
    )
    .reduce((total, entry) => {
      const line = entry.lines.find((item) => item.accountId === "accumulated_impairment");
      return total + Math.max(0, Number(line?.credit || 0) - Number(line?.debit || 0));
    }, 0);
}

export function getAssetNetBookValue(state, asset, endDate = "9999-12-31") {
  return Math.max(
    0,
    asset.costCents -
      assetAccumulatedDepreciation(state, asset.id, endDate) -
      assetAccumulatedImpairment(state, asset.id, endDate),
  );
}

export function getAssetMonthlyDepreciationForMonth(state, asset, targetMonthKey) {
  if (asset.status !== "active") return 0;
  if (asset.disposedAt && targetMonthKey >= asset.disposedAt.slice(0, 7)) return 0;

  const index = monthIndexBetween(asset.depreciationStartDate, targetMonthKey);
  if (index < 0 || index >= asset.lifeMonths) return 0;
  if (isUnreversedAdjustment(state, `dep:${asset.id}:${targetMonthKey}`)) return 0;

  const monthStart = `${targetMonthKey}-01`;
  const impairmentCents = assetAccumulatedImpairment(
    state,
    asset.id,
    `${targetMonthKey}-31`,
  );
  const depreciable = asset.costCents - asset.residualCents;

  if (impairmentCents <= 0) {
    const regular = Math.round(depreciable / asset.lifeMonths);
    return index === asset.lifeMonths - 1
      ? Math.max(0, depreciable - regular * (asset.lifeMonths - 1))
      : Math.max(0, regular);
  }

  const postedCount = state.entries.filter(
    (entry) =>
      entry.kind === "depreciation" &&
      entry.metadata?.assetId === asset.id &&
      !entry.reversedBy &&
      entry.date < monthStart,
  ).length;
  const remainingMonths = asset.lifeMonths - postedCount;
  if (remainingMonths <= 0) return 0;
  const accumulated = assetAccumulatedDepreciation(state, asset.id, `${targetMonthKey}-01`);
  const remainingBase = asset.costCents - asset.residualCents - accumulated - impairmentCents;
  if (remainingBase <= 0) return 0;
  return remainingMonths === 1 ? remainingBase : Math.round(remainingBase / remainingMonths);
}

function postAssetDepreciation(state, asset, targetMonthKey) {
  const adjustmentKey = `dep:${asset.id}:${targetMonthKey}`;
  if (isUnreversedAdjustment(state, adjustmentKey) || asset.status !== "active") return null;

  const amount = getAssetMonthlyDepreciationForMonth(state, asset, targetMonthKey);
  if (amount <= 0) return null;

  return postEntry(state, {
    date: `${targetMonthKey}-01`,
    description: `${asset.name} 折旧`,
    kind: "depreciation",
    source: "adjustment",
    cashFlowCategory: "noncash",
    tags: ["折旧"],
    lines: [
      { accountId: "depreciation_expense", debit: amount, credit: 0 },
      { accountId: "accumulated_depreciation", debit: 0, credit: amount },
    ],
    metadata: {
      amountCents: amount,
      assetId: asset.id,
      adjustmentKey,
    },
  });
}

export function postAssetImpairment(
  state,
  {
    assetId,
    date,
    amountCents,
    reason = "",
    source = "manual",
  },
) {
  const asset = state.assets.find((item) => item.id === assetId);
  if (!asset) throw new Error("找不到资产卡片");
  if (asset.status !== "active") throw new Error("已处置资产不能减值");
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error("减值金额必须大于零");
  const netBookValue = getAssetNetBookValue(state, asset, date);
  if (amountCents > netBookValue) throw new Error("减值金额不能超过当前账面价值");

  const entry = postEntry(state, {
    date,
    description: `${asset.name} 减值`,
    kind: "asset_impairment",
    source,
    cashFlowCategory: "noncash",
    tags: ["资产减值"],
    lines: [
      { accountId: "asset_impairment_loss", debit: amountCents, credit: 0 },
      { accountId: "accumulated_impairment", debit: 0, credit: amountCents },
    ],
    metadata: { amountCents, assetId, reason },
  });
  asset.impairmentDate = date;
  asset.impairmentEntryId = entry.id;
  asset.impairmentReason = reason;
  asset.impairmentCents = assetAccumulatedImpairment(state, asset.id, date);
  return { entry, asset, netBookValueAfterCents: netBookValue - amountCents };
}

function assertNoDisposalMonthDepreciation(state, asset, date) {
  const disposalMonth = date.slice(0, 7);
  const depreciation = state.entries.find(
    (entry) =>
      entry.kind === "depreciation" &&
      entry.metadata?.assetId === asset.id &&
      !entry.reversedBy &&
      entry.date.startsWith(disposalMonth),
  );
  if (depreciation) {
    throw new Error("处置当月已经计提折旧，请先在日记账中冲销该月折旧");
  }
}

function disposeAsset(
  state,
  {
    assetId,
    date,
    proceedsCents,
    reason = "",
    paymentAccountId = "bank",
    status = "sold",
    source = "manual",
  },
) {
  const asset = state.assets.find((item) => item.id === assetId);
  if (!asset) throw new Error("找不到资产卡片");
  if (asset.status !== "active") throw new Error("该资产已经处置");
  if (!Number.isInteger(proceedsCents) || proceedsCents < 0) throw new Error("处置收入不能为负");
  assertNoDisposalMonthDepreciation(state, asset, date);

  const accumulatedDepreciation = assetAccumulatedDepreciation(state, asset.id, date);
  const accumulatedImpairment = assetAccumulatedImpairment(state, asset.id, date);
  const netBookValue = Math.max(
    0,
    asset.costCents - accumulatedDepreciation - accumulatedImpairment,
  );
  const gain = proceedsCents - netBookValue;
  const lines = [
    {
      accountId: "accumulated_depreciation",
      debit: accumulatedDepreciation,
      credit: 0,
    },
    {
      accountId: "accumulated_impairment",
      debit: accumulatedImpairment,
      credit: 0,
    },
    { accountId: asset.assetAccountId, debit: 0, credit: asset.costCents },
  ].filter((line) => line.debit || line.credit);

  if (proceedsCents > 0) {
    lines.push({ accountId: paymentAccountId, debit: proceedsCents, credit: 0 });
  }
  if (gain > 0) {
    lines.push({ accountId: "asset_disposal_gain", debit: 0, credit: gain });
  } else if (gain < 0) {
    lines.push({ accountId: "asset_disposal_loss", debit: Math.abs(gain), credit: 0 });
  }

  const entry = postEntry(state, {
    date,
    description: status === "scrapped" ? `${asset.name} 报废` : `${asset.name} 出售`,
    kind: status === "scrapped" ? "asset_scrap" : "asset_sale",
    source,
    cashFlowCategory: proceedsCents > 0 ? "investing" : "noncash",
    tags: [status === "scrapped" ? "报废" : "资产出售"],
    lines,
    metadata: {
      amountCents: proceedsCents,
      assetId,
      netBookValueCents: netBookValue,
      gainCents: gain,
      proceedsCents,
    },
  });
  asset.status = status;
  asset.disposedAt = date;
  asset.disposalProceedsCents = proceedsCents;
  asset.disposalReason = reason;
  asset.disposalEntryId = entry.id;
  asset.lastDepreciationMonth = state.entries
    .filter(
      (item) =>
        item.kind === "depreciation" &&
        item.metadata?.assetId === asset.id &&
        !item.reversedBy,
    )
    .map((item) => item.date.slice(0, 7))
    .sort()
    .at(-1) || null;
  return { entry, asset, gainCents: gain, netBookValueCents: netBookValue };
}

export function postAssetSale(
  state,
  {
    assetId,
    date,
    proceedsCents,
    reason = "",
    paymentAccountId = "bank",
    source = "manual",
  },
) {
  return disposeAsset(state, {
    assetId,
    date,
    proceedsCents,
    reason,
    paymentAccountId,
    status: "sold",
    source,
  });
}

export function postAssetScrap(
  state,
  {
    assetId,
    date,
    proceedsCents = 0,
    reason = "",
    paymentAccountId = "bank",
    source = "manual",
  },
) {
  return disposeAsset(state, {
    assetId,
    date,
    proceedsCents,
    reason,
    paymentAccountId,
    status: "scrapped",
    source,
  });
}

function postPrepaidAmortization(state, prepaid, targetMonthKey) {
  const adjustmentKey = `amort:${prepaid.id}:${targetMonthKey}`;
  if (isUnreversedAdjustment(state, adjustmentKey) || prepaid.status !== "active") return null;

  const index = monthIndexBetween(prepaid.startDate, targetMonthKey);
  if (index < 0 || index >= prepaid.months) return null;

  const regular = Math.round(prepaid.costCents / prepaid.months);
  const amount =
    index === prepaid.months - 1
      ? prepaid.costCents - regular * (prepaid.months - 1)
      : regular;
  if (amount <= 0) return null;

  return postEntry(state, {
    date: `${targetMonthKey}-01`,
    description: `${prepaid.name} 摊销`,
    kind: "amortization",
    source: "adjustment",
    cashFlowCategory: "noncash",
    tags: ["摊销"],
    lines: [
      { accountId: prepaid.expenseAccountId, debit: amount, credit: 0 },
      { accountId: prepaid.assetAccountId, debit: 0, credit: amount },
    ],
    metadata: {
      amountCents: amount,
      prepaidId: prepaid.id,
      adjustmentKey,
    },
  });
}

export function postPeriodAdjustments(state, targetMonthKey) {
  assertDateOpen(state, `${targetMonthKey}-01`);
  let count = 0;
  for (const asset of state.assets) {
    if (postAssetDepreciation(state, asset, targetMonthKey)) count += 1;
  }
  for (const prepaid of state.prepaids) {
    if (postPrepaidAmortization(state, prepaid, targetMonthKey)) count += 1;
  }
  return count;
}

export function prepaidRemaining(state, prepaidId) {
  const prepaid = state.prepaids.find((item) => item.id === prepaidId);
  if (!prepaid) return 0;
  return state.entries
    .filter(
      (entry) =>
        entry.metadata?.prepaidId === prepaidId &&
        ["prepaid_purchase", "amortization", "reversal"].includes(entry.kind),
    )
    .reduce((total, entry) => {
      const line = entry.lines.find((item) => item.accountId === prepaid.assetAccountId);
      return total + Number(line?.debit || 0) - Number(line?.credit || 0);
    }, 0);
}

export function currentAssetMonthlyDepreciation(asset) {
  const depreciable = asset.costCents - asset.residualCents;
  return Math.round(depreciable / asset.lifeMonths);
}

export function currentPrepaidMonthlyAmortization(prepaid) {
  return Math.round(prepaid.costCents / prepaid.months);
}

export function accountBalanceAt(state, accountId, endDate) {
  const account = accountById(accountId);
  if (!account) return 0;

  let debit = 0;
  let credit = 0;
  for (const entry of state.entries) {
    if (entry.date > endDate) continue;
    for (const line of entry.lines) {
      if (line.accountId !== accountId) continue;
      debit += Number(line.debit || 0);
      credit += Number(line.credit || 0);
    }
  }
  return account.normal === "debit" ? debit - credit : credit - debit;
}

export function cashBalanceAt(state, endDate) {
  return [...CASH_ACCOUNT_IDS].reduce(
    (total, accountId) => total + accountBalanceAt(state, accountId, endDate),
    0,
  );
}

export function targetMonthKeyForDate(date) {
  return monthKey(date);
}
