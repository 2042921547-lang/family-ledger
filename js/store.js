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
  return {
    status: "active",
    disposedAt: null,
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
  return {
    status: "active",
    completedAt: null,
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

export function validateState(state) {
  const errors = [];
  if (!state || typeof state !== "object") return { valid: false, errors: ["状态不是对象"] };
  if (state.version !== CURRENT_VERSION) errors.push(`状态版本不是 ${CURRENT_VERSION}`);

  for (const entry of state.entries || []) {
    const debit = entry.lines.reduce((sum, line) => sum + Number(line.debit || 0), 0);
    const credit = entry.lines.reduce((sum, line) => sum + Number(line.credit || 0), 0);
    if (debit !== credit) errors.push(`分录 ${entry.id} 借贷不平衡`);
    for (const line of entry.lines) {
      if (!Number.isInteger(line.debit) || !Number.isInteger(line.credit)) {
        errors.push(`分录 ${entry.id} 存在非整数金额`);
      }
    }
  }

  for (const asset of state.assets || []) {
    if (!Number.isInteger(asset.costCents)) errors.push(`资产 ${asset.id} 金额不是整数分`);
    if (asset.status !== "active" && !asset.disposedAt) {
      errors.push(`资产 ${asset.id} 已处置但缺少处置日期`);
    }
  }

  for (const reserve of state.reserveCards || []) {
    if (!Number.isInteger(reserve.targetCents)) errors.push(`储备 ${reserve.id} 目标金额不是整数分`);
  }

  for (const loan of state.loans || []) {
    const schedule = loan.generatedSchedule || [];
    const principal = schedule.reduce((sum, item) => sum + Number(item.principalCents || 0), 0);
    if (schedule.length && principal !== loan.principalCents) {
      errors.push(`借款 ${loan.id} 计划本金合计不等于原始本金`);
    }
  }

  return { valid: errors.length === 0, errors };
}

export function loadState() {
  try {
    const rawV2 = window.localStorage.getItem(STORAGE_KEY_V2);
    const rawV1 = window.localStorage.getItem(STORAGE_KEY);
    const raw = rawV2 || rawV1;
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw);
    const migrated = migrateState(parsed);
    if (!rawV2) {
      window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(migrated));
    }
    return migrated;
  } catch (error) {
    console.error("Failed to load ledger state", error);
    return createInitialState();
  }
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

export function exportState(state) {
  const blob = new Blob([JSON.stringify(state, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `family-ledger-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export async function importState(file) {
  const text = await file.text();
  return migrateState(JSON.parse(text));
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
