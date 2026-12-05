import {
  ACCOUNTS,
  CASH_ACCOUNT_IDS,
  INCOME_ACCOUNTS,
  accountById,
} from "./accounts.js";
import { cashBalanceAt, accountBalanceAt } from "./ledger.js";
import { getReserveTotal } from "./reserves.js";
import { monthBounds, parseLocalDate } from "./money.js";

export function getPeriodRange(period, anchorDate) {
  const date = parseLocalDate(anchorDate);
  const year = date.getFullYear();
  const month = date.getMonth();

  if (period === "quarter") {
    const quarterStart = Math.floor(month / 3) * 3;
    const start = monthBounds(year, quarterStart).start;
    const end = monthBounds(year, quarterStart + 2).end;
    return { start, end, label: `${year}年第${Math.floor(month / 3) + 1}季度` };
  }

  if (period === "year") {
    return {
      start: `${year}-01-01`,
      end: `${year}-12-31`,
      label: `${year}年度`,
    };
  }

  const bounds = monthBounds(year, month);
  return { ...bounds, label: `${year}年${month + 1}月` };
}

function entriesInRange(state, start, end) {
  return state.entries.filter((entry) => entry.date >= start && entry.date <= end);
}

export function getProfitStatement(state, start, end) {
  const entries = entriesInRange(state, start, end);
  const income = new Map();
  const expenses = new Map();
  const oneOffExpenses = new Map();

  for (const entry of entries) {
    const isOneOff = entry.tags?.includes("一次性");
    for (const line of entry.lines) {
      const account = accountById(line.accountId);
      if (!account) continue;

      if (account.type === "income") {
        const amount = Number(line.credit || 0) - Number(line.debit || 0);
        income.set(account.id, (income.get(account.id) || 0) + amount);
      }
      if (account.type === "expense") {
        const amount = Number(line.debit || 0) - Number(line.credit || 0);
        expenses.set(account.id, (expenses.get(account.id) || 0) + amount);
        if (isOneOff) {
          oneOffExpenses.set(account.id, (oneOffExpenses.get(account.id) || 0) + amount);
        }
      }
    }
  }

  const incomeRows = INCOME_ACCOUNTS.map((account) => ({
    account,
    amountCents: income.get(account.id) || 0,
  })).filter((row) => row.amountCents !== 0);

  const expenseRows = ACCOUNTS.filter(
    (account) => account.type === "expense" && (expenses.get(account.id) || 0) !== 0,
  ).map((account) => ({
    account,
    amountCents: expenses.get(account.id) || 0,
    oneOffCents: oneOffExpenses.get(account.id) || 0,
  }));

  const incomeTotal = incomeRows.reduce((sum, row) => sum + row.amountCents, 0);
  const expenseTotal = expenseRows.reduce((sum, row) => sum + row.amountCents, 0);
  const oneOffTotal = expenseRows.reduce((sum, row) => sum + row.oneOffCents, 0);
  const regularExpense = expenseTotal - oneOffTotal;

  return {
    start,
    end,
    entries,
    incomeRows,
    expenseRows,
    incomeTotal,
    expenseTotal,
    oneOffTotal,
    regularExpense,
    netSurplus: incomeTotal - expenseTotal,
    regularSurplus: incomeTotal - regularExpense,
  };
}

export function getCashFlowStatement(state, start, end) {
  const entries = entriesInRange(state, start, end);
  const buckets = {
    operating: { inflow: 0, outflow: 0, rows: [] },
    investing: { inflow: 0, outflow: 0, rows: [] },
    financing: { inflow: 0, outflow: 0, rows: [] },
  };

  for (const entry of entries) {
    if (!["operating", "investing", "financing"].includes(entry.cashFlowCategory)) continue;
    let net = 0;
    for (const line of entry.lines) {
      if (!CASH_ACCOUNT_IDS.has(line.accountId)) continue;
      net += Number(line.debit || 0) - Number(line.credit || 0);
    }
    if (!net) continue;

    const bucket = buckets[entry.cashFlowCategory];
    if (net > 0) bucket.inflow += net;
    else bucket.outflow += Math.abs(net);
    bucket.rows.push({
      date: entry.date,
      description: entry.description,
      kind: entry.kind,
      amountCents: net,
    });
  }

  const operatingNet = buckets.operating.inflow - buckets.operating.outflow;
  const investingNet = buckets.investing.inflow - buckets.investing.outflow;
  const financingNet = buckets.financing.inflow - buckets.financing.outflow;
  const netChange = operatingNet + investingNet + financingNet;
  const openingCash = cashBalanceAt(state, shiftDate(start, -1));
  const closingCash = cashBalanceAt(state, end);

  return {
    buckets,
    operatingNet,
    investingNet,
    financingNet,
    netChange,
    openingCash,
    closingCash,
  };
}

