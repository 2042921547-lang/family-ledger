import assert from "node:assert/strict";
import test from "node:test";

import {
  createInitialState,
  importState,
  loadState,
  migrateState,
  validateState,
} from "../js/store.js";
import { commitDraftBatch } from "../js/drafts.js";
import {
  accountBalanceAt,
  cashBalanceAt,
  postAssetImpairment,
  postAssetPurchase,
  postAssetSale,
  postAssetScrap,
  postEquityContribution,
  postEquityWithdrawal,
  postIncome,
  postLoanPayment,
  postOpeningBalance,
  postPeriodAdjustments,
  postPrepaidPurchase,
  postTransfer,
} from "../js/ledger.js";
import {
  createLoanCard,
  generateRepaymentSchedule,
  getLoanSummary,
} from "../js/loans.js";
import {
  getBalanceSheet,
  getCashFlowStatement,
  getEquityComposition,
  getEquityStatement,
  getNetWorthBridge,
  getProfitStatement,
} from "../js/reports.js";
import {
  adjustReserve,
  contributeToReserve,
  createReserveCard,
  getReserveBalance,
  getReserveTotal,
  useReserveForAssetPurchase,
  useReserveForExpense,
  withdrawReserve,
} from "../js/reserves.js";
import {
  closeMonthWithSnapshot,
  compareCurrentWithSnapshot,
  createReportSnapshot,
} from "../js/snapshots.js";
import { getPeriodLock, reopenPeriod } from "../js/periods.js";
import {
  normalizeAIDraft,
  parseNaturalLanguage,
  parseNaturalLanguageBatch,
  splitTransactionText,
} from "../js/parser.js";
import { addMonths, isValidDateString } from "../js/money.js";

function balanced(state) {
  return state.entries.every((entry) => {
    const debit = entry.lines.reduce((sum, line) => sum + line.debit, 0);
    const credit = entry.lines.reduce((sum, line) => sum + line.credit, 0);
    return debit === credit;
  });
}

function seededState(bankCents = 10000000) {
  const state = createInitialState();
  postOpeningBalance(state, { bank: bankCents });
  return state;
}

test("version 1 state migrates without losing records or auxiliary cards", () => {
  const migrated = migrateState({
    version: 1,
    createdAt: "2025-01-01T00:00:00.000Z",
    settings: { capitalizationThresholdCents: 300000 },
    entries: [],
    assets: [
      {
        id: "asset_old",
        costCents: 100000,
        purchaseDate: "2025-01-01",
        assetClass: "electronics",
      },
    ],
    prepaids: [
      {
        id: "prepaid_old",
        costCents: 120000,
        startDate: "2025-01-01",
        months: 12,
      },
    ],
    auditLog: [],
  });

  assert.equal(migrated.version, 2);
  assert.equal(migrated.settings.capitalizationThresholdCents, 300000);
  assert.equal(migrated.assets[0].status, "active");
  assert.equal(migrated.assets[0].disposedAt, null);
  assert.equal(migrated.prepaids[0].status, "active");
  assert.deepEqual(migrated.reserveCards, []);
  assert.deepEqual(migrated.reportSnapshots, []);
  assert.equal(validateState(migrated).valid, true);
});

