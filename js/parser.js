import {
  ASSET_CLASSES,
  CASH_ACCOUNT_IDS,
  EXPENSE_KEYWORDS,
  PREPAID_TYPES,
  TRANSFER_TARGET_ACCOUNTS,
  accountById,
} from "./accounts.js";
import {
  isValidDateString,
  todayString,
  toDateString,
  yuanToCents,
} from "./money.js";

const PAYMENT_KEYWORDS = [
  { keywords: ["微信", "wechat"], accountId: "wechat" },
  { keywords: ["支付宝", "alipay"], accountId: "alipay" },
  { keywords: ["信用卡"], accountId: "credit_card" },
  { keywords: ["余额宝", "货币基金"], accountId: "money_fund" },
  { keywords: ["现金"], accountId: "cash" },
  { keywords: ["银行卡", "银行", "储蓄卡"], accountId: "bank" },
];

const ASSET_KEYWORDS = [
  { keywords: ["电脑", "笔记本", "显示器", "相机", "耳机", "平板", "手机"], assetClass: "electronics" },
  { keywords: ["冰箱", "洗衣机", "空调", "电视", "家电"], assetClass: "appliance" },
  { keywords: ["家具", "沙发", "床", "桌子", "柜子"], assetClass: "furniture" },
  { keywords: ["汽车", "车", "电动车", "自行车"], assetClass: "vehicle" },
  { keywords: ["装修", "硬装", "软装"], assetClass: "renovation" },
];

const INCOME_KEYWORDS = [
  { keywords: ["工资", "薪水", "薪资", "发薪"], accountId: "salary_income" },
  { keywords: ["奖金", "年终奖", "绩效"], accountId: "bonus_income" },
  { keywords: ["副业", "经营", "项目收入", "稿费", "劳务"], accountId: "business_income" },
  { keywords: ["利息", "股息", "分红"], accountId: "interest_income" },
  { keywords: ["红包", "礼金", "收到礼"], accountId: "gift_income" },
];

function includesAny(text, keywords) {
  return keywords.some((keyword) => text.includes(keyword));
}

function extractAmount(text) {
  const matches = [...text.matchAll(/(?:¥|￥)?\s*(\d+(?:\.\d{1,2})?)\s*(?:元|块|rmb)?/gi)];
  if (!matches.length) return 0;
  return yuanToCents(matches[0][1]);
}

function removeTextRange(text, index, length) {
  return `${text.slice(0, index)} ${text.slice(index + length)}`;
}

function dateFromParts(year, month, day) {
  const date = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isValidDateString(date) ? date : null;
}

