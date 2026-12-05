import { ACCOUNTS } from "./accounts.js";
import { normalizeAIDraft, normalizeAIDraftBatch } from "./parser.js";

export function aiConfigured(settings) {
  return Boolean(settings?.aiEnabled && settings?.aiEndpoint && settings?.aiModel);
}

function extractJson(content) {
  const trimmed = String(content || "").trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) return trimmed;
  const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (match) return match[1].trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) return trimmed.slice(start, end + 1);
  throw new Error("模型没有返回 JSON");
}

export async function parseWithAI(text, settings) {
  const endpoint = String(settings.aiEndpoint).replace(/\/+$/, "");
  const accountHints = ACCOUNTS.filter(
    (account) => ["asset", "liability", "income", "expense"].includes(account.type),
  )
    .map((account) => `${account.id}:${account.name}`)
    .join("\n");

  const response = await fetch(`${endpoint}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(settings.aiApiKey ? { Authorization: `Bearer ${settings.aiApiKey}` } : {}),
    },
    body: JSON.stringify({
      model: settings.aiModel,
      temperature: 0.1,
      messages: [
        {
          role: "system",
          content:
            "你是家庭管理会计的自然语言解析器。只输出 JSON，不要解释。金额用元。不得虚构金额、日期或账户。信息不足时在 warnings 中列出。",
        },
        {
          role: "user",
          content: `可用账户：\n${accountHints}\n\n用户原话：${text}\n\n输出字段：type(date, description, amountYuan, paymentAccountId, expenseAccountId, incomeAccountId, assetClass, usefulLifeMonths, residualPercent, prepaidType, months, liabilityAccountId, fromAccountId, toAccountId, confidence, warnings)。type 只能是 expense/income/transfer/asset_purchase/prepaid_purchase/debt_payment。`,
        },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error(`模型请求失败：${response.status}`);
  }
  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  return normalizeAIDraft(JSON.parse(extractJson(content)), settings);
}

export async function parseBatchWithAI(text, settings) {
  const endpoint = String(settings.aiEndpoint).replace(/\/+$/, "");
  const accountHints = ACCOUNTS.filter(
    (account) => ["asset", "liability", "income", "expense"].includes(account.type),
  )
    .map((account) => `${account.id}:${account.name}`)
    .join("\n");

  const response = await fetch(`${endpoint}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(settings.aiApiKey ? { Authorization: `Bearer ${settings.aiApiKey}` } : {}),
    },
    body: JSON.stringify({
      model: settings.aiModel,
      temperature: 0.1,
      messages: [
        {
          role: "system",
          content:
            "你是家庭管理会计的批量自然语言解析器。只输出 JSON，不要解释。金额用元。不得虚构金额、日期或账户。最多输出 20 笔交易，每笔都必须包含 type。",
        },
        {
          role: "user",
          content: `可用账户：\n${accountHints}\n\n用户原话：${text}\n\n输出格式：{"transactions":[{"type":"expense|income|transfer|asset_purchase|prepaid_purchase|debt_payment","date":"YYYY-MM-DD","description":"事项","amountYuan":35,"paymentAccountId":"wechat","expenseAccountId":"food","incomeAccountId":"salary_income","assetClass":"electronics","usefulLifeMonths":36,"residualPercent":0,"prepaidType":"insurance","months":12,"liabilityAccountId":"credit_card","fromAccountId":"bank","toAccountId":"investment_asset","investmentName":"基金名称","confidence":0.9,"warnings":[]}]}`,
        },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error(`模型请求失败：${response.status}`);
  }
  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  return normalizeAIDraftBatch(JSON.parse(extractJson(content)), settings);
}