test("reserve transfers and usage affect reports at the correct accounting moment", () => {
  const state = seededState();
  const reserve = createReserveCard(state, {
    name: "旅行储备",
    targetCents: 500000,
    targetDate: "2027-12-31",
    fundingMode: "transfer",
  });

  contributeToReserve(state, {
    reserveId: reserve.id,
    date: "2026-01-10",
    amountCents: 300000,
  });

  const januaryBeforeUse = getProfitStatement(state, "2026-01-01", "2026-01-31");
  assert.equal(januaryBeforeUse.expenseTotal, 0);
  assert.equal(getReserveBalance(state, reserve.id), 300000);
  assert.equal(accountBalanceAt(state, "reserve_cash", "2026-01-31"), 300000);
  assert.equal(cashBalanceAt(state, "2026-01-31"), 10000000);

  useReserveForExpense(state, {
    reserveId: reserve.id,
    date: "2026-01-20",
    amountCents: 100000,
    description: "旅行酒店",
    expenseAccountId: "travel",
    paymentAccountId: "reserve_cash",
  });

  const januaryAfterUse = getProfitStatement(state, "2026-01-01", "2026-01-31");
  assert.equal(januaryAfterUse.expenseTotal, 100000);
  assert.equal(getReserveBalance(state, reserve.id), 200000);
  assert.equal(cashBalanceAt(state, "2026-01-31"), 9900000);
  assert.equal(
    getCashFlowStatement(state, "2026-01-01", "2026-01-31").operatingNet,
    -100000,
  );
  assert.equal(balanced(state), true);
});

test("reserve can fund an asset purchase without creating an immediate expense", () => {
  const state = seededState();
  const reserve = createReserveCard(state, {
    name: "换车储备",
    targetCents: 3000000,
    targetDate: "2028-12-31",
    fundingMode: "transfer",
  });
  contributeToReserve(state, {
    reserveId: reserve.id,
    date: "2026-02-01",
    amountCents: 2000000,
  });

  const result = useReserveForAssetPurchase(state, {
    reserveId: reserve.id,
    date: "2026-02-10",
    amountCents: 2500000,
    description: "家用汽车",
    assetClass: "vehicle",
    paymentAccountId: "bank",
    usefulLifeMonths: 96,
    residualPercent: 25,
  });

  assert.equal(result.asset.costCents, 2500000);
  assert.equal(getProfitStatement(state, "2026-02-01", "2026-02-28").expenseTotal, 0);
  assert.equal(getReserveBalance(state, reserve.id), 0);
  assert.equal(getReserveTotal(state), 0);
  assert.equal(getBalanceSheet(state, "2026-02-28").fixedNetCents, 2500000);
  assert.equal(balanced(state), true);
});

test("loan schedules reconcile principal for all supported repayment methods", () => {
  for (const repaymentMethod of ["equal_payment", "equal_principal", "interest_only"]) {
    const schedule = generateRepaymentSchedule({
      principalCents: 10000000,
      annualRate: 0.049,
      termMonths: 24,
      startDate: "2026-01-01",
      firstPaymentDate: "2026-02-01",
      repaymentMethod,
    });
    assert.equal(schedule.length, 24);
    assert.equal(
      schedule.reduce((sum, row) => sum + row.principalCents, 0),
      10000000,
    );
    assert.equal(schedule.at(-1).remainingPrincipalCents, 0);
    for (const row of schedule) {
      assert.equal(row.paymentCents, row.principalCents + row.interestCents);
    }
  }
});

test("loan payment splits principal and interest and can settle the loan early", () => {
  const state = createInitialState();
  postOpeningBalance(state, { bank: 30000000, loan: 1000000 });
  const loan = createLoanCard(state, {
    name: "消费借款",
    principalCents: 1000000,
    annualRate: 0.12,
    termMonths: 5,
    startDate: "2026-01-01",
    firstPaymentDate: "2026-02-01",
    repaymentMethod: "equal_payment",
    paymentAccountId: "bank",
  });

  const first = loan.generatedSchedule[0];
  postLoanPayment(state, {
    loanId: loan.id,
    date: first.dueDate,
    paymentCents: first.paymentCents,
    principalCents: first.principalCents,
    interestCents: first.interestCents,
    paymentAccountId: "bank",
    liabilityAccountId: "loan",
    scheduleSequence: 1,
  });

  const summary = getLoanSummary(loan, state.loanPayments);
  assert.equal(summary.remainingPrincipalCents, 1000000 - first.principalCents);
  assert.equal(
    getProfitStatement(state, "2026-02-01", "2026-02-28").expenseTotal,
    first.interestCents,
  );
  assert.equal(
    getCashFlowStatement(state, "2026-02-01", "2026-02-28").financingNet,
    -first.paymentCents,
  );

  postLoanPayment(state, {
    loanId: loan.id,
    date: "2026-02-15",
    paymentCents: summary.remainingPrincipalCents,
    principalCents: summary.remainingPrincipalCents,
    interestCents: 0,
    paymentAccountId: "bank",
    liabilityAccountId: "loan",
    early: true,
  });
  assert.equal(loan.status, "paid_off");
  assert.ok(loan.generatedSchedule.slice(1).every((row) => row.status === "skipped"));
  assert.equal(accountBalanceAt(state, "loan", "2026-12-31"), 0);
  assert.equal(balanced(state), true);
});

