import assert from "node:assert/strict";
import test from "node:test";

import { createInitialState, migrateState, validateState } from "../js/store.js";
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
  contributeToReserve,
  createReserveCard,
  getReserveBalance,
  getReserveTotal,
  useReserveForAssetPurchase,
  useReserveForExpense,
} from "../js/reserves.js";
import {
  closeMonthWithSnapshot,
  compareCurrentWithSnapshot,
  createReportSnapshot,
} from "../js/snapshots.js";
import { getPeriodLock, reopenPeriod } from "../js/periods.js";
import { parseNaturalLanguageBatch, splitTransactionText } from "../js/parser.js";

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
