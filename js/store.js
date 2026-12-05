import { ACCOUNT_MAP, ASSET_CLASSES, PREPAID_TYPES } from "./accounts.js";
import { addMonths, isValidDateString } from "./money.js";

const STORAGE_KEY = "family-ledger-v1";
const STORAGE_KEY_V2 = "family-ledger-v2";
const CURRENT_VERSION = 2;

export function createInitialState() {
  const now = new Date().toISOString();
  return {
    version: CURRENT_VERSION,
    createdAt: now,
    updatedAt: now,
    migratedAt: null,
    migrationSourceVersion: null,
    settings: {
      capitalizationThresholdCents: 200000,
      aiEnabled: false,
      aiEndpoint: "http://localhost:11434/v1",
      aiModel: "qwen2.5:7b",
      aiApiKey: "",
      enableMultiTransaction: true,
      pwaInstallPromptDismissed: false,
    },
    entries: [],
    assets: [],
    prepaids: [],
    reserveCards: [],
    reserveMovements: [],
    loans: [],
    loanPayments: [],
    reportSnapshots: [],
    periodLocks: [],
    auditLog: [],
  };
}

function migrateAsset(asset) {
  const definition = ASSET_CLASSES[asset.assetClass] || ASSET_CLASSES.other;
  return {
    status: "active",
    disposedAt: null,
    residualCents: 0,
    lifeMonths: definition.defaultMonths,
    assetAccountId: definition.accountId,
    disposalProceedsCents: 0,
    disposalReason: "",
    disposalEntryId: null,
    impairmentCents: 0,
    impairmentDate: null,
    impairmentEntryId: null,
    impairmentReason: "",
    lastDepreciationMonth: null,
    notes: "",
    ...asset,
  };
}

function migratePrepaid(prepaid) {
  const definition = PREPAID_TYPES[prepaid.prepaidType] || PREPAID_TYPES.service;
  const months = Math.max(1, Math.round(Number(prepaid.months || definition.defaultMonths)));
  return {
    status: "active",
    completedAt: null,
    months,
    endDate:
      prepaid.endDate ||
      (isValidDateString(prepaid.startDate) ? addMonths(prepaid.startDate, months) : null),
    assetAccountId: definition.assetAccountId,
    expenseAccountId: definition.expenseAccountId,
    paymentAccountId: "bank",
    notes: "",
    ...prepaid,
  };
}

export function migrateState(input) {
  const initial = createInitialState();
  if (!input || typeof input !== "object") return initial;

  const sourceVersion = Number(input.version || 1);
  const migrated = {
    ...initial,
    ...input,
    version: CURRENT_VERSION,
    updatedAt: input.updatedAt || new Date().toISOString(),
    migratedAt:
      sourceVersion < CURRENT_VERSION
        ? new Date().toISOString()
        : input.migratedAt || null,
    migrationSourceVersion:
      sourceVersion < CURRENT_VERSION
        ? sourceVersion
        : input.migrationSourceVersion || null,
    settings: {
      ...initial.settings,
      ...(input.settings || {}),
    },
    entries: Array.isArray(input.entries) ? input.entries : [],
    assets: Array.isArray(input.assets) ? input.assets.map(migrateAsset) : [],
    prepaids: Array.isArray(input.prepaids) ? input.prepaids.map(migratePrepaid) : [],
    reserveCards: Array.isArray(input.reserveCards) ? input.reserveCards : [],
    reserveMovements: Array.isArray(input.reserveMovements) ? input.reserveMovements : [],
    loans: Array.isArray(input.loans) ? input.loans : [],
    loanPayments: Array.isArray(input.loanPayments) ? input.loanPayments : [],
    reportSnapshots: Array.isArray(input.reportSnapshots) ? input.reportSnapshots : [],
    periodLocks: Array.isArray(input.periodLocks) ? input.periodLocks : [],
    auditLog: Array.isArray(input.auditLog) ? input.auditLog : [],
  };

  // Version 1 used no dedicated report snapshot arrays. Preserve any old
  // arrays if they already exist, but always expose the complete V2 shape.
  return migrated;
}

