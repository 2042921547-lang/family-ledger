import { monthBounds } from "./money.js";
import { audit } from "./store.js";

export function monthPeriodRange(periodKey) {
  const [year, month] = String(periodKey).split("-").map(Number);
  if (!year || !month || month < 1 || month > 12) {
    throw new Error("月份格式应为 YYYY-MM");
  }
  return monthBounds(year, month - 1);
}

export function getPeriodLock(state, periodKey, periodType = "month") {
  return (state.periodLocks || []).find(
    (lock) =>
      lock.periodType === periodType &&
      lock.periodKey === periodKey &&
      lock.status === "locked",
  );
}

export function isDateLocked(state, date) {
  return (state.periodLocks || []).some(
    (lock) =>
      lock.periodType === "month" &&
      lock.status === "locked" &&
      date >= lock.startDate &&
      date <= lock.endDate,
  );
}

export function assertDateOpen(state, date) {
  if (isDateLocked(state, date)) {
    throw new Error(`期间 ${date.slice(0, 7)} 已锁定，请先重新打开期间`);
  }
}

export function lockPeriod(state, periodKey, snapshotId = null) {
  const existing = getPeriodLock(state, periodKey, "month");
  if (existing) return existing;
  const range = monthPeriodRange(periodKey);
  const lock = {
    id: crypto.randomUUID(),
    periodType: "month",
    periodKey,
    startDate: range.start,
    endDate: range.end,
    status: "locked",
    lockedAt: new Date().toISOString(),
    lockedBy: "local_user",
    reopenedAt: null,
    reopenReason: "",
    snapshotId,
  };
  state.periodLocks.push(lock);
  audit(state, "lock_period", periodKey);
  return lock;
}

export function reopenPeriod(state, periodKey, reason) {
  if (!String(reason || "").trim()) throw new Error("重新打开期间必须填写原因");
  const lock = getPeriodLock(state, periodKey, "month");
  if (!lock) throw new Error("该期间未锁定");

  lock.status = "open";
  lock.reopenedAt = new Date().toISOString();
  lock.reopenReason = String(reason).trim();

  for (const snapshot of state.reportSnapshots || []) {
    if (
      snapshot.periodType === "month" &&
      snapshot.periodKey === periodKey &&
      snapshot.status === "current"
    ) {
      snapshot.status = "stale";
    }
  }
  audit(state, "reopen_period", `${periodKey}: ${lock.reopenReason}`);
  return lock;
}

export function listLockedPeriods(state) {
  return (state.periodLocks || [])
    .filter((lock) => lock.status === "locked")
    .sort((a, b) => b.periodKey.localeCompare(a.periodKey));
}