test("asset impairment, sale and scrap reconcile cost, accumulated accounts and cash flow", () => {
  const state = seededState(5000000);
  const { asset } = postAssetPurchase(state, {
    date: "2026-01-10",
    amountCents: 1200000,
    description: "工作电脑",
    assetClass: "electronics",
    paymentAccountId: "bank",
    usefulLifeMonths: 36,
  });
  postPeriodAdjustments(state, "2026-02");
  postAssetImpairment(state, {
    assetId: asset.id,
    date: "2026-02-28",
    amountCents: 100000,
    reason: "性能下降",
  });
  const sale = postAssetSale(state, {
    assetId: asset.id,
    date: "2026-03-10",
    proceedsCents: 700000,
    paymentAccountId: "bank",
    reason: "出售",
  });

  assert.equal(asset.status, "sold");
  assert.equal(sale.netBookValueCents, 1200000 - 33333 - 100000);
  assert.equal(getBalanceSheet(state, "2026-03-31").fixedNetCents, 0);
  assert.equal(
    getCashFlowStatement(state, "2026-03-01", "2026-03-31").investingNet,
    700000,
  );

  const scrapState = seededState();
  const scrapAsset = postAssetPurchase(scrapState, {
    date: "2026-01-10",
    amountCents: 500000,
    description: "旧家具",
    assetClass: "furniture",
    paymentAccountId: "bank",
    usefulLifeMonths: 60,
  }).asset;
  postAssetScrap(scrapState, {
    assetId: scrapAsset.id,
    date: "2026-01-20",
    reason: "损坏",
  });
  assert.equal(scrapAsset.status, "scrapped");
  assert.equal(getBalanceSheet(scrapState, "2026-01-31").fixedNetCents, 0);
  assert.equal(balanced(scrapState), true);
});

test("equity statement and net worth bridge stay balanced for contributions and withdrawals", () => {
  const state = seededState(1000000);
  postIncome(state, {
    date: "2026-01-05",
    amountCents: 300000,
    description: "工资",
    incomeAccountId: "salary_income",
    paymentAccountId: "bank",
  });
  postEquityContribution(state, {
    date: "2026-01-10",
    amountCents: 200000,
    description: "家庭追加投入",
    paymentAccountId: "bank",
  });
  postEquityWithdrawal(state, {
    date: "2026-01-20",
    amountCents: 50000,
    description: "家庭提取",
    paymentAccountId: "bank",
  });

  const profit = getProfitStatement(state, "2026-01-01", "2026-01-31");
  assert.equal(profit.incomeTotal, 300000);
  assert.equal(profit.netSurplus, 300000);

  const composition = getEquityComposition(state, "2026-01-31");
  assert.equal(composition.differenceCents, 0);
  const equity = getEquityStatement(state, "2026-01-01", "2026-01-31");
  assert.equal(equity.balanced, true);
  assert.equal(equity.contributionCents, 200000);
  assert.equal(equity.withdrawalCents, 50000);
  assert.equal(getNetWorthBridge(state, "2026-01-01", "2026-01-31").balanced, true);
});