function shiftDate(dateString, days) {
  const date = parseLocalDate(dateString);
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getBalanceSheet(state, endDate) {
  const balances = new Map(
    ACCOUNTS.map((account) => [account.id, accountBalanceAt(state, account.id, endDate)]),
  );
  const cashAccounts = ACCOUNTS.filter((account) => account.category === "cash");
  const prepaidAccounts = ACCOUNTS.filter((account) => account.category === "prepaid");
  const fixedAccounts = ACCOUNTS.filter((account) => account.category === "fixed_asset");
  const investmentAccounts = ACCOUNTS.filter((account) => account.category === "investment");
  const liabilityAccounts = ACCOUNTS.filter((account) => account.type === "liability");

  const cashCents = cashAccounts.reduce((sum, account) => sum + (balances.get(account.id) || 0), 0);
  const prepaidCents = prepaidAccounts.reduce(
    (sum, account) => sum + Math.max(0, balances.get(account.id) || 0),
    0,
  );
  const fixedCostCents = fixedAccounts.reduce(
    (sum, account) => sum + Math.max(0, balances.get(account.id) || 0),
    0,
  );
  const accumulatedDepreciation = Math.max(
    0,
    balances.get("accumulated_depreciation") || 0,
  );
  const accumulatedImpairment = Math.max(
    0,
    balances.get("accumulated_impairment") || 0,
  );
  const fixedNetCents = Math.max(
    0,
    fixedCostCents - accumulatedDepreciation - accumulatedImpairment,
  );
  const investmentCents = investmentAccounts.reduce(
    (sum, account) => sum + Math.max(0, balances.get(account.id) || 0),
    0,
  );
  const liabilityCents = liabilityAccounts.reduce(
    (sum, account) => sum + Math.max(0, balances.get(account.id) || 0),
    0,
  );
  const assetCents = cashCents + prepaidCents + fixedNetCents + investmentCents;

  const profit = getProfitStatement(state, "2000-01-01", endDate);
  const equityComposition = getEquityComposition(state, endDate);
  return {
    endDate,
    balances,
    cashAccounts,
    prepaidAccounts,
    fixedAccounts,
    liabilityAccounts,
    cashCents,
    prepaidCents,
    fixedCostCents,
    accumulatedDepreciation,
    accumulatedImpairment,
    fixedNetCents,
    investmentCents,
    assetCents,
    liabilityCents,
    cumulativeSurplus: profit.netSurplus,
    netWorthCents: assetCents - liabilityCents,
    equityComposition,
    restrictedCashCents: balances.get("reserve_cash") || 0,
    reserveTotalCents: equityComposition.designatedReserveCents,
  };
}

function activityForAccount(state, startDate, endDate, accountId) {
  const account = accountById(accountId);
  if (!account) return 0;
  let amount = 0;
  for (const entry of entriesInRange(state, startDate, endDate)) {
    for (const line of entry.lines) {
      if (line.accountId !== accountId) continue;
      if (account.normal === "debit") {
        amount += Number(line.debit || 0) - Number(line.credit || 0);
      } else {
        amount += Number(line.credit || 0) - Number(line.debit || 0);
      }
    }
  }
  return amount;
}

export function getEquityComposition(state, endDate) {
  const yearStart = `${endDate.slice(0, 4)}-01-01`;
  const cumulativeProfit = getProfitStatement(state, "2000-01-01", endDate).netSurplus;
  const currentYearSurplus =
    yearStart <= endDate
      ? getProfitStatement(state, yearStart, endDate).netSurplus
      : 0;
  const priorSurplusCents = cumulativeProfit - currentYearSurplus;
  const openingEquityCents = accountBalanceAt(state, "opening_equity", endDate);
  const retainedAccountCents = accountBalanceAt(state, "equity_retained", endDate);
  const revaluationCents = accountBalanceAt(state, "equity_revaluation", endDate);
  const contributionCents = accountBalanceAt(state, "equity_contribution", endDate);
  const withdrawalCents = accountBalanceAt(state, "equity_withdrawal", endDate);
  const adjustmentCents = accountBalanceAt(state, "equity_adjustment", endDate);
  const totalEquityCents =
    openingEquityCents +
    retainedAccountCents +
    cumulativeProfit +
    revaluationCents +
    contributionCents -
    withdrawalCents +
    adjustmentCents;
  const designatedReserveCents = getReserveTotal(state);
  const actualNetWorthCents = getBalanceSheetNetWorth(state, endDate);

  return {
    openingEquityCents,
    retainedAccountCents,
    priorSurplusCents,
    currentYearSurplusCents: currentYearSurplus,
    revaluationCents,
    contributionCents,
    withdrawalCents,
    adjustmentCents,
    totalEquityCents,
    designatedReserveCents,
    freeNetWorthCents: totalEquityCents - designatedReserveCents,
    actualNetWorthCents,
    differenceCents: totalEquityCents - actualNetWorthCents,
    reserveExceedsEquity: designatedReserveCents > totalEquityCents,
  };
}

function getBalanceSheetNetWorth(state, endDate) {
  const assets = ACCOUNTS.filter(
    (account) => account.type === "asset" && !account.isContra,
  ).reduce((sum, account) => sum + Math.max(0, accountBalanceAt(state, account.id, endDate)), 0);
  const contra = ACCOUNTS.filter(
    (account) => account.type === "asset" && account.isContra,
  ).reduce((sum, account) => sum + Math.max(0, accountBalanceAt(state, account.id, endDate)), 0);
  const liabilities = ACCOUNTS.filter((account) => account.type === "liability").reduce(
    (sum, account) => sum + Math.max(0, accountBalanceAt(state, account.id, endDate)),
    0,
  );
  return assets - contra - liabilities;
}

function dayBefore(dateString) {
  return shiftDate(dateString, -1);
}

export function getEquityStatement(state, startDate, endDate) {
  const composition = getEquityComposition(state, endDate);
  const openingNetWorthCents = getBalanceSheetNetWorth(state, dayBefore(startDate));
  const currentSurplusCents = getProfitStatement(state, startDate, endDate).netSurplus;
  const revaluationCents = activityForAccount(
    state,
    startDate,
    endDate,
    "equity_revaluation",
  );
  const contributionCents = activityForAccount(
    state,
    startDate,
    endDate,
    "equity_contribution",
  );
  const withdrawalCents = activityForAccount(
    state,
    startDate,
    endDate,
    "equity_withdrawal",
  );
  const adjustmentCents = activityForAccount(
    state,
    startDate,
    endDate,
    "equity_adjustment",
  );
  const closingEquityCents = composition.totalEquityCents;
  const calculatedNetWorthCents =
    openingNetWorthCents +
    currentSurplusCents +
    revaluationCents +
    contributionCents -
    withdrawalCents +
    adjustmentCents;

  return {
    startDate,
    endDate,
    openingEquityCents: openingNetWorthCents,
    priorSurplusCents: composition.priorSurplusCents,
    currentSurplusCents,
    revaluationCents,
    contributionCents,
    withdrawalCents,
    adjustmentCents,
    closingEquityCents,
    calculatedNetWorthCents,
    actualNetWorthCents: composition.actualNetWorthCents,
    differenceCents: calculatedNetWorthCents - composition.actualNetWorthCents,
    balanced: calculatedNetWorthCents === composition.actualNetWorthCents,
    designatedReserveCents: composition.designatedReserveCents,
    freeNetWorthCents: composition.freeNetWorthCents,
  };
}

export function getNetWorthBridge(state, startDate, endDate) {
  const equity = getEquityStatement(state, startDate, endDate);
  return {
    openingNetWorthCents: equity.openingEquityCents,
    currentSurplusCents: equity.currentSurplusCents,
    revaluationCents: equity.revaluationCents,
    contributionCents: equity.contributionCents,
    withdrawalCents: equity.withdrawalCents,
    adjustmentCents: equity.adjustmentCents,
    reserveDesignationCents: equity.designatedReserveCents,
    calculatedClosingCents: equity.calculatedNetWorthCents,
    actualClosingCents: equity.actualNetWorthCents,
    differenceCents: equity.differenceCents,
    balanced: equity.balanced,
  };
}

export function getMonthlyTrend(state, anchorDate, count = 6) {
  const anchor = parseLocalDate(anchorDate);
  const rows = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(anchor.getFullYear(), anchor.getMonth() - offset, 1, 12);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const bounds = monthBounds(date.getFullYear(), date.getMonth());
    const profit = getProfitStatement(state, bounds.start, bounds.end);
    rows.push({
      key,
      label: `${date.getMonth() + 1}月`,
      incomeCents: profit.incomeTotal,
      expenseCents: profit.regularExpense,
      nonrecurringCents: profit.oneOffTotal,
    });
  }
  return rows;
}

export function getExpenseDistribution(state, start, end) {
  const profit = getProfitStatement(state, start, end);
  return profit.expenseRows
    .filter((row) => row.account.category !== "depreciation" && row.account.category !== "amortization")
    .sort((a, b) => b.amountCents - a.amountCents);
}

export function getMonthlyCloseStatus(state, targetMonthKey) {
  const [year, month] = targetMonthKey.split("-").map(Number);
  const bounds = monthBounds(year, month - 1);
  const depCount = state.entries.filter(
    (entry) =>
      entry.kind === "depreciation" &&
      entry.date >= bounds.start &&
      entry.date <= bounds.end &&
      !entry.reversedBy,
  ).length;
  const amortCount = state.entries.filter(
    (entry) =>
      entry.kind === "amortization" &&
      entry.date >= bounds.start &&
      entry.date <= bounds.end &&
      !entry.reversedBy,
  ).length;
  return {
    depreciationCount: depCount,
    amortizationCount: amortCount,
    closed: depCount + amortCount > 0,
  };
}

export function periodForMonth(targetMonthKey) {
  const [year, month] = targetMonthKey.split("-").map(Number);
  return monthBounds(year, month - 1);
}