function extractDate(text, fallback = todayString()) {
  const fullDatePattern =
    /(?<!\d)(20\d{2})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?(?!\d)/g;
  const fullDateMatches = [...text.matchAll(fullDatePattern)];
  let invalidDateMatch = null;
  for (const match of fullDateMatches) {
    const date = dateFromParts(Number(match[1]), Number(match[2]), Number(match[3]));
    if (date) {
      return {
        date,
        text: removeTextRange(text, match.index, match[0].length),
        warning: "",
      };
    }
    invalidDateMatch ||= match;
  }

  let workingText = text;
  if (invalidDateMatch) {
    workingText = removeTextRange(
      workingText,
      invalidDateMatch.index,
      invalidDateMatch[0].length,
    );
  }

  const monthDayPattern = /(?<!\d)(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?(?!\d)/g;
  let invalidMonthDayMatch = null;
  for (const match of workingText.matchAll(monthDayPattern)) {
    const month = Number(match[1]);
    if (month < 1 || month > 12) continue;
    const date = dateFromParts(new Date().getFullYear(), month, Number(match[2]));
    if (date) {
      return {
        date,
        text: removeTextRange(workingText, match.index, match[0].length),
        warning: "",
      };
    }
    invalidMonthDayMatch ||= match;
  }

  if (invalidMonthDayMatch) {
    const cleanedText = removeTextRange(
      workingText,
      invalidMonthDayMatch.index,
      invalidMonthDayMatch[0].length,
    );
    return {
      date: fallback,
      text: cleanedText,
      warning: `日期“${invalidMonthDayMatch[0]}”无效，已使用${fallback}`,
    };
  }

  if (invalidDateMatch) {
    return {
      date: fallback,
      text: workingText,
      warning: `日期“${invalidDateMatch[0]}”无效，已使用${fallback}`,
    };
  }

  const date = new Date(fallback);
  if (!Number.isFinite(date.getTime())) date.setTime(Date.now());
  if (text.includes("前天")) date.setDate(date.getDate() - 2);
  if (text.includes("昨天")) date.setDate(date.getDate() - 1);
  return { date: toDateString(date), text, warning: "" };
}

function extractPayment(text, fallback = "bank") {
  for (const item of PAYMENT_KEYWORDS) {
    if (includesAny(text, item.keywords)) return item.accountId;
  }
  return fallback;
}

function inferExpenseAccount(text) {
  let best = { accountId: "other_expense", score: 0 };
  for (const [accountId, keywords] of Object.entries(EXPENSE_KEYWORDS)) {
    const score = keywords.reduce(
      (total, keyword) => total + (text.toLowerCase().includes(keyword) ? 1 : 0),
      0,
    );
    if (score > best.score) best = { accountId, score };
  }
  return best;
}

function inferIncomeAccount(text) {
  for (const item of INCOME_KEYWORDS) {
    if (includesAny(text, item.keywords)) return item.accountId;
  }
  return "other_income";
}

function inferAssetClass(text) {
  for (const item of ASSET_KEYWORDS) {
    if (includesAny(text, item.keywords)) return item.assetClass;
  }
  return null;
}

function extractMonths(text, fallback) {
  const monthMatch = text.match(/(\d{1,3})\s*个?月/);
  if (monthMatch) return Math.max(1, Number(monthMatch[1]));
  const yearMatch = text.match(/(\d{1,2})\s*年/);
  if (yearMatch) return Math.max(1, Number(yearMatch[1]) * 12);
  return fallback;
}

function extractTransferAccounts(text) {
  const accounts = [];
  for (const item of PAYMENT_KEYWORDS) {
    if (item.accountId === "credit_card") continue;
    if (includesAny(text, item.keywords)) accounts.push(item.accountId);
  }
  const unique = [...new Set(accounts)];
  return {
    fromAccountId: unique[0] || "bank",
    toAccountId: unique[1] || "money_fund",
  };
}

function isInvestmentTransfer(text) {
  return (
    includesAny(text, ["投资", "基金", "股票", "理财", "证券", "黄金"]) &&
    includesAny(text, ["转入", "转到", "购买", "申购", "投资", "买入"])
  );
}

function inferPrepaidType(text) {
  if (text.includes("保险") || text.includes("保费")) return "insurance";
  if (text.includes("房租")) return "rent";
  if (text.includes("学费") || text.includes("课程")) return "education";
  return "service";
}

export function parseNaturalLanguage(text, settings = {}) {
  const normalized = String(text || "").trim();
  const dateResult = extractDate(normalized);
  const amountCents = extractAmount(dateResult.text);
  const date = dateResult.date;
  const paymentAccountId = extractPayment(normalized);
  const threshold = Number(settings.capitalizationThresholdCents || 200000);
  const warnings = [];

  if (dateResult.warning) warnings.push(dateResult.warning);
  if (!normalized) {
    return {
      type: "expense",
      date,
      amountCents: 0,
      description: "",
      paymentAccountId,
      warnings: ["请输入交易内容"],
      confidence: 0,
    };
  }
  if (!amountCents) warnings.push("未识别金额");

  if (
    includesAny(normalized, ["转账", "转到", "转入", "转出"]) ||
    isInvestmentTransfer(normalized)
  ) {
    const accounts = extractTransferAccounts(normalized);
    return {
      type: "transfer",
      date,
      amountCents,
      description: normalized,
      fromAccountId: accounts.fromAccountId,
      toAccountId: isInvestmentTransfer(normalized)
        ? "investment_asset"
        : accounts.toAccountId,
      investmentName: isInvestmentTransfer(normalized) ? normalized : "",
      warnings,
      confidence: amountCents ? 0.9 : 0.35,
    };
  }

  if (includesAny(normalized, ["还信用卡", "还花呗", "还贷款", "还款"])) {
    const liabilityAccountId =
      normalized.includes("房贷") || normalized.includes("车贷") || normalized.includes("贷款")
        ? "loan"
        : "credit_card";
    return {
      type: "debt_payment",
      date,
      amountCents,
      interestCents: 0,
      description: normalized,
      liabilityAccountId,
      paymentAccountId: paymentAccountId === "credit_card" ? "bank" : paymentAccountId,
      warnings,
      confidence: amountCents ? 0.86 : 0.35,
    };
  }

  const looksLikeIncome = includesAny(normalized, ["工资", "收入", "奖金", "到账", "收到", "分红", "利息", "红包"]);
  if (looksLikeIncome) {
    return {
      type: "income",
      date,
      amountCents,
      description: normalized,
      incomeAccountId: inferIncomeAccount(normalized),
      paymentAccountId: paymentAccountId === "credit_card" ? "bank" : paymentAccountId,
      warnings,
      confidence: amountCents ? 0.92 : 0.35,
    };
  }

  if (includesAny(normalized, ["年缴", "每年", "保障期", "预付", "订阅一年"]) && amountCents >= threshold) {
    const prepaidType = inferPrepaidType(normalized);
    const definition = PREPAID_TYPES[prepaidType];
    return {
      type: "prepaid_purchase",
      date,
      amountCents,
      description: normalized,
      prepaidType,
      paymentAccountId,
      months: extractMonths(normalized, definition.defaultMonths),
      warnings,
      confidence: amountCents ? 0.87 : 0.35,
    };
  }

  const assetClass = inferAssetClass(normalized);
  if (assetClass && amountCents >= threshold && includesAny(normalized, ["买", "购", "换", "入手"])) {
    const definition = ASSET_CLASSES[assetClass];
    return {
      type: "asset_purchase",
      date,
      amountCents,
      description: normalized,
      assetClass,
      paymentAccountId,
      usefulLifeMonths: extractMonths(normalized, definition.defaultMonths),
      residualPercent: definition.defaultResidualPercent || 0,
      warnings,
      confidence: amountCents ? 0.88 : 0.35,
    };
  }

  const category = inferExpenseAccount(normalized);
  if (category.score === 0) warnings.push("未识别费用类别，暂归入其他生活支出");
  return {
    type: "expense",
    date,
    amountCents,
    description: normalized,
    expenseAccountId: category.accountId,
    paymentAccountId,
    warnings,
    confidence: amountCents ? (category.score > 0 ? 0.9 : 0.62) : 0.3,
  };
}

export function splitTransactionText(text) {
  const dotMarker = "__LEDGER_DOT__";
  const protectedText = String(text || "")
    .replace(
      /\b(20\d{2})\.(\d{1,2})\.(\d{1,2})\b/g,
      `$1${dotMarker}$2${dotMarker}$3`,
    )
    .replace(/(\d)\.(\d{1,2})(?!\d)/g, `$1${dotMarker}$2`);

  const pieces = protectedText
    .split(/\r?\n|[，,；;。]|(?<!\d)\.(?!\d)|然后|另外|还有|以及/g)
    .map((piece) =>
      piece
        .replace(/^\s*(?:\d+[.、)]|[-*])\s*/, "")
        .replaceAll(dotMarker, ".")
        .trim(),
    )
    .filter(Boolean);

  const segments = [];
  for (const piece of pieces) {
    const segmentHasAmount = extractAmount(piece) > 0;
    if (!segmentHasAmount && segments.length && !/^\d/.test(piece)) {
      segments[segments.length - 1] = `${segments.at(-1)}，${piece}`;
      continue;
    }
    segments.push(piece);
  }
  return segments;
}