test("month close creates one snapshot, locks the period and marks the snapshot stale after reopening", () => {
  const state = seededState();
  postIncome(state, {
    date: "2026-03-05",
    amountCents: 800000,
    description: "工资",
    incomeAccountId: "salary_income",
    paymentAccountId: "bank",
  });

  const snapshot = closeMonthWithSnapshot(state, "2026-03");
  assert.equal(snapshot.periodKey, "2026-03");
  assert.equal(state.reportSnapshots.length, 1);
  assert.equal(getPeriodLock(state, "2026-03").status, "locked");
  assert.throws(
    () =>
      postIncome(state, {
        date: "2026-03-10",
        amountCents: 100000,
        description: "迟到的收入",
        incomeAccountId: "salary_income",
        paymentAccountId: "bank",
      }),
    /已锁定/,
  );

  assert.equal(compareCurrentWithSnapshot(state, snapshot.id).same, true);
  reopenPeriod(state, "2026-03", "补录遗漏交易");
  assert.equal(snapshot.status, "stale");

  const fresh = createReportSnapshot(state, "month", "2026-03-01");
  assert.notEqual(fresh.id, snapshot.id);
  assert.equal(state.reportSnapshots.length, 2);
  assert.equal(validateState(state).valid, true);
});

test("investment transfer changes the cash structure without affecting profit or net worth", () => {
  const state = seededState(2000000);
  const before = getBalanceSheet(state, "2026-04-30");
  const entry = postTransfer(state, {
    date: "2026-04-10",
    amountCents: 500000,
    description: "购买指数基金",
    fromAccountId: "bank",
    toAccountId: "investment_asset",
    investmentName: "家庭投资组合",
  });
  const after = getBalanceSheet(state, "2026-04-30");

  assert.equal(entry.kind, "investment_transfer");
  assert.equal(entry.cashFlowCategory, "investing");
  assert.equal(getProfitStatement(state, "2026-04-01", "2026-04-30").expenseTotal, 0);
  assert.equal(before.netWorthCents, after.netWorthCents);
  assert.equal(accountBalanceAt(state, "investment_asset", "2026-04-30"), 500000);
  assert.equal(
    getCashFlowStatement(state, "2026-04-01", "2026-04-30").investingNet,
    -500000,
  );
});

test("transaction text splitting and rule batch parsing keep decimals and dates intact", () => {
  const text = "午饭35.5微信，打车20支付宝；2026.12.04工资8000银行卡\n买书89元";
  const segments = splitTransactionText(text);
  assert.equal(segments.length, 4);
  assert.ok(segments.some((segment) => segment.includes("35.5")));
  assert.ok(segments.some((segment) => segment.includes("2026.12.04")));

  const drafts = parseNaturalLanguageBatch(text);
  assert.equal(drafts.length, 4);
  assert.equal(drafts[0].amountCents, 3550);
  assert.equal(drafts[1].expenseAccountId, "transport");
  assert.equal(drafts[2].type, "income");
  assert.equal(drafts[2].date, "2026-12-04");
  assert.equal(drafts[3].type, "expense");
});

test("date extraction is calendar-aware and does not consume monetary decimals", () => {
  const lunch = parseNaturalLanguage("午饭35.5微信");
  assert.equal(lunch.amountCents, 3550);
  assert.equal(isValidDateString(lunch.date), true);
  assert.notEqual(lunch.date, "2026-35-05");

  const salary = parseNaturalLanguage("2026.12.04工资8000银行卡");
  assert.equal(salary.type, "income");
  assert.equal(salary.date, "2026-12-04");
  assert.equal(salary.amountCents, 800000);
  assert.equal(salary.paymentAccountId, "bank");

  const invalid = parseNaturalLanguage("2026-02-30午饭35.5微信");
  assert.equal(invalid.amountCents, 3550);
  assert.equal(isValidDateString(invalid.date), true);
  assert.match(invalid.warnings.join("；"), /日期.*无效/);

  const aiDraft = normalizeAIDraft({
    type: "expense",
    date: "2026-02-30",
    description: "午饭35.5微信",
    amountYuan: 35.5,
  });
  assert.equal(isValidDateString(aiDraft.date), true);
  assert.match(aiDraft.warnings.join("；"), /模型返回的日期无效/);
});

