import { ASSET_CLASSES } from "./accounts.js";
import { accountBalanceAt, postEntry, postExpense, postTransfer } from "./ledger.js";
import { firstDayOfNextMonth, monthBounds, parseLocalDate } from "./money.js";

export function createReserveCard(state, input) {
  if (!input.name || !String(input.name).trim()) throw new Error("储备名称不能为空");
  if (!Number.isInteger(input.targetCents) || input.targetCents <= 0) {
    throw new Error("储备目标金额必须大于零");
  }
  if (!input.targetDate) throw new Error("请选择目标日期");
  const createdAt = new Date().toISOString();
  if (parseLocalDate(input.targetDate) < new Date(createdAt.slice(0, 10))) {
    throw new Error("目标日期不能早于创建日期");
  }
  const reserve = {
    id: crypto.randomUUID(),
    name: String(input.name).trim(),
    category: input.category || "other",
    targetCents: input.targetCents,
    targetDate: input.targetDate,
    defaultMonthlyPlanCents: Math.max(0, Math.round(Number(input.defaultMonthlyPlanCents || 0))),
    linkedCashAccountId: input.linkedCashAccountId || "reserve_cash",
    fundingMode: input.fundingMode || "memo",
    priority: input.priority || "normal",
    status: "active",
    notes: input.notes || "",
    createdAt,
    updatedAt: createdAt,
  };
  state.reserveCards.push(reserve);
  return reserve;
}

export function getReserveMovements(state, reserveId) {
  return (state.reserveMovements || [])
    .filter((movement) => movement.reserveId === reserveId)
    .sort((a, b) => `${b.date}${b.createdAt}`.localeCompare(`${a.date}${a.createdAt}`));
}

export function getReserveBalance(state, reserveId) {
  return getReserveMovements(state, reserveId).reduce((balance, movement) => {
    if (movement.type === "contribution") return balance + movement.amountCents;
    if (movement.type === "adjustment") return balance + movement.amountCents;
    if (["use", "release", "withdraw"].includes(movement.type)) {
      return balance - movement.amountCents;
    }
    return balance;
  }, 0);
}

export function getReserveTotal(state) {
  return (state.reserveCards || [])
    .filter((reserve) => reserve.status !== "cancelled")
    .reduce((sum, reserve) => sum + Math.max(0, getReserveBalance(state, reserve.id)), 0);
}

export function getReserveSummary(state, reserveId) {
  const reserve = (state.reserveCards || []).find((item) => item.id === reserveId);
  if (!reserve) throw new Error("找不到储备卡片");
  const movements = getReserveMovements(state, reserveId);
  const balanceCents = getReserveBalance(state, reserveId);
  const fundedCents = movements
    .filter((movement) => movement.type === "contribution")
    .reduce((sum, movement) => sum + movement.amountCents, 0);
  const usedCents = movements
    .filter((movement) => movement.type === "use")
    .reduce((sum, movement) => sum + movement.amountCents, 0);
  const remainingCents = Math.max(0, reserve.targetCents - balanceCents);
  const now = new Date();
  const target = parseLocalDate(reserve.targetDate);
  const monthsRemaining = Math.max(
    1,
    (target.getFullYear() - now.getFullYear()) * 12 + target.getMonth() - now.getMonth() + 1,
  );
  const targetReached = balanceCents >= reserve.targetCents;

  return {
    balanceCents,
    targetCents: reserve.targetCents,
    remainingCents,
    usedCents,
    fundedCents,
    progressPercent: Math.min(100, Math.round((balanceCents / reserve.targetCents) * 100)),
    monthsRemaining,
    requiredMonthlyCents: targetReached ? 0 : Math.ceil(remainingCents / monthsRemaining),
    status: reserve.status,
    isOverTarget: balanceCents > reserve.targetCents,
  };
}

function addMovement(state, reserve, movementInput) {
  const movement = {
    id: crypto.randomUUID(),
    reserveId: reserve.id,
    date: movementInput.date,
    type: movementInput.type,
    amountCents: Math.round(Number(movementInput.amountCents || 0)),
    fundingMode: movementInput.fundingMode || reserve.fundingMode,
    entryId: movementInput.entryId || null,
    linkedEntryId: movementInput.linkedEntryId || null,
    note: movementInput.note || "",
    createdAt: new Date().toISOString(),
  };
  state.reserveMovements.push(movement);
  reserve.updatedAt = movement.createdAt;
  const summary = getReserveSummary(state, reserve.id);
  if (summary.balanceCents >= reserve.targetCents && reserve.status === "active") {
    reserve.status = "completed";
  }
  return movement;
}

export function contributeToReserve(
  state,
  { reserveId, date, amountCents, fundingMode, fromAccountId = "bank", note = "", source = "manual" },
) {
  const reserve = state.reserveCards.find((item) => item.id === reserveId);
  if (!reserve) throw new Error("找不到储备卡片");
  if (reserve.status === "cancelled") throw new Error("已取消的储备不能继续存入");
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error("存入金额必须大于零");

  let entry = null;
  if ((fundingMode || reserve.fundingMode) === "transfer") {
    if (!reserve.linkedCashAccountId) throw new Error("专项储备账户不能为空");
    entry = postTransfer(state, {
      date,
      amountCents,
      description: `存入${reserve.name}`,
      fromAccountId,
      toAccountId: reserve.linkedCashAccountId,
      source,
    });
  }
  if (reserve.status === "completed") reserve.status = "active";
  return addMovement(state, reserve, {
    date,
    type: "contribution",
    amountCents,
    fundingMode: fundingMode || reserve.fundingMode,
    entryId: entry?.id,
    note,
  });
}