export function parseNaturalLanguageBatch(text, settings = {}) {
  const segments = splitTransactionText(text);
  if (!segments.length) return [];
  return segments.slice(0, 20).map((segment) => ({
    ...parseNaturalLanguage(segment, settings),
    rawText: segment,
    selected: true,
    validationErrors: [],
  }));
}

export function normalizeAIDraft(raw, settings = {}) {
  const fallback = parseNaturalLanguage(raw.description || "", settings);
  const validAIDate = isValidDateString(raw.date);
  const allowedTypes = new Set([
    "expense",
    "income",
    "transfer",
    "asset_purchase",
    "prepaid_purchase",
    "debt_payment",
  ]);
  if (!allowedTypes.has(raw.type)) return fallback;

  const amountCents = raw.amountCents
    ? Math.round(Number(raw.amountCents))
    : raw.amountYuan
      ? yuanToCents(raw.amountYuan)
      : fallback.amountCents;

  const draft = {
    ...fallback,
    ...raw,
    type: raw.type,
    date: validAIDate ? raw.date : fallback.date,
    amountCents,
    description: raw.description || fallback.description,
    confidence: Number(raw.confidence ?? 0.75),
    warnings: [
      ...(Array.isArray(raw.warnings) ? raw.warnings : []),
      ...(raw.date && !validAIDate ? ["模型返回的日期无效，已使用规则解析日期"] : []),
    ],
  };

  if (draft.type === "expense") {
    draft.expenseAccountId =
      accountById(raw.expenseAccountId)?.type === "expense" ? raw.expenseAccountId : fallback.expenseAccountId;
  }

  if (draft.type === "income") {
    draft.incomeAccountId =
      accountById(raw.incomeAccountId)?.type === "income" ? raw.incomeAccountId : fallback.incomeAccountId || "other_income";
  }

  if (draft.type === "asset_purchase") {
    draft.assetClass = ASSET_CLASSES[raw.assetClass] ? raw.assetClass : fallback.assetClass || "electronics";
    draft.usefulLifeMonths = Math.max(
      1,
      Math.round(Number(raw.usefulLifeMonths || ASSET_CLASSES[draft.assetClass].defaultMonths)),
    );
    draft.residualPercent = Math.min(95, Math.max(0, Number(raw.residualPercent || 0)));
  }

  if (draft.type === "prepaid_purchase") {
    draft.prepaidType = PREPAID_TYPES[raw.prepaidType] ? raw.prepaidType : fallback.prepaidType || "service";
    draft.months = Math.max(
      1,
      Math.round(Number(raw.months || PREPAID_TYPES[draft.prepaidType].defaultMonths)),
    );
  }

  if (draft.type === "debt_payment") {
    draft.liabilityAccountId =
      accountById(raw.liabilityAccountId)?.type === "liability"
        ? raw.liabilityAccountId
        : fallback.liabilityAccountId || "credit_card";
  }

  if (draft.type === "transfer") {
    draft.fromAccountId = CASH_ACCOUNT_IDS.has(raw.fromAccountId)
      ? raw.fromAccountId
      : fallback.fromAccountId || "bank";
    draft.toAccountId = TRANSFER_TARGET_ACCOUNTS.some(
      (account) => account.id === raw.toAccountId,
    )
      ? raw.toAccountId
      : fallback.toAccountId || "money_fund";
    draft.investmentName =
      draft.toAccountId === "investment_asset"
        ? raw.investmentName || fallback.investmentName || draft.description
        : "";
  }

  const validPayment =
    raw.paymentAccountId === "credit_card" ||
    CASH_ACCOUNT_IDS.has(raw.paymentAccountId);
  if (validPayment) {
    if (draft.type === "income" || draft.type === "debt_payment") {
      draft.paymentAccountId = CASH_ACCOUNT_IDS.has(raw.paymentAccountId)
        ? raw.paymentAccountId
        : fallback.paymentAccountId || "bank";
    } else {
      draft.paymentAccountId = raw.paymentAccountId;
    }
  } else {
    draft.paymentAccountId = fallback.paymentAccountId || "bank";
  }

  return draft;
}

export function normalizeAIDraftBatch(raw, settings = {}) {
  const transactions = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.transactions)
      ? raw.transactions
      : raw && typeof raw === "object"
        ? [raw]
        : [];

  return transactions.slice(0, 20).map((transaction) => {
    const draft = normalizeAIDraft(transaction, settings);
    const validationErrors = [];
    if (!Number.isInteger(draft.amountCents) || draft.amountCents <= 0) {
      validationErrors.push("金额必须大于零");
    }
    if (!isValidDateString(draft.date)) {
      validationErrors.push("日期无效");
    }
    return {
      ...draft,
      rawText: transaction.rawText || transaction.description || "",
      selected: true,
      validationErrors,
    };
  });
}