test("month-end date arithmetic clamps instead of drifting into the next month", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2024-01-31", 1), "2024-02-29");
  assert.equal(addMonths("2026-01-31", 13), "2027-02-28");

  const schedule = generateRepaymentSchedule({
    principalCents: 10000000,
    annualRate: 0,
    termMonths: 4,
    startDate: "2026-01-31",
    firstPaymentDate: "2026-01-31",
    repaymentMethod: "equal_principal",
  });
  assert.deepEqual(
    schedule.map((item) => item.dueDate),
    ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"],
  );
});

test("loan payments reject duplicate periods, mismatched principal and partial early settlement", () => {
  const state = createInitialState();
  postOpeningBalance(state, { bank: 30000000, loan: 1000000 });
  const loan = createLoanCard(state, {
    name: "消费借款",
    principalCents: 1000000,
    annualRate: 0.12,
    termMonths: 5,
    startDate: "2026-01-01",
    firstPaymentDate: "2026-02-01",
    repaymentMethod: "equal_payment",
    paymentAccountId: "bank",
  });
  const first = loan.generatedSchedule[0];
  postLoanPayment(state, {
    loanId: loan.id,
    date: first.dueDate,
    paymentCents: first.paymentCents,
    principalCents: first.principalCents,
    interestCents: first.interestCents,
    paymentAccountId: "bank",
    liabilityAccountId: "loan",
    scheduleSequence: 1,
  });

  const remainingAfterFirst = loan.remainingPrincipalCents;
  const entryCountAfterFirst = state.entries.length;
  assert.throws(
    () =>
      postLoanPayment(state, {
        loanId: loan.id,
        date: first.dueDate,
        paymentCents: first.paymentCents,
        principalCents: first.principalCents,
        interestCents: first.interestCents,
        paymentAccountId: "bank",
        liabilityAccountId: "loan",
        scheduleSequence: 1,
      }),
    /已经还款|重复提交/,
  );

  const second = loan.generatedSchedule[1];
  assert.throws(
    () =>
      postLoanPayment(state, {
        loanId: loan.id,
        date: second.dueDate,
        paymentCents: second.paymentCents + 1,
        principalCents: second.principalCents + 1,
        interestCents: second.interestCents,
        paymentAccountId: "bank",
        liabilityAccountId: "loan",
        scheduleSequence: 2,
      }),
    /还款计划一致/,
  );

  assert.throws(
    () =>
      postLoanPayment(state, {
        loanId: loan.id,
        date: "2026-02-15",
        paymentCents: remainingAfterFirst - 1,
        principalCents: remainingAfterFirst - 1,
        interestCents: 0,
        paymentAccountId: "bank",
        liabilityAccountId: "loan",
        early: true,
      }),
    /全部剩余本金/,
  );
  assert.equal(loan.remainingPrincipalCents, remainingAfterFirst);
  assert.equal(state.loanPayments.length, 1);
  assert.equal(state.entries.length, entryCountAfterFirst);
});

test("memo-only reserves cannot be withdrawn from the restricted cash account", () => {
  const state = seededState();
  const reserve = createReserveCard(state, {
    name: "旅行计划",
    targetCents: 50000,
    targetDate: "2027-12-31",
    fundingMode: "memo",
  });
  contributeToReserve(state, {
    reserveId: reserve.id,
    date: "2026-01-10",
    amountCents: 50000,
  });

  assert.equal(getReserveBalance(state, reserve.id), 50000);
  assert.throws(
    () =>
      withdrawReserve(state, {
        reserveId: reserve.id,
        date: "2026-01-20",
        amountCents: 50000,
      }),
    /仅指定用途/,
  );
  assert.equal(accountBalanceAt(state, "bank", "2026-01-31"), 10000000);
  assert.equal(accountBalanceAt(state, "reserve_cash", "2026-01-31"), 0);
  assert.equal(getReserveBalance(state, reserve.id), 50000);
});

