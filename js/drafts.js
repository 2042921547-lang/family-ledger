import {
  postAssetPurchase,
  postDebtPayment,
  postExpense,
  postIncome,
  postPrepaidPurchase,
  postTransfer,
} from "./ledger.js";
import { validateState } from "./store.js";

export function postDraft(state, draft, source = "manual") {
  if (!draft.amountCents || draft.amountCents <= 0) throw new Error("金额必须大于零");
  const description = String(draft.description || "").trim() || "未命名交易";
  const payloadSource = ["ai", "nl", "batch-ai", "batch-nl"].includes(source)
    ? source
    : "manual";
  const tags = Array.isArray(draft.tags) ? draft.tags : [];

  if (draft.type === "expense") {
    return postExpense(state, {
      date: draft.date,
      amountCents: draft.amountCents,
      description,
      expenseAccountId: draft.expenseAccountId,
      paymentAccountId: draft.paymentAccountId,
      tags,
      source: payloadSource,
    });
  }
  if (draft.type === "income") {
    return postIncome(state, {
      date: draft.date,
      amountCents: draft.amountCents,
      description,
      incomeAccountId: draft.incomeAccountId,
      paymentAccountId: draft.paymentAccountId,
      tags,
      source: payloadSource,
    });
  }
  if (draft.type === "transfer") {
    return postTransfer(state, {
      date: draft.date,
      amountCents: draft.amountCents,
      description,
      fromAccountId: draft.fromAccountId,
      toAccountId: draft.toAccountId,
      investmentName: draft.investmentName || "",
      source: payloadSource,
    });
  }
  if (draft.type === "asset_purchase") {
    return postAssetPurchase(state, {
      date: draft.date,
      amountCents: draft.amountCents,
      description,
      assetClass: draft.assetClass,
      paymentAccountId: draft.paymentAccountId,
      usefulLifeMonths: draft.usefulLifeMonths,
      residualPercent: draft.residualPercent,
      source: payloadSource,
    });
  }
  if (draft.type === "prepaid_purchase") {
    return postPrepaidPurchase(state, {
      date: draft.date,
      amountCents: draft.amountCents,
      description,
      prepaidType: draft.prepaidType,
      paymentAccountId: draft.paymentAccountId,
      months: draft.months,
      source: payloadSource,
    });
  }
  if (draft.type === "debt_payment") {
    return postDebtPayment(state, {
      date: draft.date,
      principalCents: draft.amountCents,
      interestCents: draft.interestCents || 0,
      description,
      liabilityAccountId: draft.liabilityAccountId,
      paymentAccountId: draft.paymentAccountId,
      source: payloadSource,
    });
  }
  throw new Error("不支持的交易类型");
}

export function commitDraftBatch(state, drafts, source = "batch-nl") {
  const working = structuredClone(state);
  const entries = drafts.map((draft) => postDraft(working, draft, source));
  const validation = validateState(working);
  if (!validation.valid) {
    throw new Error(`整批校验失败：${validation.errors.join("；")}`);
  }
  return { nextState: working, entries };
}
