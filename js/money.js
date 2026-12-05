export function yuanToCents(value) {
  const text = String(value ?? "").trim();
  if (!text) return 0;

  const negative = text.startsWith("-");
  const normalized = text.replace(/[^\d.]/g, "");
  if (!normalized) return 0;

  const [wholePart = "0", fractionPart = ""] = normalized.split(".");
  const whole = Number.parseInt(wholePart || "0", 10);
  const fraction = Number.parseInt((fractionPart + "00").slice(0, 2), 10);
  const cents = (Number.isFinite(whole) ? whole : 0) * 100 + (Number.isFinite(fraction) ? fraction : 0);
  return negative ? -cents : cents;
}

export function centsToYuan(cents) {
  return (Number(cents || 0) / 100).toFixed(2);
}

export function formatMoney(cents, options = {}) {
  const { showSymbol = true, signed = false } = options;
  const value = Number(cents || 0) / 100;
  const formatted = new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(value));

  const sign = value < 0 ? "-" : signed && value > 0 ? "+" : "";
  return `${sign}${showSymbol ? "¥" : ""}${formatted}`;
}

export function formatCompactMoney(cents) {
  const value = Math.round(Number(cents || 0) / 100);
  return new Intl.NumberFormat("zh-CN", {
    notation: Math.abs(value) >= 10000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatDate(dateString) {
  if (!dateString) return "";
  const [year, month, day] = dateString.split("-");
  return `${year}.${month}.${day}`;
}

export function todayString() {
  return toDateString(new Date());
}

export function toDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function monthKey(dateString) {
  return (dateString || todayString()).slice(0, 7);
}

export function monthBounds(year, monthIndex) {
  const start = `${year}-${String(monthIndex + 1).padStart(2, "0")}-01`;
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  const end = `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { start, end };
}

export function parseLocalDate(dateString) {
  const [year, month, day] = String(dateString).split("-").map(Number);
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

export function isValidDateString(dateString) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateString || ""));
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function addMonths(dateString, months) {
  if (!isValidDateString(dateString)) throw new Error("日期格式无效");
  const date = parseLocalDate(dateString);
  const targetMonthStart = new Date(
    date.getFullYear(),
    date.getMonth() + Number(months || 0),
    1,
    12,
    0,
    0,
    0,
  );
  const lastDay = new Date(
    targetMonthStart.getFullYear(),
    targetMonthStart.getMonth() + 1,
    0,
    12,
    0,
    0,
    0,
  ).getDate();
  targetMonthStart.setDate(Math.min(date.getDate(), lastDay));
  return toDateString(targetMonthStart);
}

export function firstDayOfNextMonth(dateString) {
  const date = parseLocalDate(dateString);
  date.setMonth(date.getMonth() + 1, 1);
  return toDateString(date);
}

export function lastDayOfMonthFor(dateString) {
  const date = parseLocalDate(dateString);
  const end = new Date(date.getFullYear(), date.getMonth() + 1, 0, 12, 0, 0, 0);
  return toDateString(end);
}

export function monthIndexBetween(startDate, targetMonthKey) {
  const start = parseLocalDate(startDate);
  const [targetYear, targetMonth] = targetMonthKey.split("-").map(Number);
  return (targetYear - start.getFullYear()) * 12 + (targetMonth - 1 - start.getMonth());
}

export function safeNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}