test("transfer-mode reserve withdrawal moves cash back and never overdraws the restricted account", () => {
  const state = seededState();
  const reserve = createReserveCard(state, {
    name: "真实专户储备",
    targetCents: 50000,
    targetDate: "2027-12-31",
    fundingMode: "transfer",
  });
  contributeToReserve(state, {
    reserveId: reserve.id,
    date: "2026-01-10",
    amountCents: 50000,
  });
  withdrawReserve(state, {
    reserveId: reserve.id,
    date: "2026-01-20",
    amountCents: 20000,
  });

  assert.equal(accountBalanceAt(state, "reserve_cash", "2026-01-31"), 30000);
  assert.equal(accountBalanceAt(state, "bank", "2026-01-31"), 9970000);
  assert.equal(getReserveBalance(state, reserve.id), 30000);

  adjustReserve(state, {
    reserveId: reserve.id,
    date: "2026-01-21",
    amountCents: 20000,
    note: "账面调整",
  });
  assert.throws(
    () =>
      withdrawReserve(state, {
        reserveId: reserve.id,
        date: "2026-01-21",
        amountCents: 40000,
      }),
    /实际可用余额/,
  );
});

test("JSON import validates structure, duplicates, accounts and references before replacement", async () => {
  const validState = seededState();
  const validBackup = {
    text: async () => JSON.stringify(validState),
  };
  const imported = await importState(validBackup);
  assert.equal(validateState(imported).valid, true);

  const incomplete = {
    text: async () =>
      JSON.stringify({
        version: 2,
        settings: createInitialState().settings,
        entries: [],
      }),
  };
  await assert.rejects(() => importState(incomplete), /assets/);

  const duplicate = createInitialState();
  duplicate.entries.push(
    {
      id: "entry_duplicate",
      date: "2026-01-01",
      lines: [
        { accountId: "bank", debit: 100, credit: 0 },
        { accountId: "other_income", debit: 0, credit: 100 },
      ],
      metadata: { amountCents: 100 },
    },
    {
      id: "entry_duplicate",
      date: "2026-01-02",
      lines: [
        { accountId: "bank", debit: 100, credit: 0 },
        { accountId: "other_income", debit: 0, credit: 100 },
      ],
      metadata: { amountCents: 100 },
    },
  );
  await assert.rejects(
    () =>
      importState({
        text: async () => JSON.stringify(duplicate),
      }),
    /重复 ID/,
  );

  const invalidReference = createInitialState();
  invalidReference.entries.push({
    id: "entry_bad_account",
    date: "2026-02-30",
    lines: [
      { accountId: "missing_account", debit: 100, credit: 0 },
      { accountId: "other_income", debit: 0, credit: 100 },
    ],
    metadata: { amountCents: 100, loanId: "missing_loan" },
  });
  const validation = validateState(invalidReference);
  assert.equal(validation.valid, false);
  assert.match(validation.errors.join("；"), /未知科目/);
  assert.match(validation.errors.join("；"), /日期无效/);
  assert.match(validation.errors.join("；"), /loanId/);
});