export function releaseReserve(state, { reserveId, date, amountCents, note = "" }) {
  const reserve = state.reserveCards.find((item) => item.id === reserveId);
  if (!reserve) throw new Error("找不到储备卡片");
  const balance = getReserveBalance(state, reserveId);
  if (amountCents <= 0 || amountCents > balance) throw new Error("取消用途金额不能超过当前余额");
  return addMovement(state, reserve, {
    date,
    type: "release",
    amountCents,
    note,
  });
}

export function withdrawReserve(
  state,
  { reserveId, date, amountCents, toAccountId = "bank", note = "", source = "manual" },
) {
  const reserve = state.reserveCards.find((item) => item.id === reserveId);
  if (!reserve) throw new Error("找不到储备卡片");
  if (reserve.fundingMode !== "transfer") {
    throw new Error("仅指定用途的储备没有真实专户资金，请使用取消用途");
  }
  const balance = getReserveBalance(state, reserveId);
  if (amountCents <= 0 || amountCents > balance) throw new Error("转回金额不能超过当前余额");
  const accountBalance = accountBalanceAt(state, reserve.linkedCashAccountId, date);
  if (amountCents > accountBalance) {
    throw new Error("转回金额不能超过专户实际可用余额");
  }
  const entry = postTransfer(state, {
    date,
    amountCents,
    description: `转回${reserve.name}`,
    fromAccountId: reserve.linkedCashAccountId,
    toAccountId,
    source,
  });
  return addMovement(state, reserve, {
    date,
    type: "withdraw",
    amountCents,
    entryId: entry.id,
    note,
  });
}

export function adjustReserve(state, { reserveId, date, amountCents, note = "" }) {
  const reserve = state.reserveCards.find((item) => item.id === reserveId);
  if (!reserve) throw new Error("找不到储备卡片");
  if (!Number.isInteger(amountCents) || amountCents === 0) throw new Error("调整金额不能为零");
  if (getReserveBalance(state, reserveId) + amountCents < 0) {
    throw new Error("调整后储备余额不能为负");
  }
  return addMovement(state, reserve, {
    date,
    type: "adjustment",
    amountCents,
    note,
  });
}

export function useReserveForExpense(
  state,
  {
    reserveId,
    date,
    amountCents,
    description,
    expenseAccountId,
    paymentAccountId,
    note = "",
    source = "manual",
  },
) {
  const reserve = state.reserveCards.find((item) => item.id === reserveId);
  if (!reserve) throw new Error("找不到储备卡片");
  if (amountCents <= 0) throw new Error("使用金额必须大于零");
  const balance = getReserveBalance(state, reserveId);
  const entry = postExpense(state, {
    date,
    amountCents,
    description,
    expenseAccountId,
    paymentAccountId,
    tags: ["储备使用"],
    source,
  });
  const movement = addMovement(state, reserve, {
    date,
    type: "use",
    amountCents: Math.min(amountCents, balance),
    linkedEntryId: entry.id,
    note,
  });
  return { entry, movement, warning: amountCents > balance ? "使用金额超过储备余额，超额部分来自普通资金" : "" };
}

export function useReserveForAssetPurchase(
  state,
  {
    reserveId,
    date,
    amountCents,
    description,
    assetClass,
    paymentAccountId,
    usefulLifeMonths,
    residualPercent = 0,
    note = "",
    source = "manual",
  },
) {
  const reserve = state.reserveCards.find((item) => item.id === reserveId);
  if (!reserve) throw new Error("找不到储备卡片");
  if (amountCents <= 0) throw new Error("资产金额必须大于零");
  const balance = Math.max(0, getReserveBalance(state, reserveId));
  const reserveUsed = Math.min(amountCents, balance);
  const externalPayment = amountCents - reserveUsed;
  const definition = ASSET_CLASSES[assetClass] || ASSET_CLASSES.other;
  const lines = [{ accountId: definition.accountId, debit: amountCents, credit: 0 }];
  if (reserveUsed) {
    lines.push({ accountId: reserve.linkedCashAccountId, debit: 0, credit: reserveUsed });
  }
  if (externalPayment) {
    lines.push({ accountId: paymentAccountId, debit: 0, credit: externalPayment });
  }
  const entry = postEntry(state, {
    date,
    description,
    kind: "asset_purchase",
    source,
    cashFlowCategory: "investing",
    tags: ["资本支出", "储备使用"],
    lines,
    metadata: { amountCents, paymentAccountId, assetClass },
  });
  const asset = {
    id: crypto.randomUUID(),
    name: description,
    assetClass,
    assetAccountId: definition.accountId,
    costCents: amountCents,
    residualCents: Math.round(amountCents * (Number(residualPercent || 0) / 100)),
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
  const movement = addMovement(state, reserve, {
    date,
    type: "use",
    amountCents: reserveUsed,
    linkedEntryId: entry.id,
    note,
  });
  return { entry, asset, movement };
}

export function setReserveStatus(state, reserveId, status) {
  const reserve = state.reserveCards.find((item) => item.id === reserveId);
  if (!reserve) throw new Error("找不到储备卡片");
  if (!["active", "paused", "completed", "cancelled"].includes(status)) {
    throw new Error("不支持的储备状态");
  }
  reserve.status = status;
  reserve.updatedAt = new Date().toISOString();
  return reserve;
}

export function reserveUsageByMonth(state, reserveId, date) {
  const [year, month] = date.split("-").map(Number);
  const range = monthBounds(year, month - 1);
  return getReserveMovements(state, reserveId).filter(
    (movement) => movement.date >= range.start && movement.date <= range.end,
  );
}