export function normalizeState(input) {
  return migrateState(input);
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function validateAccountReference(accountId, label, errors, predicate = null) {
  if (accountId === undefined || accountId === null || accountId === "") return;
  const account = ACCOUNT_MAP.get(accountId);
  if (!account) {
    errors.push(`${label}引用了未知科目 ${accountId}`);
    return;
  }
  if (predicate && !predicate(account)) errors.push(`${label}引用的科目类型不正确：${accountId}`);
}

function validateDate(dateString, label, errors) {
  if (!isValidDateString(dateString)) errors.push(`${label}日期无效：${dateString || "空"}`);
}

function validateInteger(value, label, errors, { min = null, max = null } = {}) {
  if (!Number.isInteger(value)) {
    errors.push(`${label}不是整数分`);
    return;
  }
  if (min !== null && value < min) errors.push(`${label}不能小于 ${min}`);
  if (max !== null && value > max) errors.push(`${label}不能大于 ${max}`);
}

function validateReference(id, knownIds, label, errors) {
  if (id === undefined || id === null || id === "") return;
  if (!knownIds.has(id)) errors.push(`${label}引用了不存在的记录 ${id}`);
}

function validateImportPayload(input) {
  if (!isRecord(input)) throw new Error("备份内容必须是 JSON 对象");
  const version = Number(input.version);
  if (!Number.isInteger(version) || version < 1 || version > CURRENT_VERSION) {
    throw new Error(`不支持的账本版本：${input.version ?? "缺失"}`);
  }
  if (!isRecord(input.settings)) throw new Error("备份缺少有效的 settings");
  for (const field of ["entries", "assets", "prepaids"]) {
    if (!Array.isArray(input[field])) throw new Error(`备份缺少有效的 ${field} 数组`);
  }
}

export function validateState(state) {
  const errors = [];
  if (!isRecord(state)) return { valid: false, errors: ["状态不是对象"] };
  if (state.version !== CURRENT_VERSION) errors.push(`状态版本不是 ${CURRENT_VERSION}`);

  const collections = [
    ["entries", "分录", state.entries],
    ["assets", "资产", state.assets],
    ["prepaids", "预付费用", state.prepaids],
    ["reserveCards", "储备", state.reserveCards],
    ["reserveMovements", "储备变动", state.reserveMovements],
    ["loans", "借款", state.loans],
    ["loanPayments", "借款还款", state.loanPayments],
    ["reportSnapshots", "报表快照", state.reportSnapshots],
    ["periodLocks", "期间锁定", state.periodLocks],
    ["auditLog", "审计记录", state.auditLog],
  ];
  const knownIds = new Map();
  const entryIds = new Set();
  const assetIds = new Set();
  const prepaidIds = new Set();
  const reserveIds = new Set();
  const loanIds = new Set();
  const snapshotIds = new Set();

  for (const [field, label, items] of collections) {
    if (!Array.isArray(items)) {
      errors.push(`${label}数组无效`);
      continue;
    }
    for (const item of items) {
      if (!isRecord(item)) {
        errors.push(`${label}中存在非对象记录`);
        continue;
      }
      if (typeof item.id !== "string" || !item.id.trim()) {
        errors.push(`${label}存在缺失 ID 的记录`);
        continue;
      }
      if (knownIds.has(item.id)) {
        errors.push(`发现重复 ID ${item.id}（${knownIds.get(item.id)} / ${field}）`);
      } else {
        knownIds.set(item.id, field);
      }
      if (field === "entries") entryIds.add(item.id);
      if (field === "assets") assetIds.add(item.id);
      if (field === "prepaids") prepaidIds.add(item.id);
      if (field === "reserveCards") reserveIds.add(item.id);
      if (field === "loans") loanIds.add(item.id);
      if (field === "reportSnapshots") snapshotIds.add(item.id);
    }
  }

  if (isRecord(state.settings)) {
    validateInteger(
      state.settings.capitalizationThresholdCents,
      "资本化阈值",
      errors,
      { min: 0 },
    );
  } else {
    errors.push("设置不是对象");
  }

  for (const entry of Array.isArray(state.entries) ? state.entries : []) {
    validateDate(entry.date, `分录 ${entry.id} `, errors);
    if (!Array.isArray(entry.lines) || entry.lines.length < 2) {
      errors.push(`分录 ${entry.id} 至少需要两条借贷行`);
      continue;
    }
    let debit = 0;
    let credit = 0;
    for (const line of entry.lines) {
      if (!isRecord(line)) {
        errors.push(`分录 ${entry.id} 存在无效借贷行`);
        continue;
      }
      validateAccountReference(line.accountId, `分录 ${entry.id} `, errors);
      validateInteger(line.debit, `分录 ${entry.id} 借方`, errors, { min: 0 });
      validateInteger(line.credit, `分录 ${entry.id} 贷方`, errors, { min: 0 });
      if (line.debit > 0 && line.credit > 0) {
        errors.push(`分录 ${entry.id} 的同一借贷行不能同时有借方和贷方金额`);
      }
      debit += Number(line.debit || 0);
      credit += Number(line.credit || 0);
    }
    if (debit !== credit) errors.push(`分录 ${entry.id} 借贷不平衡`);
    if (debit === 0) errors.push(`分录 ${entry.id} 金额不能为零`);

    if (entry.metadata !== undefined) {
      if (!isRecord(entry.metadata)) {
        errors.push(`分录 ${entry.id} 的 metadata 不是对象`);
      } else {
        for (const field of [
          "paymentAccountId",
          "liabilityAccountId",
          "fromAccountId",
          "toAccountId",
          "assetAccountId",
          "expenseAccountId",
          "incomeAccountId",
        ]) {
          validateAccountReference(
            entry.metadata[field],
            `分录 ${entry.id} metadata.${field} `,
            errors,
          );
        }
        validateInteger(
          entry.metadata.amountCents,
          `分录 ${entry.id} metadata.amountCents`,
          errors,
          { min: 0 },
        );
        validateReference(entry.metadata.assetId, assetIds, `分录 ${entry.id} assetId `, errors);
        validateReference(
          entry.metadata.prepaidId,
          prepaidIds,
          `分录 ${entry.id} prepaidId `,
          errors,
        );
        validateReference(entry.metadata.loanId, loanIds, `分录 ${entry.id} loanId `, errors);
      }
    }
    validateReference(entry.reversalOf, entryIds, `分录 ${entry.id} reversalOf `, errors);
    validateReference(entry.reversedBy, entryIds, `分录 ${entry.id} reversedBy `, errors);
  }

  for (const asset of Array.isArray(state.assets) ? state.assets : []) {
    validateDate(asset.purchaseDate, `资产 ${asset.id} 购置`, errors);
    validateInteger(asset.costCents, `资产 ${asset.id} 成本`, errors, { min: 0 });
    validateInteger(asset.residualCents, `资产 ${asset.id} 残值`, errors, { min: 0 });
    if (Number.isInteger(asset.lifeMonths) && asset.lifeMonths <= 0) {
      errors.push(`资产 ${asset.id} 使用月数必须大于零`);
    } else if (!Number.isInteger(asset.lifeMonths)) {
      errors.push(`资产 ${asset.id} 使用月数不是整数`);
    }
    validateAccountReference(asset.assetAccountId, `资产 ${asset.id} `, errors);
    validateAccountReference(asset.paymentAccountId, `资产 ${asset.id} 支付账户 `, errors);
    validateReference(asset.purchaseEntryId, entryIds, `资产 ${asset.id} 购置分录 `, errors);
    validateReference(asset.disposalEntryId, entryIds, `资产 ${asset.id} 处置分录 `, errors);
    validateReference(asset.impairmentEntryId, entryIds, `资产 ${asset.id} 减值分录 `, errors);
    if (asset.status !== "active" && !asset.disposedAt) {
      errors.push(`资产 ${asset.id} 已处置但缺少处置日期`);
    }
    if (asset.disposedAt) validateDate(asset.disposedAt, `资产 ${asset.id} 处置`, errors);
    if (asset.impairmentDate) validateDate(asset.impairmentDate, `资产 ${asset.id} 减值`, errors);
  }

  for (const prepaid of Array.isArray(state.prepaids) ? state.prepaids : []) {
    validateDate(prepaid.startDate, `预付费用 ${prepaid.id} 开始`, errors);
    validateDate(prepaid.endDate, `预付费用 ${prepaid.id} 结束`, errors);
    validateInteger(prepaid.costCents, `预付费用 ${prepaid.id} 成本`, errors, { min: 0 });
    if (!Number.isInteger(prepaid.months) || prepaid.months <= 0) {
      errors.push(`预付费用 ${prepaid.id} 摊销月数必须为正整数`);
    }
    validateAccountReference(prepaid.assetAccountId, `预付费用 ${prepaid.id} 资产科目 `, errors);
    validateAccountReference(prepaid.expenseAccountId, `预付费用 ${prepaid.id} 费用科目 `, errors);
    validateAccountReference(prepaid.paymentAccountId, `预付费用 ${prepaid.id} 支付账户 `, errors);
    validateReference(prepaid.purchaseEntryId, entryIds, `预付费用 ${prepaid.id} 购置分录 `, errors);
  }

  for (const reserve of Array.isArray(state.reserveCards) ? state.reserveCards : []) {
    validateInteger(reserve.targetCents, `储备 ${reserve.id} 目标金额`, errors, { min: 1 });
    validateDate(reserve.targetDate, `储备 ${reserve.id} 目标`, errors);
    validateAccountReference(
      reserve.linkedCashAccountId,
      `储备 ${reserve.id} 专户 `,
      errors,
      (account) => account.cashAccount,
    );
    if (!["memo", "transfer"].includes(reserve.fundingMode)) {
      errors.push(`储备 ${reserve.id} 资金模式无效`);
    }
  }

  for (const movement of Array.isArray(state.reserveMovements) ? state.reserveMovements : []) {
    validateDate(movement.date, `储备变动 ${movement.id} `, errors);
    validateReference(movement.reserveId, reserveIds, `储备变动 ${movement.id} reserveId `, errors);
    validateReference(movement.entryId, entryIds, `储备变动 ${movement.id} entryId `, errors);
    validateReference(
      movement.linkedEntryId,
      entryIds,
      `储备变动 ${movement.id} linkedEntryId `,
      errors,
    );
    if (!["contribution", "use", "release", "withdraw", "adjustment"].includes(movement.type)) {
      errors.push(`储备变动 ${movement.id} 类型无效`);
    }
    const min = movement.type === "adjustment" ? null : 1;
    validateInteger(movement.amountCents, `储备变动 ${movement.id} 金额`, errors, { min });
    if (movement.type === "adjustment" && movement.amountCents === 0) {
      errors.push(`储备变动 ${movement.id} 调整金额不能为零`);
    }
  }

  const scheduleByLoan = new Map();
  for (const loan of Array.isArray(state.loans) ? state.loans : []) {
    validateInteger(loan.principalCents, `借款 ${loan.id} 本金`, errors, { min: 1 });
    validateInteger(loan.remainingPrincipalCents, `借款 ${loan.id} 剩余本金`, errors, { min: 0 });
    if (
      Number.isInteger(loan.principalCents) &&
      Number.isInteger(loan.remainingPrincipalCents) &&
      loan.remainingPrincipalCents > loan.principalCents
    ) {
      errors.push(`借款 ${loan.id} 剩余本金不能大于原始本金`);
    }
    validateDate(loan.startDate, `借款 ${loan.id} 开始`, errors);
    validateDate(loan.firstPaymentDate, `借款 ${loan.id} 首次还款`, errors);
    if (!Number.isFinite(loan.annualRate) || loan.annualRate < 0) {
      errors.push(`借款 ${loan.id} 年利率无效`);
    }
    if (!Number.isInteger(loan.termMonths) || loan.termMonths <= 0) {
      errors.push(`借款 ${loan.id} 期限必须为正整数`);
    }
    validateAccountReference(loan.paymentAccountId, `借款 ${loan.id} 支付账户 `, errors);
    validateAccountReference(
      loan.liabilityAccountId,
      `借款 ${loan.id} 负债科目 `,
      errors,
      (account) => account.type === "liability",
    );
    const schedule = loan.generatedSchedule || [];
    if (!Array.isArray(schedule)) {
      errors.push(`借款 ${loan.id} 还款计划不是数组`);
      continue;
    }
    const sequences = new Set();
    for (const item of schedule) {
      if (!isRecord(item)) {
        errors.push(`借款 ${loan.id} 还款计划存在非对象记录`);
        continue;
      }
      if (!Number.isInteger(item.sequence) || item.sequence <= 0) {
        errors.push(`借款 ${loan.id} 还款期次无效`);
      } else if (sequences.has(item.sequence)) {
        errors.push(`借款 ${loan.id} 还款期次重复：${item.sequence}`);
      } else {
        sequences.add(item.sequence);
      }
      validateDate(item.dueDate, `借款 ${loan.id} 第 ${item.sequence} 期`, errors);
      validateInteger(item.paymentCents, `借款 ${loan.id} 第 ${item.sequence} 期还款额`, errors, {
        min: 0,
      });
      validateInteger(
        item.principalCents,
        `借款 ${loan.id} 第 ${item.sequence} 期本金`,
        errors,
        { min: 0 },
      );
      validateInteger(
        item.interestCents,
        `借款 ${loan.id} 第 ${item.sequence} 期利息`,
        errors,
        { min: 0 },
      );
      validateInteger(
        item.remainingPrincipalCents,
        `借款 ${loan.id} 第 ${item.sequence} 期剩余本金`,
        errors,
        { min: 0 },
      );
      if (item.paymentCents !== item.principalCents + item.interestCents) {
        errors.push(`借款 ${loan.id} 第 ${item.sequence} 期还款额拆分不一致`);
      }
      if (!["planned", "partial", "paid", "skipped"].includes(item.status)) {
        errors.push(`借款 ${loan.id} 第 ${item.sequence} 期状态无效`);
      }
      validateReference(
        item.entryId,
        entryIds,
        `借款 ${loan.id} 第 ${item.sequence} 期 entryId `,
        errors,
      );
    }
    scheduleByLoan.set(loan.id, schedule);
    const principal = schedule
      .filter(isRecord)
      .reduce((sum, item) => sum + Number(item.principalCents || 0), 0);
    if (schedule.length && principal !== loan.principalCents) {
      errors.push(`借款 ${loan.id} 计划本金合计不等于原始本金`);
    }
  }

  const paymentScheduleKeys = new Set();
  for (const payment of Array.isArray(state.loanPayments) ? state.loanPayments : []) {
    validateDate(payment.date, `借款还款 ${payment.id} `, errors);
    validateReference(payment.loanId, loanIds, `借款还款 ${payment.id} loanId `, errors);
    validateReference(payment.entryId, entryIds, `借款还款 ${payment.id} entryId `, errors);
    validateInteger(payment.paymentCents, `借款还款 ${payment.id} 还款额`, errors, { min: 1 });
    validateInteger(payment.principalCents, `借款还款 ${payment.id} 本金`, errors, { min: 0 });
    validateInteger(payment.interestCents, `借款还款 ${payment.id} 利息`, errors, { min: 0 });
    validateInteger(payment.feeCents, `借款还款 ${payment.id} 手续费`, errors, { min: 0 });
    if (
      payment.paymentCents !==
      payment.principalCents + payment.interestCents + payment.feeCents
    ) {
      errors.push(`借款还款 ${payment.id} 还款额拆分不一致`);
    }
    if (payment.scheduleSequence !== null && payment.scheduleSequence !== undefined) {
      const key = `${payment.loanId}:${payment.scheduleSequence}`;
      if (paymentScheduleKeys.has(key)) {
        errors.push(`借款 ${payment.loanId} 第 ${payment.scheduleSequence} 期存在重复还款`);
      } else {
        paymentScheduleKeys.add(key);
      }
      const scheduleItem = (scheduleByLoan.get(payment.loanId) || []).find(
        (item) => item.sequence === payment.scheduleSequence,
      );
      if (!scheduleItem) {
        errors.push(`借款还款 ${payment.id} 引用了不存在的还款期次`);
      } else if (scheduleItem.entryId !== payment.entryId) {
        errors.push(`借款还款 ${payment.id} 与还款计划分录不一致`);
      }
    }
  }

  for (const lock of Array.isArray(state.periodLocks) ? state.periodLocks : []) {
    validateDate(lock.startDate, `期间锁定 ${lock.id} 开始`, errors);
    validateDate(lock.endDate, `期间锁定 ${lock.id} 结束`, errors);
    validateReference(lock.snapshotId, snapshotIds, `期间锁定 ${lock.id} snapshotId `, errors);
  }

  return { valid: errors.length === 0, errors };
}

export function loadState() {
  const rawV2 = window.localStorage.getItem(STORAGE_KEY_V2);
  const rawV1 = window.localStorage.getItem(STORAGE_KEY);
  const raw = rawV2 || rawV1;
  if (!raw) return createInitialState();
  let parsed;
  try {
    parsed = JSON.parse(raw);
    validateImportPayload(parsed);
  } catch (error) {
    const loadError = new Error(`本地账本无法安全加载：${error.message}`);
    loadError.rawState = raw;
    throw loadError;
  }
  const migrated = migrateState(parsed);
  const validation = validateState(migrated);
  if (!validation.valid) {
    const loadError = new Error(
      `本地账本校验失败：${validation.errors.slice(0, 8).join("；")}`,
    );
    loadError.rawState = raw;
    throw loadError;
  }
  if (!rawV2) {
    window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(migrated));
  }
  return migrated;
}