test("a full V2 ledger with reserves, assets, loans and snapshots survives import validation", async () => {
  const state = createInitialState();
  postOpeningBalance(state, { bank: 10000000, loan: 1000000 });
  const reserve = createReserveCard(state, {
    name: "专项储备",
    targetCents: 200000,
    targetDate: "2027-12-31",
    fundingMode: "transfer",
  });
  contributeToReserve(state, {
    reserveId: reserve.id,
    date: "2026-01-05",
    amountCents: 200000,
  });
  useReserveForExpense(state, {
    reserveId: reserve.id,
    date: "2026-01-10",
    amountCents: 20000,
    description: "储备支出",
    expenseAccountId: "daily_goods",
    paymentAccountId: "reserve_cash",
  });
  postAssetPurchase(state, {
    date: "2026-01-08",
    amountCents: 500000,
    description: "工作设备",
    assetClass: "electronics",
    paymentAccountId: "bank",
    usefulLifeMonths: 36,
  });
  postPrepaidPurchase(state, {
    date: "2026-01-09",
    amountCents: 120000,
    description: "年度服务",
    prepaidType: "service",
    paymentAccountId: "bank",
    months: 12,
  });
  const loan = createLoanCard(state, {
    name: "消费借款",
    principalCents: 1000000,
    annualRate: 0.06,
    termMonths: 6,
    startDate: "2026-01-01",
    firstPaymentDate: "2026-02-01",
    repaymentMethod: "equal_payment",
    paymentAccountId: "bank",
  });
  closeMonthWithSnapshot(state, "2026-01");
  const first = loan.generatedSchedule[0];
  postLoanPayment(state, {
    loanId: loan.id,
    date: first.dueDate,
    paymentCents: first.paymentCents,
    principalCents: first.principalCents,
    interestCents: first.interestCents,
    paymentAccountId: "bank",
    liabilityAccountId: "loan",
    scheduleSequence: 1,
  });

  assert.equal(validateState(state).valid, true);
  const imported = await importState({
    text: async () => JSON.stringify(state),
  });
  assert.equal(validateState(imported).valid, true);
  assert.equal(imported.reportSnapshots.length, 1);
  assert.equal(imported.periodLocks.length, 1);
  assert.equal(imported.loanPayments.length, 1);
});

test("corrupt local storage is rejected and left untouched instead of becoming an empty ledger", () => {
  const originalWindow = globalThis.window;
  let writes = 0;
  globalThis.window = {
    localStorage: {
      getItem(key) {
        return key === "family-ledger-v2" ? '{"version":2,"entries":"broken"}' : null;
      },
      setItem() {
        writes += 1;
      },
    },
  };
  try {
    assert.throws(() => loadState(), /无法安全加载|校验失败/);
    assert.equal(writes, 0);
  } finally {
    if (originalWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  }
});

test("batch draft commit is atomic and updates reports only after every draft succeeds", () => {
  const state = seededState();
  const originalEntryIds = state.entries.map((entry) => entry.id);
  const validDraft = {
    type: "expense",
    date: "2026-05-02",
    amountCents: 3500,
    description: "午饭",
    expenseAccountId: "food",
    paymentAccountId: "bank",
  };
  const invalidDraft = {
    type: "expense",
    date: "2026-05-03",
    amountCents: 2000,
    description: "错误科目",
    expenseAccountId: "missing_account",
    paymentAccountId: "bank",
  };

  assert.throws(
    () => commitDraftBatch(state, [validDraft, invalidDraft], "batch-nl"),
    /未知科目/,
  );
  assert.deepEqual(state.entries.map((entry) => entry.id), originalEntryIds);

  const result = commitDraftBatch(
    state,
    [
      validDraft,
      {
        type: "income",
        date: "2026-05-02",
        amountCents: 100000,
        description: "兼职收入",
        incomeAccountId: "business_income",
        paymentAccountId: "bank",
      },
    ],
    "batch-nl",
  );
  assert.equal(result.entries.length, 2);
  assert.equal(result.nextState.entries.length, originalEntryIds.length + 2);
  assert.equal(
    getProfitStatement(result.nextState, "2026-05-01", "2026-05-31").netSurplus,
    96500,
  );
  assert.equal(
    getCashFlowStatement(result.nextState, "2026-05-01", "2026-05-31").operatingNet,
    96500,
  );
  assert.equal(state.entries.length, originalEntryIds.length);
});
