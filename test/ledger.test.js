import assert from "node:assert/strict";
import test from "node:test";

import { createInitialState } from "../js/store.js";
import {
  accountBalanceAt,
  cashBalanceAt,
  postAssetPurchase,
  postDebtPayment,
  postExpense,
  postIncome,
  postOpeningBalance,
  postPeriodAdjustments,
  postPrepaidPurchase,
} from "../js/ledger.js";
import {
  getBalanceSheet,
  getCashFlowStatement,
  getProfitStatement,
} from "../js/reports.js";
import { parseNaturalLanguage } from "../js/parser.js";

function balanced(state) {
  return state.entries.every((entry) => {
    const debit = entry.lines.reduce((sum, line) => sum + line.debit, 0);
    const credit = entry.lines.reduce((sum, line) => sum + line.credit, 0);
    return debit === credit;
  });
}

test("expense posts a balanced accrual expense and operating cash outflow", () => {
  const state = createInitialState();
  postOpeningBalance(state, { bank: 1000000 });
  const entry = postExpense(state, {
    date: "2026-12-03",
    amountCents: 3500,
    description: "午饭",
    expenseAccountId: "food",
    paymentAccountId: "wechat",
  });

  assert.equal(entry.cashFlowCategory, "operating");
  assert.equal(balanced(state), true);
  assert.equal(accountBalanceAt(state, "food", "2026-12-03"), 3500);

  const profit = getProfitStatement(state, "2026-12-01", "2026-12-31");
  assert.equal(profit.expenseTotal, 3500);
  assert.equal(profit.netSurplus, -3500);
});

test("income increases cash and net surplus", () => {
  const state = createInitialState();
  postIncome(state, {
    date: "2026-12-01",
    amountCents: 1800000,
    description: "工资",
    incomeAccountId: "salary_income",
    paymentAccountId: "bank",
  });

  const profit = getProfitStatement(state, "2026-12-01", "2026-12-31");
  const cashflow = getCashFlowStatement(state, "2026-12-01", "2026-12-31");
  assert.equal(profit.incomeTotal, 1800000);
  assert.equal(profit.netSurplus, 1800000);
  assert.equal(cashflow.operatingNet, 1800000);
  assert.equal(cashBalanceAt(state, "2026-12-31"), 1800000);
});

test("asset purchase is not immediate expense and depreciation starts next month", () => {
  const state = createInitialState();
  postOpeningBalance(state, { bank: 5000000 });
  const { asset } = postAssetPurchase(state, {
    date: "2026-11-15",
    amountCents: 1200000,
    description: "电脑",
    assetClass: "electronics",
    paymentAccountId: "bank",
    usefulLifeMonths: 36,
    residualPercent: 0,
  });

  const novemberProfit = getProfitStatement(state, "2026-11-01", "2026-11-30");
  assert.equal(novemberProfit.expenseTotal, 0);
  assert.equal(asset.depreciationStartDate, "2026-12-01");

  const count = postPeriodAdjustments(state, "2026-12");
  assert.equal(count, 1);
  assert.equal(postPeriodAdjustments(state, "2026-12"), 0);

  const decemberProfit = getProfitStatement(state, "2026-12-01", "2026-12-31");
  assert.equal(decemberProfit.expenseTotal, 33333);
  assert.equal(balanced(state), true);
});

test("prepaid insurance is amortized over its benefit months without duplicates", () => {
  const state = createInitialState();
  postOpeningBalance(state, { bank: 3000000 });
  postPrepaidPurchase(state, {
    date: "2026-01-10",
    amountCents: 1200000,
    description: "年缴保险",
    prepaidType: "insurance",
    paymentAccountId: "bank",
    months: 12,
  });

  const before = getProfitStatement(state, "2026-01-01", "2026-01-31");
  assert.equal(before.expenseTotal, 0);
  assert.equal(postPeriodAdjustments(state, "2026-01"), 1);
  assert.equal(postPeriodAdjustments(state, "2026-01"), 0);

  const after = getProfitStatement(state, "2026-01-01", "2026-01-31");
  assert.equal(after.expenseTotal, 100000);
  assert.equal(accountBalanceAt(state, "prepaid_insurance", "2026-01-31"), 1100000);
});

test("credit card expense is noncash and repayment is financing cash flow", () => {
  const state = createInitialState();
  postOpeningBalance(state, { bank: 500000 });
  postExpense(state, {
    date: "2026-12-02",
    amountCents: 120000,
    description: "信用卡购物",
    expenseAccountId: "daily_goods",
    paymentAccountId: "credit_card",
  });

  const cardBalance = accountBalanceAt(state, "credit_card", "2026-12-02");
  assert.equal(cardBalance, 120000);
  const firstCashFlow = getCashFlowStatement(state, "2026-12-01", "2026-12-31");
  assert.equal(firstCashFlow.netChange, 0);

  postDebtPayment(state, {
    date: "2026-12-03",
    principalCents: 120000,
    description: "还信用卡",
    liabilityAccountId: "credit_card",
    paymentAccountId: "bank",
  });

  const cashflow = getCashFlowStatement(state, "2026-12-01", "2026-12-31");
  assert.equal(cashflow.financingNet, -120000);
  assert.equal(cashflow.netChange, -120000);
});

test("balance sheet net worth follows asset and liability changes", () => {
  const state = createInitialState();
  postOpeningBalance(state, { bank: 1000000, credit_card: 200000 });
  postAssetPurchase(state, {
    date: "2026-12-01",
    amountCents: 600000,
    description: "冰箱",
    assetClass: "appliance",
    paymentAccountId: "credit_card",
    usefulLifeMonths: 96,
    residualPercent: 0,
  });

  const balance = getBalanceSheet(state, "2026-12-31");
  assert.equal(balance.assetCents, 1600000);
  assert.equal(balance.liabilityCents, 800000);
  assert.equal(balance.netWorthCents, 800000);
  assert.equal(balanced(state), true);
});

test("rule parser recognizes common household statements", () => {
  const lunch = parseNaturalLanguage("今天午饭35，微信付的", {
    capitalizationThresholdCents: 200000,
  });
  assert.equal(lunch.type, "expense");
  assert.equal(lunch.amountCents, 3500);
  assert.equal(lunch.expenseAccountId, "food");
  assert.equal(lunch.paymentAccountId, "wechat");

  const laptop = parseNaturalLanguage("昨天买电脑12000，银行卡，用三年", {
    capitalizationThresholdCents: 200000,
  });
  assert.equal(laptop.type, "asset_purchase");
  assert.equal(laptop.amountCents, 1200000);
  assert.equal(laptop.assetClass, "electronics");
  assert.equal(laptop.usefulLifeMonths, 36);
});
