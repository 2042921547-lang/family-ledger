import { getAssetNetBookValue, postPeriodAdjustments, prepaidRemaining } from "./ledger.js";
import { getLoanSummary } from "./loans.js";
import { getPeriodRange } from "./reports.js";
import {
  getBalanceSheet,
  getCashFlowStatement,
  getEquityStatement,
  getNetWorthBridge,
  getProfitStatement,
} from "./reports.js";
import { getReserveSummary, getReserveTotal } from "./reserves.js";
import { assertDateOpen, getPeriodLock, lockPeriod } from "./periods.js";
import { monthKey } from "./money.js";
import { audit, validateState } from "./store.js";

function periodKeyFor(periodType, anchorDate) {
  const year = anchorDate.slice(0, 4);
  if (periodType === "year") return year;
  if (periodType === "quarter") {
    const month = Number(anchorDate.slice(5, 7));
    return `${year}-Q${Math.floor((month - 1) / 3) + 1}`;
  }
  return monthKey(anchorDate);
}

function serializeBalanceSheet(balanceSheet) {
  return {
    ...balanceSheet,
    balances: Object.fromEntries(balanceSheet.balances.entries()),
    cashAccounts: balanceSheet.cashAccounts.map((account) => ({ ...account })),
    prepaidAccounts: balanceSheet.prepaidAccounts.map((account) => ({ ...account })),
    fixedAccounts: balanceSheet.fixedAccounts.map((account) => ({ ...account })),
    liabilityAccounts: balanceSheet.liabilityAccounts.map((account) => ({ ...account })),
  };
}

export function createReportSnapshot(state, periodType, anchorDate) {
  const range = getPeriodRange(periodType, anchorDate);
  const periodKey = periodKeyFor(periodType, anchorDate);
  const profitStatement = getProfitStatement(state, range.start, range.end);
  const cashFlowStatement = getCashFlowStatement(state, range.start, range.end);
  const balanceSheet = getBalanceSheet(state, range.end);
  const equityStatement = getEquityStatement(state, range.start, range.end);
  const netWorthBridge = getNetWorthBridge(state, range.start, range.end);
  const reserveSummary = (state.reserveCards || []).map((reserve) => ({
    reserve: { ...reserve },
    summary: getReserveSummary(state, reserve.id),
  }));
  const loanSummary = (state.loans || []).map((loan) => ({
    loan: { ...loan },
    summary: getLoanSummary(loan, state.loanPayments || []),
  }));
  const assetSchedule = (state.assets || []).map((asset) => ({
    ...asset,
    netBookValueCents: getAssetNetBookValue(state, asset, range.end),
  }));
  const prepaidSchedule = (state.prepaids || []).map((prepaid) => ({
    ...prepaid,
    remainingCents: prepaidRemaining(state, prepaid.id),
  }));

  const snapshot = {
    id: crypto.randomUUID(),
    periodType,
    periodKey,
    startDate: range.start,
    endDate: range.end,
    generatedAt: new Date().toISOString(),
    ledgerVersion: 2,
    dataVersion: (state.reportSnapshots || []).length + 1,
    label: `${range.label}结账快照`,
    status: "current",
    snapshot: {
      profitStatement: {
        ...profitStatement,
        entries: undefined,
      },
      cashFlowStatement,
      balanceSheet: serializeBalanceSheet(balanceSheet),
      equityStatement,
      netWorthBridge,
      reserveSummary: {
        totalCents: getReserveTotal(state),
        items: reserveSummary,
      },
      loanSummary,
      assetSchedule,
      prepaidSchedule,
      entryCount: state.entries.filter(
        (entry) => entry.date >= range.start && entry.date <= range.end,
      ).length,
    },
  };
  state.reportSnapshots.push(snapshot);
  audit(state, "create_snapshot", `${periodType}:${periodKey}`);
  return snapshot;
}

export function getSnapshotById(state, snapshotId) {
  return (state.reportSnapshots || []).find((snapshot) => snapshot.id === snapshotId);
}

export function getLatestSnapshotForPeriod(state, periodType, periodKey) {
  return [...(state.reportSnapshots || [])]
    .filter((snapshot) => snapshot.periodType === periodType && snapshot.periodKey === periodKey)
    .sort((a, b) => b.generatedAt.localeCompare(a.generatedAt))[0];
}

export function compareCurrentWithSnapshot(state, snapshotId) {
  const snapshot = getSnapshotById(state, snapshotId);
  if (!snapshot) throw new Error("找不到报表快照");
  const current = createReportSnapshot(
    { ...structuredClone(state), reportSnapshots: [] },
    snapshot.periodType,
    snapshot.startDate,
  ).snapshot;
  return {
    snapshot,
    same:
      JSON.stringify(current.profitStatement) ===
        JSON.stringify(snapshot.snapshot.profitStatement) &&
      JSON.stringify(current.balanceSheet) ===
        JSON.stringify(snapshot.snapshot.balanceSheet) &&
      JSON.stringify(current.cashFlowStatement) ===
        JSON.stringify(snapshot.snapshot.cashFlowStatement),
    current,
  };
}

export function markSnapshotStale(state, snapshotId) {
  const snapshot = getSnapshotById(state, snapshotId);
  if (!snapshot) throw new Error("找不到报表快照");
  snapshot.status = "stale";
  return snapshot;
}

export function closeMonthWithSnapshot(state, targetMonthKey) {
  if (getPeriodLock(state, targetMonthKey, "month")) {
    throw new Error(`期间 ${targetMonthKey} 已锁定`);
  }
  assertDateOpen(state, `${targetMonthKey}-01`);
  postPeriodAdjustments(state, targetMonthKey);
  const validation = validateState(state);
  if (!validation.valid) {
    throw new Error(`结账校验失败：${validation.errors.join("；")}`);
  }
  const snapshot = createReportSnapshot(state, "month", `${targetMonthKey}-01`);
  lockPeriod(state, targetMonthKey, snapshot.id);
  return snapshot;
}