export function saveState(state) {
  const migrated = migrateState(state);
  migrated.updatedAt = new Date().toISOString();
  try {
    window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(migrated));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
    Object.assign(state, migrated);
  } catch (error) {
    if (error?.name === "QuotaExceededError") {
      throw new Error("本地存储空间不足，请先导出 JSON 备份并清理旧快照。");
    }
    throw error;
  }
}

function downloadJsonText(text, filename) {
  const blob = new Blob([text], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function exportState(state) {
  downloadJsonText(
    JSON.stringify(state, null, 2),
    `family-ledger-backup-${new Date().toISOString().slice(0, 10)}.json`,
  );
}

export function exportRawBackup(raw, label = "recovery") {
  downloadJsonText(
    String(raw ?? ""),
    `family-ledger-${label}-${new Date().toISOString().replaceAll(":", "-")}.json`,
  );
}

export async function importState(file) {
  const text = await file.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("JSON 文件格式无效");
  }
  validateImportPayload(parsed);
  const migrated = migrateState(parsed);
  const validation = validateState(migrated);
  if (!validation.valid) {
    throw new Error(`备份校验失败：${validation.errors.slice(0, 8).join("；")}`);
  }
  return migrated;
}

export function clearStoredState() {
  window.localStorage.removeItem(STORAGE_KEY);
  window.localStorage.removeItem(STORAGE_KEY_V2);
}

export function audit(state, action, detail = "") {
  state.auditLog.unshift({
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    action,
    detail,
  });
  state.auditLog = state.auditLog.slice(0, 500);
}
