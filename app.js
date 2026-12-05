import {
  ACCOUNTS,
  ASSET_CLASSES,
  CASH_ACCOUNT_IDS,
  EXPENSE_ACCOUNTS,
  INCOME_ACCOUNTS,
  LIABILITY_ACCOUNTS,
  PAYMENT_ACCOUNTS,
  PREPAID_TYPES,
  TRANSFER_TARGET_ACCOUNTS,
  accountById,
  accountName,
} from "./js/accounts.js";
import { aiConfigured, parseBatchWithAI, parseWithAI } from "./js/ai.js";
import {
  assetAccumulatedDepreciation,
  assetAccumulatedImpairment,
  currentAssetMonthlyDepreciation,
  currentPrepaidMonthlyAmortization,
  getAssetNetBookValue,
  postAssetPurchase,
  postAssetImpairment,
  postAssetRevaluation,
  postAssetSale,
  postAssetScrap,
  postDebtPayment,
  postEquityContribution,
  postEquityWithdrawal,
  postExpense,
  postIncome,
  postLoanPayment,
  postOpeningBalance,
  postPeriodAdjustments,
  postPrepaidPurchase,
  postTransfer,
  prepaidRemaining,
  reverseEntry,
} from "./js/ledger.js";
import {
  addMonths,
  centsToYuan,
  formatCompactMoney,
  formatDate,
  formatMoney,
  monthKey,
  todayString,
  yuanToCents,
} from "./js/money.js";
import {
  createLoanCard,
  getLoanProjection,
  getLoanSummary,
} from "./js/loans.js";
import { commitDraftBatch, postDraft } from "./js/drafts.js";
import {
  getPeriodLock,
  listLockedPeriods,
  reopenPeriod,
} from "./js/periods.js";
import { parseNaturalLanguage, parseNaturalLanguageBatch } from "./js/parser.js";
import {
  getPWAState,
  getStorageEstimate,
  initPWA,
  promptPWAInstall,
} from "./js/pwa.js";
import {
  getBalanceSheet,
  getCashFlowStatement,
  getEquityComposition,
  getEquityStatement,
  getExpenseDistribution,
  getMonthlyCloseStatus,
  getMonthlyTrend,
  getNetWorthBridge,
  getPeriodRange,
  getProfitStatement,
} from "./js/reports.js";
import {
  adjustReserve,
  contributeToReserve,
  createReserveCard,
  getReserveBalance,
  getReserveMovements,
  getReserveSummary,
  getReserveTotal,
  releaseReserve,
  setReserveStatus,
  useReserveForAssetPurchase,
  useReserveForExpense,
  withdrawReserve,
} from "./js/reserves.js";
import {
  compareCurrentWithSnapshot,
  closeMonthWithSnapshot,
  createReportSnapshot,
  getLatestSnapshotForPeriod,
  getSnapshotById,
} from "./js/snapshots.js";
import {
  audit,
  clearStoredState,
  createInitialState,
  exportState,
  exportRawBackup,
  importState,
  loadState,
  saveState,
} from "./js/store.js";

let state;
let loadFailure = "";
let loadFailureRaw = "";
try {
  state = loadState();
} catch (error) {
  console.error("Failed to load ledger state", error);
  state = createInitialState();
  loadFailure = error.message;
  loadFailureRaw = error.rawState || "";
}
let activePage = "dashboard";
let dashboardAnchor = todayString();
let ledgerMonth = monthKey(todayString());
let ledgerSearch = "";
let reportPeriod = "month";
let reportAnchor = todayString();

const pageInfo = {
  dashboard: { eyebrow: "家庭管理会计", title: "概览" },
  ledger: { eyebrow: "总账与日记账", title: "日记账" },
  assets: { eyebrow: "固定资产与预付", title: "资产与科目" },
  planning: { eyebrow: "专项资金与债务计划", title: "储备与借款" },
  reports: { eyebrow: "利润 · 现金 · 净资产", title: "报表" },
  settings: { eyebrow: "规则、模型与备份", title: "设置" },
};

const entryKindLabels = {
  expense: "生活支出",
  income: "收入",
  transfer: "内部转账",
  asset_purchase: "资产购置",
  prepaid_purchase: "预付费用",
  debt_payment: "债务偿还",
  loan_payment: "借款还款",
  investment_transfer: "投资转账",
  asset_sale: "资产出售",
  asset_scrap: "资产报废",
  asset_impairment: "资产减值",
  asset_revaluation: "资产重估",
  equity_contribution: "资本投入",
  equity_withdrawal: "资本提款",
  depreciation: "折旧",
  amortization: "摊销",
  reversal: "冲销",
  opening: "期初余额",
};

const cashFlowLabels = {
  operating: "经营",
  investing: "投资",
  financing: "融资",
  noncash: "非现金",
  internal: "内部",
};

const categoryLabels = {
  food: "食品餐饮",
  housing: "居住",
  transport: "交通",
  communications: "通讯网络",
  daily: "日用品",
  clothing: "服饰美容",
  health: "医疗健康",
  education: "教育成长",
  family: "家庭育儿与赡养",
  insurance: "保险保障",
  leisure: "休闲娱乐",
  travel: "旅行",
  social: "社交人情",
  digital: "数字服务",
  tax: "税费行政",
  work: "工作经营",
  other: "其他",
  depreciation: "折旧",
  amortization: "摊销",
  financing: "融资费用",
  labor: "劳动收入",
  business: "经营收入",
  property: "财产性收入",
};

const root = document.querySelector("#page-root");
const modal = document.querySelector("#modal");
const modalContent = document.querySelector("#modal-content");
const toastElement = document.querySelector("#toast");
let toastTimer = null;

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function showToast(message, type = "success") {
  window.clearTimeout(toastTimer);
  toastElement.textContent = message;
  toastElement.className = `toast show${type === "error" ? " error" : ""}`;
  toastTimer = window.setTimeout(() => {
    toastElement.className = "toast";
  }, 3200);
}

function setPage(page) {
  activePage = page;
  const info = pageInfo[page];
  document.querySelector("#page-eyebrow").textContent = info.eyebrow;
  document.querySelector("#page-title").textContent = info.title;
  document.querySelectorAll("[data-page]").forEach((button) => {
    button.classList.toggle("active", button.dataset.page === page);
  });
  render();
}

function render() {
  if (activePage === "dashboard") renderDashboard();
  if (activePage === "ledger") renderLedger();
  if (activePage === "assets") renderAssets();
  if (activePage === "planning") renderPlanning();
  if (activePage === "reports") renderReports();
  if (activePage === "settings") renderSettings();
}

function persist(message) {
  if (loadFailure) {
    throw new Error("本地账本加载失败，已暂停自动写入。请先导入有效备份或清空损坏账本。");
  }
  saveState(state);
  if (message) showToast(message);
}

function renderDashboard() {
  const range = getPeriodRange("month", dashboardAnchor);
  const profit = getProfitStatement(state, range.start, range.end);
  const cashflow = getCashFlowStatement(state, range.start, range.end);
  const balance = getBalanceSheet(state, range.end);
  const trend = getMonthlyTrend(state, dashboardAnchor, 6);
  const distribution = getExpenseDistribution(state, range.start, range.end).slice(0, 5);
  const recentEntries = [...state.entries]
    .sort((a, b) => `${b.date}${b.createdAt}`.localeCompare(`${a.date}${a.createdAt}`))
    .slice(0, 6);
  const dashboardMonth = monthKey(dashboardAnchor);
  const closeStatus = getMonthlyCloseStatus(state, dashboardMonth);
  const dashboardLock = getPeriodLock(state, dashboardMonth);
  const creditCardBalance = balance.balances.get("credit_card") || 0;
  const maxChart = Math.max(
    1,
    ...trend.flatMap((row) => [row.incomeCents, row.expenseCents]),
  );
  const maxDistribution = Math.max(1, ...distribution.map((row) => row.amountCents));

  root.innerHTML = `
    <section class="metric-grid">
      ${metricCard("本月收入", profit.incomeTotal, "positive", `${range.label}已确认`)}
      ${metricCard("经常性生活成本", profit.regularExpense, "negative", "含折旧摊销与利息")}
      ${metricCard("一次性支出", profit.oneOffTotal, "negative", "单独观察，不混入日常")}
      ${metricCard("本月净结余", profit.netSurplus, profit.netSurplus >= 0 ? "positive" : "negative", "收入减全部费用")}
      ${metricCard("可用现金", balance.cashCents, "", `现金净变动 ${formatMoney(cashflow.netChange)}`)}
    </section>

    <section class="dashboard-layout">
      <div class="stack">
        <section class="panel command-panel">
          <div class="panel-head">
            <div>
              <h2>记一笔</h2>
              <p>${escapeHtml(range.label)}</p>
            </div>
            <span class="status-badge">${aiConfigured(state.settings) ? "本地模型可用" : "规则解析"}</span>
          </div>
          <div class="panel-body">
            <form id="natural-form">
              <div class="command-row">
                <textarea id="natural-input" class="command-input" placeholder="今天午饭 35，微信支付"></textarea>
                <div class="command-actions">
                  <button class="button button-primary" id="natural-submit" type="submit">生成草稿</button>
                  <button class="button button-ghost" id="structured-entry" type="button">结构化录入</button>
                </div>
              </div>
            </form>
            <div class="assist-line">
              <span>草稿不会直接入账</span>
              <button class="table-link" id="dashboard-close" type="button">${dashboardLock ? "本月已结账" : closeStatus.closed ? "月结并锁定" : "计提并月结"}</button>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>近六个月</h2>
              <p>收入与经常性支出</p>
            </div>
          </div>
          <div class="panel-body">
            <div class="chart-wrap">
              <div class="bar-chart">
                ${trend
                  .map(
                    (row) => `
                      <div class="bar-month">
                        <div class="bar-pair">
                          <span class="bar" title="收入 ${formatMoney(row.incomeCents)}" style="height:${Math.max(2, Math.round((row.incomeCents / maxChart) * 136))}px"></span>
                          <span class="bar expense" title="支出 ${formatMoney(row.expenseCents)}" style="height:${Math.max(2, Math.round((row.expenseCents / maxChart) * 136))}px"></span>
                        </div>
                        <span class="bar-label">${row.label}</span>
                      </div>
                    `,
                  )
                  .join("")}
              </div>
              <div class="chart-legend">
                <span class="legend-item"><span class="legend-dot"></span>收入</span>
                <span class="legend-item"><span class="legend-dot expense"></span>经常性支出</span>
              </div>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>支出分布</h2>
              <p>${escapeHtml(range.label)}</p>
            </div>
            <button class="table-link" type="button" data-go-reports>查看报表</button>
          </div>
          <div class="panel-body">
            ${
              distribution.length
                ? `<div class="distribution-list">${distribution
                    .map(
                      (row) => `
                        <div class="distribution-item">
                          <span class="distribution-name">${escapeHtml(row.account.name)}</span>
                          <span class="distribution-track"><span class="distribution-fill" style="width:${Math.max(3, Math.round((row.amountCents / maxDistribution) * 100))}%"></span></span>
                          <span class="distribution-amount">${formatMoney(row.amountCents)}</span>
                        </div>
                      `,
                    )
                    .join("")}</div>`
                : `<div class="empty-state"><div><strong>本月还没有费用</strong><span>通过自然语言或结构化录入开始。</span></div></div>`
            }
          </div>
        </section>

        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>最近日记账</h2>
              <p>${state.entries.length} 笔记录</p>
            </div>
            <button class="table-link" type="button" data-go-ledger>全部记录</button>
          </div>
          <div class="table-wrap">
            ${
              recentEntries.length
                ? `<table class="data-table">
                    <thead><tr><th>日期</th><th>事项</th><th>类型</th><th class="align-right">金额</th></tr></thead>
                    <tbody>${recentEntries
                      .map(
                        (entry) => `
                          <tr>
                            <td class="muted">${formatDate(entry.date)}</td>
                            <td><button class="table-link" type="button" data-view-entry="${entry.id}">${escapeHtml(entry.description)}</button></td>
                            <td><span class="tag">${escapeHtml(entryKindLabels[entry.kind] || entry.kind)}</span></td>
                            <td class="align-right ${entryAmountClass(entry)}">${formatMoney(entry.metadata?.amountCents || 0)}</td>
                          </tr>
                        `,
                      )
                      .join("")}</tbody>
                  </table>`
                : `<div class="empty-state"><div><strong>账本还是空的</strong><span>先设置期初余额，或者直接记录第一笔。</span></div></div>`
            }
          </div>
        </section>
      </div>

      <aside class="stack">
        <section class="panel">
          <div class="panel-head">
            <div><h2>月末状态</h2><p>${escapeHtml(range.label)}</p></div>
          </div>
          <div class="panel-body status-list">
            <div class="status-row">
              <span class="status-key">折旧摊销</span>
              <span class="status-value">${closeStatus.depreciationCount + closeStatus.amortizationCount} 笔<small>${closeStatus.closed ? "已入账" : "尚未计提"}</small></span>
            </div>
            <div class="status-row">
              <span class="status-key">信用卡待还</span>
              <span class="status-value">${formatMoney(creditCardBalance)}<small>负债余额</small></span>
            </div>
            <div class="status-row">
              <span class="status-key">预付资产</span>
              <span class="status-value">${formatMoney(balance.prepaidCents)}<small>未来待摊销</small></span>
            </div>
            <div class="status-row">
              <span class="status-key">固定资产净值</span>
              <span class="status-value">${formatMoney(balance.fixedNetCents)}<small>原值 ${formatMoney(balance.fixedCostCents)}</small></span>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-head">
            <div><h2>净资产</h2><p>${formatDate(range.end)}</p></div>
          </div>
          <div class="panel-body">
            <span class="metric-label">资产减负债</span>
            <span class="metric-value ${balance.netWorthCents >= 0 ? "positive" : "negative"}">${formatMoney(balance.netWorthCents)}</span>
            <div class="status-list" style="margin-top:12px">
              <div class="status-row"><span class="status-key">总资产</span><span class="status-value">${formatMoney(balance.assetCents)}</span></div>
              <div class="status-row"><span class="status-key">总负债</span><span class="status-value">${formatMoney(balance.liabilityCents)}</span></div>
              <div class="status-row"><span class="status-key">现金净变动</span><span class="status-value ${cashflow.netChange >= 0 ? "amount-positive" : "amount-negative"}">${formatMoney(cashflow.netChange)}</span></div>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-head">
            <div><h2>快捷入口</h2><p>常用管理动作</p></div>
          </div>
          <div class="panel-body stack" style="gap:8px">
            <button class="button button-ghost" type="button" data-add-asset>新增资产</button>
            <button class="button button-ghost" type="button" data-add-prepaid>新增预付</button>
            <button class="button button-ghost" type="button" data-close-month="${monthKey(dashboardAnchor)}">${dashboardLock ? "本月已结账" : "月结并锁定"}</button>
          </div>
        </section>
      </aside>
    </section>
  `;

  bindDashboardEvents();
}

function metricCard(label, amountCents, tone, note) {
  return `
    <div class="metric-card">
      <span class="metric-label">${escapeHtml(label)}</span>
      <span class="metric-value ${tone}">${formatMoney(amountCents)}</span>
      <span class="metric-note">${escapeHtml(note)}</span>
    </div>
  `;
}

function renderLedger() {
  const normalizedSearch = ledgerSearch.trim().toLowerCase();
  const entries = state.entries
    .filter((entry) => entry.date.startsWith(ledgerMonth))
    .filter((entry) => {
      if (!normalizedSearch) return true;
      const accountText = entry.lines.map((line) => accountName(line.accountId)).join(" ");
      return `${entry.description} ${entryKindLabels[entry.kind] || ""} ${accountText} ${entry.tags?.join(" ") || ""}`
        .toLowerCase()
        .includes(normalizedSearch);
    })
    .sort((a, b) => `${b.date}${b.createdAt}`.localeCompare(`${a.date}${a.createdAt}`));

  root.innerHTML = `
    <div class="section-toolbar">
      <div class="toolbar-group">
        <label class="muted small" for="ledger-month">月份</label>
        <input class="input" id="ledger-month" type="month" value="${escapeHtml(ledgerMonth)}" />
        <input class="input input-search" id="ledger-search" type="search" value="${escapeHtml(ledgerSearch)}" placeholder="搜索事项、科目或标签" />
      </div>
      <div class="toolbar-group">
        <button class="button button-ghost" id="ledger-export" type="button">导出 CSV</button>
        <button class="button button-primary" id="ledger-quick" type="button">记一笔</button>
      </div>
    </div>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>${escapeHtml(ledgerMonth)}</h2>
          <p>${entries.length} 笔日记账</p>
        </div>
        <span class="tag tag-blue">已入账</span>
      </div>
      <div class="table-wrap">
        ${
          entries.length
            ? `<table class="data-table">
                <thead>
                  <tr>
                    <th>日期</th>
                    <th>事项</th>
                    <th>类型</th>
                    <th>借贷科目</th>
                    <th>现金流</th>
                    <th>标签</th>
                    <th class="align-right">金额</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  ${entries
                    .map((entry) => {
                      const debits = entry.lines
                        .filter((line) => line.debit)
                        .map((line) => accountName(line.accountId));
                      const credits = entry.lines
                        .filter((line) => line.credit)
                        .map((line) => accountName(line.accountId));
                      return `
                        <tr>
                          <td class="muted">${formatDate(entry.date)}</td>
                          <td>
                            <button class="table-link" type="button" data-view-entry="${entry.id}">${escapeHtml(entry.description)}</button>
                            ${entry.reversedBy ? `<span class="tag tag-red" style="margin-left:6px">已冲销</span>` : ""}
                          </td>
                          <td><span class="tag">${escapeHtml(entryKindLabels[entry.kind] || entry.kind)}</span></td>
                          <td class="muted small">${escapeHtml(debits.join(" / "))} → ${escapeHtml(credits.join(" / "))}</td>
                          <td><span class="tag ${entry.cashFlowCategory === "noncash" ? "tag-amber" : "tag-blue"}">${escapeHtml(cashFlowLabels[entry.cashFlowCategory] || entry.cashFlowCategory)}</span></td>
                          <td>${(entry.tags || []).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join(" ")}</td>
                          <td class="align-right ${entryAmountClass(entry)}">${formatMoney(entry.metadata?.amountCents || 0)}</td>
                          <td class="align-right"><button class="table-link" type="button" data-view-entry="${entry.id}">查看</button></td>
                        </tr>
                      `;
                    })
                    .join("")}
                </tbody>
              </table>`
            : `<div class="empty-state"><div><strong>这个月还没有记录</strong><span>换一个月份，或者录入第一笔交易。</span></div></div>`
        }
      </div>
    </section>
  `;

  document.querySelector("#ledger-month").addEventListener("change", (event) => {
    ledgerMonth = event.target.value;
    renderLedger();
  });
  document.querySelector("#ledger-search").addEventListener("input", (event) => {
    ledgerSearch = event.target.value;
    renderLedger();
  });
  document.querySelector("#ledger-export").addEventListener("click", () => {
    const range = getPeriodRange("month", `${ledgerMonth}-01`);
    exportEntriesCsv(range.start, range.end);
  });
  document.querySelector("#ledger-quick").addEventListener("click", openQuickEntry);
  bindEntryLinks();
}

function renderAssets() {
  const today = todayString();
  const assets = state.assets.filter((asset) => asset.status === "active");
  const disposedAssets = state.assets
    .filter((asset) => asset.status !== "active")
    .sort((a, b) => String(b.disposedAt).localeCompare(String(a.disposedAt)));
  const prepaids = state.prepaids.filter((prepaid) => prepaid.status === "active");
  const balance = getBalanceSheet(state, today);

  root.innerHTML = `
    <div class="section-toolbar">
      <div class="toolbar-group">
        <span class="tag tag-green">固定资产 ${assets.length}</span>
        <span class="tag tag-blue">预付费用 ${prepaids.length}</span>
        <span class="tag">已处置 ${disposedAssets.length}</span>
      </div>
      <div class="toolbar-group">
        <button class="button button-ghost" type="button" data-add-prepaid>新增预付</button>
        <button class="button button-primary" type="button" data-add-asset>新增资产</button>
      </div>
    </div>

    <section class="panel">
      <div class="panel-head">
        <div><h2>固定资产</h2><p>原值、折旧和账面净值</p></div>
        <span class="tag">净值 ${formatMoney(balance.fixedNetCents)}</span>
      </div>
      <div class="panel-body">
        ${
          assets.length
            ? `<div class="asset-grid">${assets.map(renderAssetCard).join("")}</div>`
            : `<div class="empty-state"><div><strong>还没有固定资产卡片</strong><span>大额耐用品可以在这里建立折旧计划。</span></div></div>`
        }
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div><h2>预付费用</h2><p>未来服务成本按月摊销</p></div>
        <span class="tag">余额 ${formatMoney(balance.prepaidCents)}</span>
      </div>
      <div class="panel-body">
        ${
          prepaids.length
            ? `<div class="asset-grid">${prepaids.map(renderPrepaidCard).join("")}</div>`
            : `<div class="empty-state"><div><strong>还没有预付卡片</strong><span>年缴保险、房租和课程可以建立摊销计划。</span></div></div>`
        }
      </div>
    </section>

    <section class="panel">
      <details>
        <summary class="panel-head" style="cursor:pointer;padding-bottom:17px">
          <div><h2>已处置资产</h2><p>出售、报废和减值后的历史记录</p></div>
          <span class="tag tag-blue">展开</span>
        </summary>
        <div class="table-wrap">
          ${
            disposedAssets.length
              ? `<table class="data-table">
                  <thead><tr><th>资产</th><th>类别</th><th>原值</th><th>处置日期</th><th>处置收入</th><th>状态</th><th>原因</th></tr></thead>
                  <tbody>${disposedAssets
                    .map(
                      (asset) => `
                        <tr>
                          <td>${escapeHtml(asset.name)}</td>
                          <td>${escapeHtml(ASSET_CLASSES[asset.assetClass]?.label || asset.assetClass)}</td>
                          <td>${formatMoney(asset.costCents)}</td>
                          <td>${formatDate(asset.disposedAt)}</td>
                          <td>${formatMoney(asset.disposalProceedsCents)}</td>
                          <td><span class="tag ${asset.status === "sold" ? "tag-green" : "tag-amber"}">${asset.status === "sold" ? "已出售" : "已报废"}</span></td>
                          <td class="muted">${escapeHtml(asset.disposalReason || asset.impairmentReason || "未填写")}</td>
                        </tr>
                      `,
                    )
                    .join("")}</tbody>
                </table>`
              : `<div class="empty-state"><div><strong>还没有处置记录</strong><span>资产出售或报废后会保留在这里。</span></div></div>`
          }
        </div>
      </details>
    </section>

    <section class="panel">
      <details>
        <summary class="panel-head" style="cursor:pointer;padding-bottom:17px">
          <div><h2>科目余额</h2><p>${ACCOUNTS.length} 个科目</p></div>
          <span class="tag tag-blue">展开</span>
        </summary>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>代码</th><th>科目</th><th>类型</th><th>分类</th><th class="align-right">余额</th></tr></thead>
            <tbody>
              ${ACCOUNTS.filter((account) => ["asset", "liability", "equity"].includes(account.type))
                .map((account) => {
                  const value = balance.balances.get(account.id) || 0;
                  return `
                    <tr>
                      <td class="muted">${account.code}</td>
                      <td>${escapeHtml(account.name)}</td>
                      <td><span class="tag">${account.type === "asset" ? "资产" : account.type === "liability" ? "负债" : "净资产"}</span></td>
                      <td class="muted">${escapeHtml(account.category)}</td>
                      <td class="align-right ${account.isContra ? "amount-negative" : ""}">${formatMoney(value)}</td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  `;

  document.querySelectorAll("[data-add-asset]").forEach((button) => {
    button.addEventListener("click", () => openAssetEntry());
  });
  document.querySelectorAll("[data-add-prepaid]").forEach((button) => {
    button.addEventListener("click", () => openPrepaidEntry());
  });
  document.querySelectorAll("[data-asset-action]").forEach((button) => {
    button.addEventListener("click", () => {
      openAssetAction(button.dataset.assetId, button.dataset.assetAction);
    });
  });
}

function renderAssetCard(asset) {
  const accumulated = assetAccumulatedDepreciation(state, asset.id);
  const impairment = assetAccumulatedImpairment(state, asset.id);
  const depreciable = Math.max(1, asset.costCents - asset.residualCents);
  const progress = Math.min(100, Math.round((accumulated / depreciable) * 100));
  const netBookValue = getAssetNetBookValue(state, asset);
  return `
    <article class="asset-card">
      <div class="asset-card-head">
        <div>
          <h3>${escapeHtml(asset.name)}</h3>
          <p>${escapeHtml(ASSET_CLASSES[asset.assetClass]?.label || asset.assetClass)} · ${formatDate(asset.purchaseDate)} 起</p>
        </div>
        <span class="tag tag-green">${progress}%</span>
      </div>
      <div class="asset-numbers">
        <div><span>原值</span><strong>${formatMoney(asset.costCents)}</strong></div>
        <div><span>月折旧</span><strong>${formatMoney(currentAssetMonthlyDepreciation(asset))}</strong></div>
        <div><span>账面净值</span><strong>${formatMoney(netBookValue)}</strong></div>
      </div>
      <div class="progress-bar"><span style="width:${progress}%"></span></div>
      <div class="planning-meta">
        <span>累计折旧 ${formatMoney(accumulated)}</span>
        <span>累计减值 ${formatMoney(impairment)}</span>
        <span>剩余 ${Math.max(0, asset.lifeMonths - Math.floor(accumulated / Math.max(1, currentAssetMonthlyDepreciation(asset))))} 个月</span>
      </div>
      <div class="card-actions">
        <button class="button button-small button-primary" type="button" data-asset-action="sale" data-asset-id="${asset.id}">出售</button>
        <button class="button button-small button-ghost" type="button" data-asset-action="scrap" data-asset-id="${asset.id}">报废</button>
        <button class="button button-small button-ghost" type="button" data-asset-action="impairment" data-asset-id="${asset.id}">计提减值</button>
      </div>
    </article>
  `;
}

function renderPrepaidCard(prepaid) {
  const remaining = Math.max(0, prepaidRemaining(state, prepaid.id));
  const progress = Math.min(
    100,
    Math.round(((prepaid.costCents - remaining) / Math.max(1, prepaid.costCents)) * 100),
  );
  return `
    <article class="asset-card">
      <div class="asset-card-head">
        <div>
          <h3>${escapeHtml(prepaid.name)}</h3>
          <p>${escapeHtml(PREPAID_TYPES[prepaid.prepaidType]?.label || prepaid.prepaidType)} · ${prepaid.months} 个月</p>
        </div>
        <span class="tag tag-blue">${progress}%</span>
      </div>
      <div class="asset-numbers">
        <div><span>原值</span><strong>${formatMoney(prepaid.costCents)}</strong></div>
        <div><span>月摊销</span><strong>${formatMoney(currentPrepaidMonthlyAmortization(prepaid))}</strong></div>
        <div><span>剩余</span><strong>${formatMoney(remaining)}</strong></div>
      </div>
      <div class="progress-bar"><span style="width:${progress}%"></span></div>
    </article>
  `;
}

function openAssetAction(assetId, action) {
  const asset = state.assets.find((item) => item.id === assetId);
  if (!asset || asset.status !== "active") return;
  const netBookValue = getAssetNetBookValue(state, asset, todayString());

  if (action === "impairment") {
    modalContent.innerHTML = `
      <div class="modal-inner">
        <div class="modal-head">
          <div><h2>计提资产减值</h2><p>${escapeHtml(asset.name)} · 当前账面净值 ${formatMoney(netBookValue)}</p></div>
          <button class="icon-button" id="modal-close" type="button" aria-label="关闭">×</button>
        </div>
        <form id="asset-impairment-form" class="form-grid">
          <label class="field"><span>减值日期</span><input class="input" name="date" type="date" value="${todayString()}" required /></label>
          <label class="field"><span>减值金额（元）</span><input class="input" name="amount" type="number" min="0.01" max="${centsToYuan(netBookValue)}" step="0.01" required /></label>
          <label class="field field-full"><span>原因</span><input class="input" name="reason" placeholder="例如：性能下降、损坏或市场价格下跌" /></label>
          <div class="warning-box field-full">借：资产减值损失　贷：累计资产减值</div>
          <div class="form-actions field-full">
            <button class="button button-ghost" id="asset-action-cancel" type="button">取消</button>
            <button class="button button-primary" type="submit">确认减值</button>
          </div>
        </form>
      </div>
    `;
    bindModalClose();
    document.querySelector("#asset-action-cancel").addEventListener("click", closeModal);
    document.querySelector("#asset-impairment-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      try {
        postAssetImpairment(state, {
          assetId,
          date: String(data.get("date")),
          amountCents: yuanToCents(data.get("amount")),
          reason: String(data.get("reason") || ""),
        });
        persist("资产减值已入账");
        closeModal();
        renderAssets();
      } catch (error) {
        showToast(error.message, "error");
      }
    });
    modal.showModal();
    return;
  }

  const isSale = action === "sale";
  modalContent.innerHTML = `
    <div class="modal-inner">
      <div class="modal-head">
        <div><h2>${isSale ? "出售资产" : "报废资产"}</h2><p>${escapeHtml(asset.name)} · 当前账面净值 ${formatMoney(netBookValue)}</p></div>
        <button class="icon-button" id="modal-close" type="button" aria-label="关闭">×</button>
      </div>
      <form id="asset-disposal-form" class="form-grid">
        <label class="field"><span>${isSale ? "出售日期" : "报废日期"}</span><input class="input" name="date" type="date" value="${todayString()}" required /></label>
        <label class="field"><span>处置收入（元）</span><input class="input" name="proceeds" type="number" min="0" step="0.01" value="0" required /></label>
        <label class="field"><span>收款账户</span><select class="select" name="paymentAccountId">${cashAccountOptions("bank")}</select></label>
        <label class="field"><span>原因</span><input class="input" name="reason" placeholder="例如：升级替换或损坏" /></label>
        <div class="warning-box field-full" id="asset-disposal-impact">处置后资产将停止折旧，差额计入处置收益或损失。</div>
        <div class="form-actions field-full">
          <button class="button button-ghost" id="asset-action-cancel" type="button">取消</button>
          <button class="button button-primary" type="submit">确认${isSale ? "出售" : "报废"}</button>
        </div>
      </form>
    </div>
  `;
  bindModalClose();
  document.querySelector("#asset-action-cancel").addEventListener("click", closeModal);
  const form = document.querySelector("#asset-disposal-form");
  const updateImpact = () => {
    const proceeds = yuanToCents(form.elements.proceeds.value);
    const difference = proceeds - netBookValue;
    document.querySelector("#asset-disposal-impact").innerHTML =
      `预计${difference >= 0 ? "处置收益" : "处置损失"}：${formatMoney(Math.abs(difference))}。` +
      `<br />借：累计折旧、累计减值、收款账户${difference < 0 ? "、资产处置损失" : ""}　贷：固定资产${difference > 0 ? "、资产处置收益" : ""}`;
  };
  form.elements.proceeds.addEventListener("input", updateImpact);
  updateImpact();
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    try {
      const payload = {
        assetId,
        date: String(data.get("date")),
        proceedsCents: yuanToCents(data.get("proceeds")),
        paymentAccountId: String(data.get("paymentAccountId")),
        reason: String(data.get("reason") || ""),
      };
      if (isSale) postAssetSale(state, payload);
      else postAssetScrap(state, payload);
      persist(isSale ? "资产出售已入账" : "资产报废已入账");
      closeModal();
      renderAssets();
    } catch (error) {
      showToast(error.message, "error");
    }
  });
  modal.showModal();
}

const reserveCategoryLabels = {
  emergency: "应急",
  travel: "旅行",
  medical: "医疗",
  insurance: "保险税费",
  vehicle: "车辆更换",
  housing: "房屋维修",
  education: "教育",
  other: "其他",
};

const fundingModeLabels = {
  memo: "仅指定用途",
  transfer: "转入专户",
};

const loanTypeLabels = {
  mortgage: "住房贷款",
  car: "车辆贷款",
  consumer: "消费借款",
  student: "教育借款",
  other: "其他借款",
};

const repaymentMethodLabels = {
  equal_payment: "等额本息",
  equal_principal: "等额本金",
  interest_only: "只付息",
};

const loanStatusLabels = {
  active: "还款中",
  paid_off: "已结清",
  paused: "已暂停",
  cancelled: "已取消",
};

function renderPlanning() {
  const today = todayString();
  const reserveTotal = getReserveTotal(state);
  const balance = getBalanceSheet(state, today);
  const activeLoans = state.loans.filter((loan) => loan.status !== "cancelled");
  const projectionEnd = addMonths(today, 12);
  const projection = getLoanProjection(activeLoans, today, projectionEnd);
  const reserveCards = state.reserveCards.filter((reserve) => reserve.status !== "cancelled");

  root.innerHTML = `
    <div class="section-toolbar">
      <div class="toolbar-group">
        <span class="tag tag-green">有用途资金 ${formatMoney(reserveTotal)}</span>
        <span class="tag tag-blue">自由净资产 ${formatMoney(balance.equityComposition.freeNetWorthCents)}</span>
        <span class="tag tag-amber">未来 12 个月还款 ${formatMoney(projection.paymentCents)}</span>
      </div>
      <div class="toolbar-group">
        <button class="button button-ghost" data-add-loan type="button">新增借款</button>
        <button class="button button-primary" data-add-reserve type="button">新增储备</button>
      </div>
    </div>

    <section class="panel">
      <div class="panel-head">
        <div><h2>专项储备</h2><p>存入不确认费用，实际使用时才进入报表</p></div>
        <span class="tag">${reserveCards.length} 张卡片</span>
      </div>
      <div class="panel-body">
        ${
          reserveCards.length
            ? `<div class="planning-grid">${reserveCards.map(renderReserveCard).join("")}</div>`
            : `<div class="empty-state"><div><strong>还没有专项储备</strong><span>先为旅行、医疗或应急资金建立一张卡片。</span></div></div>`
        }
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div><h2>借款与还款计划</h2><p>本金、利息和未来现金压力分开跟踪</p></div>
        <span class="tag tag-blue">${activeLoans.filter((loan) => loan.status === "active").length} 笔还款中</span>
      </div>
      <div class="panel-body">
        ${
          activeLoans.length
            ? `<div class="planning-grid">${activeLoans.map(renderLoanCard).join("")}</div>`
            : `<div class="empty-state"><div><strong>还没有借款卡片</strong><span>新增卡片前，可先在期初余额中录入已有长期借款。</span></div></div>`
        }
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div><h2>未来 12 个月还款压力</h2><p>${formatDate(today)} 至 ${formatDate(projectionEnd)}</p></div>
      </div>
      <div class="report-summary">
        <div class="report-summary-item"><span>计划还款总额</span><strong>${formatMoney(projection.paymentCents)}</strong></div>
        <div class="report-summary-item"><span>本金</span><strong>${formatMoney(projection.principalCents)}</strong></div>
        <div class="report-summary-item"><span>利息</span><strong>${formatMoney(projection.interestCents)}</strong></div>
        <div class="report-summary-item"><span>占可用现金</span><strong>${balance.cashCents ? `${Math.round((projection.paymentCents / balance.cashCents) * 100)}%` : "0%"}</strong></div>
      </div>
    </section>
  `;

  document.querySelector("[data-add-reserve]").addEventListener("click", openReserveCreator);
  document.querySelector("[data-add-loan]").addEventListener("click", openLoanCreator);
  document.querySelectorAll("[data-reserve-action]").forEach((button) => {
    button.addEventListener("click", () => {
      openReserveAction(button.dataset.reserveId, button.dataset.reserveAction);
    });
  });
  document.querySelectorAll("[data-reserve-status]").forEach((button) => {
    button.addEventListener("click", () => {
      try {
        if (
          button.dataset.reserveStatus === "cancelled" &&
          !window.confirm("取消这张储备卡片？已有变动记录会保留，但卡片不再计入储备总额。")
        ) {
          return;
        }
        setReserveStatus(state, button.dataset.reserveId, button.dataset.reserveStatus);
        persist("储备状态已更新");
        renderPlanning();
      } catch (error) {
        showToast(error.message, "error");
      }
    });
  });
  document.querySelectorAll("[data-loan-action]").forEach((button) => {
    button.addEventListener("click", () => {
      const action = button.dataset.loanAction;
      if (action === "pay") openLoanPayment(button.dataset.loanId, false);
      if (action === "early") openLoanPayment(button.dataset.loanId, true);
      if (action === "schedule") openLoanSchedule(button.dataset.loanId);
      if (action === "export") exportLoanSchedule(button.dataset.loanId);
      if (action === "toggle") toggleLoanStatus(button.dataset.loanId);
    });
  });
}

function renderReserveCard(reserve) {
  const summary = getReserveSummary(state, reserve.id);
  const movements = getReserveMovements(state, reserve.id).slice(0, 5);
  return `
    <article class="planning-card">
      <div class="asset-card-head">
        <div>
          <h3>${escapeHtml(reserve.name)}</h3>
          <p>${escapeHtml(reserveCategoryLabels[reserve.category] || reserve.category)} · ${escapeHtml(fundingModeLabels[reserve.fundingMode] || reserve.fundingMode)} · ${formatDate(reserve.targetDate)}</p>
        </div>
        <span class="tag ${summary.status === "completed" ? "tag-green" : summary.isOverTarget ? "tag-amber" : "tag-blue"}">${summary.progressPercent}%</span>
      </div>
      <div class="asset-numbers">
        <div><span>当前余额</span><strong>${formatMoney(summary.balanceCents)}</strong></div>
        <div><span>目标金额</span><strong>${formatMoney(summary.targetCents)}</strong></div>
        <div><span>每月应存</span><strong>${formatMoney(summary.requiredMonthlyCents)}</strong></div>
      </div>
      <div class="progress-bar"><span style="width:${summary.progressPercent}%"></span></div>
      <div class="planning-meta">
        <span>剩余 ${summary.monthsRemaining} 个月</span>
        <span>已使用 ${formatMoney(summary.usedCents)}</span>
        <span>${summary.isOverTarget ? "已超过目标" : `还需 ${formatMoney(summary.remainingCents)}`}</span>
      </div>
      <div class="card-actions">
        <button class="button button-small button-primary" data-reserve-action="contribute" data-reserve-id="${reserve.id}" type="button">存入</button>
        <button class="button button-small button-ghost" data-reserve-action="use_expense" data-reserve-id="${reserve.id}" type="button">用于支出</button>
        <button class="button button-small button-ghost" data-reserve-action="use_asset" data-reserve-id="${reserve.id}" type="button">购置资产</button>
        ${
          reserve.fundingMode === "transfer"
            ? `<button class="button button-small button-ghost" data-reserve-action="withdraw" data-reserve-id="${reserve.id}" type="button">转回</button>`
            : ""
        }
        <button class="button button-small button-ghost" data-reserve-action="adjust" data-reserve-id="${reserve.id}" type="button">调整</button>
        <button class="button button-small button-ghost" data-reserve-action="release" data-reserve-id="${reserve.id}" type="button">取消用途</button>
        <button class="button button-small button-ghost" data-reserve-status="${reserve.status === "active" ? "paused" : "active"}" data-reserve-id="${reserve.id}" type="button">${reserve.status === "active" ? "暂停" : "恢复"}</button>
        <button class="button button-small button-ghost" data-reserve-status="completed" data-reserve-id="${reserve.id}" type="button">完成</button>
        <button class="button button-small button-ghost" data-reserve-status="cancelled" data-reserve-id="${reserve.id}" type="button">取消卡片</button>
      </div>
      <details class="inline-details">
        <summary>最近变动</summary>
        ${
          movements.length
            ? `<div class="movement-list">${movements
                .map(
                  (movement) => `
                    <div class="movement-row">
                      <span>${formatDate(movement.date)}</span>
                      <span>${escapeHtml(reserveMovementLabel(movement.type))}</span>
                      <strong>${formatMoney(movement.amountCents, { signed: movement.type === "adjustment" })}</strong>
                    </div>
                  `,
                )
                .join("")}</div>`
            : `<p class="report-note">尚无储备变动。</p>`
        }
      </details>
    </article>
  `;
}

function reserveMovementLabel(type) {
  return {
    contribution: "存入",
    use: "使用",
    release: "取消用途",
    withdraw: "转回普通账户",
    adjustment: "盘点调整",
  }[type] || type;
}

function renderLoanCard(loan) {
  const summary = getLoanSummary(loan, state.loanPayments);
  const next = summary.nextPayment;
  return `
    <article class="planning-card">
      <div class="asset-card-head">
        <div>
          <h3>${escapeHtml(loan.name)}</h3>
          <p>${escapeHtml(loanTypeLabels[loan.loanType] || loan.loanType)} · ${escapeHtml(repaymentMethodLabels[loan.repaymentMethod] || loan.repaymentMethod)}</p>
        </div>
        <span class="tag ${loan.status === "active" ? "tag-green" : loan.status === "paid_off" ? "tag-blue" : "tag-amber"}">${escapeHtml(loanStatusLabels[loan.status] || loan.status)}</span>
      </div>
      <div class="asset-numbers">
        <div><span>剩余本金</span><strong>${formatMoney(summary.remainingPrincipalCents)}</strong></div>
        <div><span>下次月供</span><strong>${next ? formatMoney(next.paymentCents) : formatMoney(0)}</strong></div>
        <div><span>剩余期数</span><strong>${summary.monthsRemaining}</strong></div>
      </div>
      <div class="progress-bar"><span style="width:${summary.progressPercent}%"></span></div>
      <div class="planning-meta">
        <span>原始本金 ${formatMoney(loan.principalCents)}</span>
        <span>年利率 ${(loan.annualRate * 100).toFixed(2)}%</span>
        <span>${next ? `下次 ${formatDate(next.dueDate)}` : "无待还计划"}</span>
      </div>
      <div class="card-actions">
        <button class="button button-small button-primary" data-loan-action="pay" data-loan-id="${loan.id}" type="button" ${loan.status === "active" ? "" : "disabled"}>记录还款</button>
        <button class="button button-small button-ghost" data-loan-action="early" data-loan-id="${loan.id}" type="button" ${loan.status === "active" ? "" : "disabled"}>提前结清</button>
        <button class="button button-small button-ghost" data-loan-action="schedule" data-loan-id="${loan.id}" type="button">还款计划</button>
        <button class="button button-small button-ghost" data-loan-action="export" data-loan-id="${loan.id}" type="button">导出计划</button>
        <button class="button button-small button-ghost" data-loan-action="toggle" data-loan-id="${loan.id}" type="button">${loan.status === "paused" ? "恢复" : "暂停"}</button>
      </div>
    </article>
  `;
}

function openReserveCreator() {
  modalContent.innerHTML = `
    <div class="modal-inner">
      <div class="modal-head">
        <div><h2>新增专项储备</h2><p>目标日期和用途都可以随时调整</p></div>
        <button class="icon-button" id="modal-close" type="button" aria-label="关闭">×</button>
      </div>
      <form id="reserve-create-form" class="form-grid">
        <label class="field field-full"><span>储备名称</span><input class="input" name="name" placeholder="例如：家庭应急金" required /></label>
        <label class="field"><span>用途分类</span><select class="select" name="category">${Object.entries(reserveCategoryLabels).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label>
        <label class="field"><span>目标金额（元）</span><input class="input" name="target" type="number" min="0.01" step="0.01" required /></label>
        <label class="field"><span>目标日期</span><input class="input" name="targetDate" type="date" value="${addMonths(todayString(), 12)}" required /></label>
        <label class="field"><span>每月计划金额（元）</span><input class="input" name="monthlyPlan" type="number" min="0" step="0.01" value="0" /></label>
        <label class="field"><span>资金模式</span><select class="select" name="fundingMode"><option value="memo">仅指定用途</option><option value="transfer">转入专户</option></select></label>
        <label class="field"><span>专户</span><select class="select" name="linkedCashAccountId">${cashAccountOptions("reserve_cash")}</select></label>
        <label class="field"><span>优先级</span><select class="select" name="priority"><option value="high">高</option><option value="normal" selected>普通</option><option value="low">低</option></select></label>
        <label class="field"><span>备注</span><input class="input" name="notes" /></label>
        <div class="form-actions field-full">
          <button class="button button-ghost" id="reserve-create-cancel" type="button">取消</button>
          <button class="button button-primary" type="submit">建立储备</button>
        </div>
      </form>
    </div>
  `;
  bindModalClose();
  document.querySelector("#reserve-create-cancel").addEventListener("click", closeModal);
  document.querySelector("#reserve-create-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      createReserveCard(state, {
        name: data.get("name"),
        category: data.get("category"),
        targetCents: yuanToCents(data.get("target")),
        targetDate: data.get("targetDate"),
        defaultMonthlyPlanCents: yuanToCents(data.get("monthlyPlan")),
        fundingMode: data.get("fundingMode"),
        linkedCashAccountId: data.get("linkedCashAccountId"),
        priority: data.get("priority"),
        notes: data.get("notes"),
      });
      persist("储备卡片已建立");
      closeModal();
      renderPlanning();
    } catch (error) {
      showToast(error.message, "error");
    }
  });
  modal.showModal();
}

function openReserveAction(reserveId, action) {
  const reserve = state.reserveCards.find((item) => item.id === reserveId);
  if (!reserve) return;
  const summary = getReserveSummary(state, reserve.id);
  const actionLabels = {
    contribute: "存入储备",
    use_expense: "用于生活支出",
    use_asset: "用于资产购置",
    withdraw: "转回普通账户",
    release: "取消用途",
    adjust: "盘点调整",
  };
  const amountLabel =
    action === "withdraw" || action === "release" ? "金额（不超过当前余额）" : "金额（元）";

  modalContent.innerHTML = `
    <div class="modal-inner">
      <div class="modal-head">
        <div><h2>${actionLabels[action]}</h2><p>${escapeHtml(reserve.name)} · 当前余额 ${formatMoney(summary.balanceCents)}</p></div>
        <button class="icon-button" id="modal-close" type="button" aria-label="关闭">×</button>
      </div>
      <form id="reserve-action-form" class="form-grid">
        <label class="field"><span>日期</span><input class="input" name="date" type="date" value="${todayString()}" required /></label>
        <label class="field"><span>${amountLabel}</span><input class="input" name="amount" type="number" ${action === "adjust" ? "" : 'min="0.01"'} step="0.01" required /></label>
        ${
          action === "contribute"
            ? `<label class="field"><span>资金来源</span><select class="select" name="fromAccount">${cashAccountOptions("bank")}</select></label>`
            : ""
        }
        ${
          action === "withdraw"
            ? `<label class="field"><span>转入账户</span><select class="select" name="toAccount">${cashAccountOptions("bank")}</select></label>`
            : ""
        }
        ${
          action === "use_expense"
            ? `<label class="field field-full"><span>事项</span><input class="input" name="description" required /></label>
               <label class="field"><span>费用科目</span><select class="select" name="expenseAccount">${accountOptions(EXPENSE_ACCOUNTS, "other_expense")}</select></label>
               <label class="field"><span>实际支付账户</span><select class="select" name="paymentAccount">${cashAccountOptions(reserve.linkedCashAccountId)}</select></label>`
            : ""
        }
        ${
          action === "use_asset"
            ? `<label class="field field-full"><span>资产名称</span><input class="input" name="description" required /></label>
               <label class="field"><span>资产类别</span><select class="select" name="assetClass" id="reserve-asset-class">${Object.entries(ASSET_CLASSES).map(([value, item]) => `<option value="${value}">${item.label}</option>`).join("")}</select></label>
               <label class="field"><span>使用月数</span><input class="input" name="assetLife" type="number" min="1" value="${ASSET_CLASSES.electronics.defaultMonths}" /></label>
               <label class="field"><span>预计残值（%）</span><input class="input" name="assetResidual" type="number" min="0" max="95" value="0" /></label>
               <label class="field"><span>不足部分支付账户</span><select class="select" name="paymentAccount">${cashAccountOptions("bank")}</select></label>`
            : ""
        }
        <label class="field field-full"><span>备注</span><input class="input" name="note" /></label>
        <div class="warning-box field-full" id="reserve-impact">操作后将重新计算储备余额和相关报表。</div>
        <div class="form-actions field-full">
          <button class="button button-ghost" id="reserve-action-cancel" type="button">取消</button>
          <button class="button button-primary" type="submit">确认</button>
        </div>
      </form>
    </div>
  `;
  bindModalClose();
  document.querySelector("#reserve-action-cancel").addEventListener("click", closeModal);
  const form = document.querySelector("#reserve-action-form");
  if (action === "use_asset") {
    form.querySelector("#reserve-asset-class").addEventListener("change", (event) => {
      const definition = ASSET_CLASSES[event.target.value];
      form.querySelector("[name='assetLife']").value = definition.defaultMonths;
      form.querySelector("[name='assetResidual']").value = definition.defaultResidualPercent || 0;
    });
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const amountCents = yuanToCents(data.get("amount"));
    const date = String(data.get("date"));
    const note = String(data.get("note") || "");
    try {
      let warning = "";
      if (action === "contribute") {
        contributeToReserve(state, {
          reserveId,
          date,
          amountCents,
          fromAccountId: String(data.get("fromAccount")),
          note,
        });
      } else if (action === "use_expense") {
        warning = useReserveForExpense(state, {
          reserveId,
          date,
          amountCents,
          description: String(data.get("description")),
          expenseAccountId: String(data.get("expenseAccount")),
          paymentAccountId: String(data.get("paymentAccount")),
          note,
        }).warning;
      } else if (action === "use_asset") {
        useReserveForAssetPurchase(state, {
          reserveId,
          date,
          amountCents,
          description: String(data.get("description")),
          assetClass: String(data.get("assetClass")),
          paymentAccountId: String(data.get("paymentAccount")),
          usefulLifeMonths: Number(data.get("assetLife")),
          residualPercent: Number(data.get("assetResidual") || 0),
          note,
        });
      } else if (action === "withdraw") {
        withdrawReserve(state, {
          reserveId,
          date,
          amountCents,
          toAccountId: String(data.get("toAccount")),
          note,
        });
      } else if (action === "release") {
        releaseReserve(state, { reserveId, date, amountCents, note });
      } else if (action === "adjust") {
        adjustReserve(state, { reserveId, date, amountCents, note });
      }
      persist(warning || `${actionLabels[action]}已记录`);
      closeModal();
      renderPlanning();
    } catch (error) {
      showToast(error.message, "error");
    }
  });
  modal.showModal();
}

function openLoanCreator() {
  const currentLoanBalance = getBalanceSheet(state, todayString()).balances.get("loan") || 0;
  modalContent.innerHTML = `
    <div class="modal-inner">
      <div class="modal-head">
        <div><h2>新增借款卡片</h2><p>用于建立还款计划，不会重复写入负债余额</p></div>
        <button class="icon-button" id="modal-close" type="button" aria-label="关闭">×</button>
      </div>
      <div class="warning-box">已有借款请先通过“设置 → 期初余额”建立负债余额。当前长期借款科目余额：${formatMoney(currentLoanBalance)}。</div>
      <form id="loan-create-form" class="form-grid">
        <label class="field"><span>借款名称</span><input class="input" name="name" required /></label>
        <label class="field"><span>贷款方</span><input class="input" name="lender" /></label>
        <label class="field"><span>借款类型</span><select class="select" name="loanType">${Object.entries(loanTypeLabels).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label>
        <label class="field"><span>原始本金（元）</span><input class="input" name="principal" type="number" min="0.01" step="0.01" required /></label>
        <label class="field"><span>年利率（%）</span><input class="input" name="annualRate" type="number" min="0" step="0.01" value="0" required /></label>
        <label class="field"><span>期限（月）</span><input class="input" name="termMonths" type="number" min="1" step="1" value="12" required /></label>
        <label class="field"><span>借款开始日期</span><input class="input" name="startDate" type="date" value="${todayString()}" required /></label>
        <label class="field"><span>首次还款日期</span><input class="input" name="firstPaymentDate" type="date" value="${addMonths(todayString(), 1)}" required /></label>
        <label class="field"><span>还款方式</span><select class="select" name="repaymentMethod">${Object.entries(repaymentMethodLabels).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label>
        <label class="field"><span>还款账户</span><select class="select" name="paymentAccountId">${cashAccountOptions("bank")}</select></label>
        <label class="field"><span>负债科目</span><select class="select" name="liabilityAccountId">${accountOptions(LIABILITY_ACCOUNTS, "loan")}</select></label>
        <label class="field"><span>备注</span><input class="input" name="notes" /></label>
        <div class="form-actions field-full">
          <button class="button button-ghost" id="loan-create-cancel" type="button">取消</button>
          <button class="button button-primary" type="submit">生成还款计划</button>
        </div>
      </form>
    </div>
  `;
  bindModalClose();
  document.querySelector("#loan-create-cancel").addEventListener("click", closeModal);
  document.querySelector("#loan-create-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      createLoanCard(state, {
        name: String(data.get("name")).trim(),
        lender: data.get("lender"),
        loanType: data.get("loanType"),
        principalCents: yuanToCents(data.get("principal")),
        annualRate: Number(data.get("annualRate")) / 100,
        termMonths: Number(data.get("termMonths")),
        startDate: String(data.get("startDate")),
        firstPaymentDate: String(data.get("firstPaymentDate")),
        repaymentMethod: data.get("repaymentMethod"),
        paymentAccountId: data.get("paymentAccountId"),
        liabilityAccountId: data.get("liabilityAccountId"),
        notes: data.get("notes"),
      });
      persist("借款还款计划已生成");
      closeModal();
      renderPlanning();
    } catch (error) {
      showToast(error.message, "error");
    }
  });
  modal.showModal();
}

function openLoanPayment(loanId, early) {
  const loan = state.loans.find((item) => item.id === loanId);
  if (!loan) return;
  const summary = getLoanSummary(loan, state.loanPayments);
  const next = summary.nextPayment;
  if (!early && !next) {
    showToast("当前没有待还款期次", "error");
    return;
  }
  const principalCents = early ? summary.remainingPrincipalCents : next?.principalCents || 0;
  const interestCents = early ? 0 : next?.interestCents || 0;
  const feeCents = 0;

  modalContent.innerHTML = `
    <div class="modal-inner">
      <div class="modal-head">
        <div><h2>${early ? "提前结清" : "记录还款"}</h2><p>${escapeHtml(loan.name)} · 剩余本金 ${formatMoney(summary.remainingPrincipalCents)}</p></div>
        <button class="icon-button" id="modal-close" type="button" aria-label="关闭">×</button>
      </div>
      <form id="loan-payment-form" class="form-grid">
        <label class="field"><span>还款日期</span><input class="input" name="date" type="date" value="${early ? todayString() : next?.dueDate || todayString()}" required /></label>
        <label class="field"><span>支付账户</span><select class="select" name="paymentAccountId">${cashAccountOptions(loan.paymentAccountId)}</select></label>
        <label class="field"><span>偿还本金（元）</span><input class="input" name="principal" type="number" min="0" step="0.01" value="${centsToYuan(principalCents)}" readonly required /></label>
        <label class="field"><span>利息（元）</span><input class="input" name="interest" type="number" min="0" step="0.01" value="${centsToYuan(interestCents)}" required /></label>
        <label class="field"><span>手续费（元）</span><input class="input" name="fee" type="number" min="0" step="0.01" value="${centsToYuan(feeCents)}" required /></label>
        <label class="field"><span>本期总额（元）</span><input class="input" id="loan-payment-total" type="number" value="${centsToYuan(principalCents + interestCents + feeCents)}" readonly /></label>
        <label class="field field-full"><span>备注</span><input class="input" name="note" /></label>
        <div class="warning-box field-full">${early ? "提前结清必须一次偿还全部剩余本金，并保留历史还款记录。" : "本期本金按还款计划锁定；利息和手续费进入当期费用。"}</div>
        <div class="form-actions field-full">
          <button class="button button-ghost" id="loan-payment-cancel" type="button">取消</button>
          <button class="button button-primary" type="submit">确认还款</button>
        </div>
      </form>
    </div>
  `;
  bindModalClose();
  const form = document.querySelector("#loan-payment-form");
  const updateTotal = () => {
    const total =
      yuanToCents(form.elements.principal.value) +
      yuanToCents(form.elements.interest.value) +
      yuanToCents(form.elements.fee.value);
    document.querySelector("#loan-payment-total").value = centsToYuan(total);
  };
  form.addEventListener("input", updateTotal);
  document.querySelector("#loan-payment-cancel").addEventListener("click", closeModal);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const principal = yuanToCents(data.get("principal"));
    const interest = yuanToCents(data.get("interest"));
    const fee = yuanToCents(data.get("fee"));
    try {
      postLoanPayment(state, {
        loanId,
        date: String(data.get("date")),
        paymentCents: principal + interest + fee,
        principalCents: principal,
        interestCents: interest,
        feeCents: fee,
        paymentAccountId: String(data.get("paymentAccountId")),
        liabilityAccountId: loan.liabilityAccountId,
        scheduleSequence: early ? null : next?.sequence || null,
        note: String(data.get("note") || ""),
        early,
      });
      persist(early ? "借款已提前结清" : "还款已入账");
      closeModal();
      renderPlanning();
    } catch (error) {
      showToast(error.message, "error");
    }
  });
  modal.showModal();
}

function openLoanSchedule(loanId) {
  const loan = state.loans.find((item) => item.id === loanId);
  if (!loan) return;
  modalContent.innerHTML = `
    <div class="modal-inner">
      <div class="modal-head">
        <div><h2>还款计划</h2><p>${escapeHtml(loan.name)} · ${escapeHtml(repaymentMethodLabels[loan.repaymentMethod] || loan.repaymentMethod)}</p></div>
        <button class="icon-button" id="modal-close" type="button" aria-label="关闭">×</button>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>期数</th><th>到期日</th><th class="align-right">月供</th><th class="align-right">本金</th><th class="align-right">利息</th><th class="align-right">剩余本金</th><th>状态</th></tr></thead>
          <tbody>
            ${loan.generatedSchedule
              .map(
                (row) => `
                  <tr>
                    <td>${row.sequence}</td>
                    <td>${formatDate(row.dueDate)}</td>
                    <td class="align-right">${formatMoney(row.paymentCents)}</td>
                    <td class="align-right">${formatMoney(row.principalCents)}</td>
                    <td class="align-right">${formatMoney(row.interestCents)}</td>
                    <td class="align-right">${formatMoney(row.remainingPrincipalCents)}</td>
                    <td><span class="tag">${escapeHtml(scheduleStatusLabel(row.status))}</span></td>
                  </tr>
                `,
              )
              .join("")}
          </tbody>
        </table>
      </div>
      <div class="form-actions"><button class="button button-primary" id="loan-schedule-close" type="button">关闭</button></div>
    </div>
  `;
  bindModalClose();
  document.querySelector("#loan-schedule-close").addEventListener("click", closeModal);
  modal.showModal();
}

function scheduleStatusLabel(status) {
  return {
    planned: "待还",
    paid: "已还",
    partial: "部分还款",
    skipped: "已跳过",
  }[status] || status;
}

function toggleLoanStatus(loanId) {
  const loan = state.loans.find((item) => item.id === loanId);
  if (!loan || loan.status === "paid_off") return;
  loan.status = loan.status === "paused" ? "active" : "paused";
  loan.updatedAt = new Date().toISOString();
  audit(state, "toggle_loan_status", `${loan.name}: ${loan.status}`);
  persist(loan.status === "paused" ? "借款已暂停" : "借款已恢复");
  renderPlanning();
}

function exportLoanSchedule(loanId) {
  const loan = state.loans.find((item) => item.id === loanId);
  if (!loan) return;
  const rows = [
    ["期数", "到期日", "月供", "本金", "利息", "剩余本金", "状态"],
    ...loan.generatedSchedule.map((row) => [
      row.sequence,
      row.dueDate,
      centsToYuan(row.paymentCents),
      centsToYuan(row.principalCents),
      centsToYuan(row.interestCents),
      centsToYuan(row.remainingPrincipalCents),
      scheduleStatusLabel(row.status),
    ]),
  ];
  const csv = rows.map((row) => row.map(csvEscape).join(",")).join("\r\n");
  downloadText(`loan-schedule-${loan.name}.csv`, `\ufeff${csv}`, "text/csv;charset=utf-8");
}

function renderReports() {
  const range = getPeriodRange(reportPeriod, reportAnchor);
  const profit = getProfitStatement(state, range.start, range.end);
  const cashflow = getCashFlowStatement(state, range.start, range.end);
  const balance = getBalanceSheet(state, range.end);
  const equity = getEquityStatement(state, range.start, range.end);
  const bridge = getNetWorthBridge(state, range.start, range.end);
  const closeStatus = getMonthlyCloseStatus(state, monthKey(reportAnchor));
  const periodKey = reportPeriodKey(reportPeriod, reportAnchor);
  const monthLock = reportPeriod === "month" ? getPeriodLock(state, periodKey) : null;
  const latestSnapshot = getLatestSnapshotForPeriod(state, reportPeriod, periodKey);
  const snapshots = [...state.reportSnapshots]
    .sort((a, b) => b.generatedAt.localeCompare(a.generatedAt))
    .slice(0, 8);

  root.innerHTML = `
    <div class="section-toolbar">
      <div class="toolbar-group">
        <div class="segmented" aria-label="报表期间">
          <button class="segment ${reportPeriod === "month" ? "active" : ""}" type="button" data-report-period="month">月度</button>
          <button class="segment ${reportPeriod === "quarter" ? "active" : ""}" type="button" data-report-period="quarter">季度</button>
          <button class="segment ${reportPeriod === "year" ? "active" : ""}" type="button" data-report-period="year">年度</button>
        </div>
        <input class="input" id="report-anchor" type="date" value="${escapeHtml(reportAnchor)}" />
      </div>
      <div class="toolbar-group">
        <button class="button button-ghost" id="report-export" type="button">导出 CSV</button>
        <button class="button button-ghost" id="report-print" type="button">打印</button>
        <button class="button button-ghost" type="button" data-equity-action="contribution">资本投入</button>
        <button class="button button-ghost" type="button" data-equity-action="withdrawal">资本提款</button>
        <button class="button button-ghost" type="button" data-equity-action="revaluation">资产重估</button>
        <button class="button button-primary" id="report-close" type="button" ${monthLock ? "disabled" : ""}>${reportPeriod === "month" ? (monthLock ? "期间已锁定" : "月结并锁定") : "保存报表快照"}</button>
        ${monthLock ? `<button class="button button-ghost" type="button" data-reopen-period="${periodKey}">重新打开</button>` : ""}
      </div>
    </div>

    <section class="panel">
      <div class="report-title">
        <h2>家庭利润表</h2>
        <p>${escapeHtml(range.label)} · ${formatDate(range.start)} 至 ${formatDate(range.end)}</p>
      </div>
      <div class="report-summary">
        <div class="report-summary-item"><span>收入</span><strong>${formatMoney(profit.incomeTotal)}</strong></div>
        <div class="report-summary-item"><span>经常性支出</span><strong>${formatMoney(profit.regularExpense)}</strong></div>
        <div class="report-summary-item"><span>一次性支出</span><strong>${formatMoney(profit.oneOffTotal)}</strong></div>
        <div class="report-summary-item"><span>净结余</span><strong class="${profit.netSurplus >= 0 ? "amount-positive" : "amount-negative"}">${formatMoney(profit.netSurplus)}</strong></div>
      </div>
      <div class="report-section">
        ${renderProfitTable(profit)}
        <p class="report-note">${closeStatus.depreciationCount + closeStatus.amortizationCount > 0 ? "本期已包含折旧摊销。" : "本期尚未计提折旧摊销。"}</p>
      </div>
    </section>

    <section class="panel">
      <div class="report-title">
        <h2>现金流量表</h2>
        <p>实际现金账户变动 · ${escapeHtml(range.label)}</p>
      </div>
      <div class="report-section">
        ${renderCashFlowTable(cashflow)}
      </div>
    </section>

    <section class="panel">
      <div class="report-title">
        <h2>资产负债表</h2>
        <p>${formatDate(balance.endDate)}</p>
      </div>
      <div class="report-section">
        ${renderBalanceSheetTable(balance)}
      </div>
    </section>

    <section class="panel">
      <div class="report-title">
        <h2>所有者权益</h2>
        <p>赚来的、投入的、提款的和重估形成的净资产分开呈现</p>
      </div>
      <div class="report-summary">
        <div class="report-summary-item"><span>期末净资产</span><strong>${formatMoney(equity.closingEquityCents)}</strong></div>
        <div class="report-summary-item"><span>指定用途</span><strong>${formatMoney(equity.designatedReserveCents)}</strong></div>
        <div class="report-summary-item"><span>自由净资产</span><strong>${formatMoney(equity.freeNetWorthCents)}</strong></div>
        <div class="report-summary-item"><span>勾稽差额</span><strong class="${equity.differenceCents ? "amount-negative" : "amount-positive"}">${formatMoney(equity.differenceCents)}</strong></div>
      </div>
      <div class="report-section">${renderEquityTable(equity)}</div>
    </section>

    <section class="panel">
      <div class="report-title">
        <h2>净资产变动桥</h2>
        <p>期初净资产加上本期各类变动，得到期末净资产</p>
      </div>
      <div class="report-section">
        ${renderNetWorthBridgeTable(bridge)}
        <p class="report-note ${bridge.balanced ? "amount-positive" : "amount-negative"}">${bridge.balanced ? "变动桥已闭合。" : `变动桥不闭合，差额 ${formatMoney(bridge.differenceCents)}。`}</p>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div><h2>报表快照</h2><p>${latestSnapshot ? `本期最近快照：${formatDate(latestSnapshot.generatedAt.slice(0, 10))}` : "本期尚未生成快照"}</p></div>
        <span class="tag ${monthLock ? "tag-green" : "tag-blue"}">${monthLock ? "期间锁定" : "实时报表"}</span>
      </div>
      <div class="table-wrap">
        ${
          snapshots.length
            ? `<table class="data-table">
                <thead><tr><th>期间</th><th>生成时间</th><th>状态</th><th class="align-right">笔数</th><th></th></tr></thead>
                <tbody>${snapshots
                  .map(
                    (snapshot) => `
                      <tr>
                        <td>${escapeHtml(snapshot.label)}</td>
                        <td class="muted">${formatDate(snapshot.generatedAt.slice(0, 10))}</td>
                        <td><span class="tag ${snapshot.status === "current" ? "tag-green" : "tag-amber"}">${snapshot.status === "current" ? "有效" : "已过期"}</span></td>
                        <td class="align-right">${snapshot.snapshot.entryCount}</td>
                        <td class="align-right">
                          <button class="table-link" type="button" data-view-snapshot="${snapshot.id}">查看</button>
                          <button class="table-link" type="button" data-compare-snapshot="${snapshot.id}">比较</button>
                          <button class="table-link" type="button" data-export-snapshot="${snapshot.id}">导出</button>
                        </td>
                      </tr>
                    `,
                  )
                  .join("")}</tbody>
              </table>`
            : `<div class="empty-state"><div><strong>还没有报表快照</strong><span>月结会生成快照并锁定期间。</span></div></div>`
        }
      </div>
      ${
        latestSnapshot
          ? `<div class="panel-body"><button class="button button-ghost" type="button" data-view-snapshot="${latestSnapshot.id}">查看本期快照</button></div>`
          : ""
      }
    </section>
  `;

  document.querySelectorAll("[data-report-period]").forEach((button) => {
    button.addEventListener("click", () => {
      reportPeriod = button.dataset.reportPeriod;
      renderReports();
    });
  });
  document.querySelector("#report-anchor").addEventListener("change", (event) => {
    reportAnchor = event.target.value || todayString();
    renderReports();
  });
  document.querySelector("#report-export").addEventListener("click", () => {
    exportEntriesCsv(range.start, range.end);
  });
  document.querySelector("#report-print").addEventListener("click", () => window.print());
  document.querySelector("#report-close").addEventListener("click", () => {
    if (reportPeriod === "month") closeMonth(monthKey(reportAnchor));
    else saveReportSnapshot(reportPeriod, reportAnchor);
  });
  document.querySelectorAll("[data-equity-action]").forEach((button) => {
    button.addEventListener("click", () => openEquityEntry(button.dataset.equityAction));
  });
  document.querySelectorAll("[data-view-snapshot]").forEach((button) => {
    button.addEventListener("click", () => openSnapshotDetail(button.dataset.viewSnapshot));
  });
  document.querySelectorAll("[data-compare-snapshot]").forEach((button) => {
    button.addEventListener("click", () => compareSnapshot(button.dataset.compareSnapshot));
  });
  document.querySelectorAll("[data-export-snapshot]").forEach((button) => {
    button.addEventListener("click", () => exportSnapshot(button.dataset.exportSnapshot));
  });
  document.querySelectorAll("[data-reopen-period]").forEach((button) => {
    button.addEventListener("click", () => openReopenPeriod(button.dataset.reopenPeriod));
  });
}

function reportPeriodKey(period, anchorDate) {
  if (period === "year") return anchorDate.slice(0, 4);
  if (period === "quarter") {
    const month = Number(anchorDate.slice(5, 7));
    return `${anchorDate.slice(0, 4)}-Q${Math.floor((month - 1) / 3) + 1}`;
  }
  return monthKey(anchorDate);
}

function renderEquityTable(equity) {
  return `
    <table class="report-table">
      <thead><tr><th>权益组成</th><th>说明</th><th>金额</th></tr></thead>
      <tbody>
        <tr><td>期初净资产</td><td class="muted">本期间开始前</td><td>${formatMoney(equity.openingEquityCents)}</td></tr>
        <tr><td>本期净结余</td><td class="muted">收入减费用</td><td>${formatMoney(equity.currentSurplusCents)}</td></tr>
        <tr><td>资产重估</td><td class="muted">非利润变动</td><td>${formatMoney(equity.revaluationCents)}</td></tr>
        <tr><td>资本性投入</td><td class="muted">家庭或个人追加资金</td><td>${formatMoney(equity.contributionCents)}</td></tr>
        <tr><td>资本性提款</td><td class="muted">家庭或个人提取资金</td><td>${formatMoney(-equity.withdrawalCents)}</td></tr>
        <tr><td>会计调整</td><td class="muted">盘点或差错调整</td><td>${formatMoney(equity.adjustmentCents)}</td></tr>
        <tr class="report-total"><td>期末净资产</td><td>资产减负债</td><td>${formatMoney(equity.closingEquityCents)}</td></tr>
        <tr><td>其中：指定用途</td><td class="muted">专项储备</td><td>${formatMoney(equity.designatedReserveCents)}</td></tr>
        <tr><td>其中：自由净资产</td><td class="muted">不受用途指定</td><td>${formatMoney(equity.freeNetWorthCents)}</td></tr>
      </tbody>
    </table>
  `;
}

function renderNetWorthBridgeTable(bridge) {
  return `
    <table class="report-table">
      <thead><tr><th>变动项目</th><th>金额</th></tr></thead>
      <tbody>
        <tr><td>期初净资产</td><td>${formatMoney(bridge.openingNetWorthCents)}</td></tr>
        <tr><td>本期净结余</td><td>${formatMoney(bridge.currentSurplusCents)}</td></tr>
        <tr><td>资产重估</td><td>${formatMoney(bridge.revaluationCents)}</td></tr>
        <tr><td>资本性投入</td><td>${formatMoney(bridge.contributionCents)}</td></tr>
        <tr><td>资本性提款</td><td>${formatMoney(-bridge.withdrawalCents)}</td></tr>
        <tr><td>会计调整</td><td>${formatMoney(bridge.adjustmentCents)}</td></tr>
        <tr class="report-total"><td>计算期末净资产</td><td>${formatMoney(bridge.calculatedClosingCents)}</td></tr>
        <tr class="report-total"><td>报表期末净资产</td><td>${formatMoney(bridge.actualClosingCents)}</td></tr>
        <tr><td>其中：指定用途储备</td><td>${formatMoney(bridge.reserveDesignationCents)}</td></tr>
      </tbody>
    </table>
  `;
}

function openEquityEntry(action) {
  const actionLabels = {
    contribution: "资本性投入",
    withdrawal: "资本性提款",
    revaluation: "资产重估",
  };
  const assetAccounts = ACCOUNTS.filter(
    (account) => account.type === "asset" && !account.isContra,
  );
  modalContent.innerHTML = `
    <div class="modal-inner">
      <div class="modal-head">
        <div><h2>${actionLabels[action]}</h2><p>${action === "revaluation" ? "重估不进入利润表" : "资本投入和提款不进入利润表"}</p></div>
        <button class="icon-button" id="modal-close" type="button" aria-label="关闭">×</button>
      </div>
      <form id="equity-entry-form" class="form-grid">
        <label class="field"><span>日期</span><input class="input" name="date" type="date" value="${todayString()}" required /></label>
        <label class="field"><span>金额（元）${action === "revaluation" ? "，减少请填负数" : ""}</span><input class="input" name="amount" type="number" min="${action === "revaluation" ? "" : "0.01"}" step="0.01" required /></label>
        ${
          action === "revaluation"
            ? `<label class="field field-full"><span>重估资产科目</span><select class="select" name="assetAccountId">${accountOptions(assetAccounts, "investment_asset")}</select></label>`
            : `<label class="field field-full"><span>资金账户</span><select class="select" name="paymentAccountId">${cashAccountOptions("bank")}</select></label>`
        }
        <label class="field field-full"><span>事项</span><input class="input" name="description" value="${actionLabels[action]}" required /></label>
        <label class="field field-full"><span>备注</span><input class="input" name="note" /></label>
        <div class="warning-box field-full">${
          action === "contribution"
            ? "借：资金账户　贷：资本性投入"
            : action === "withdrawal"
              ? "借：资本性提款　贷：资金账户"
              : "借或贷：资产科目　对方科目：资产重估储备"
        }</div>
        <div class="form-actions field-full">
          <button class="button button-ghost" id="equity-entry-cancel" type="button">取消</button>
          <button class="button button-primary" type="submit">确认入账</button>
        </div>
      </form>
    </div>
  `;
  bindModalClose();
  document.querySelector("#equity-entry-cancel").addEventListener("click", closeModal);
  document.querySelector("#equity-entry-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      const amountCents = yuanToCents(data.get("amount"));
      const payload = {
        date: String(data.get("date")),
        amountCents,
        description: String(data.get("description")),
        note: String(data.get("note") || ""),
      };
      if (action === "contribution") {
        postEquityContribution(state, {
          ...payload,
          paymentAccountId: String(data.get("paymentAccountId")),
        });
      } else if (action === "withdrawal") {
        postEquityWithdrawal(state, {
          ...payload,
          paymentAccountId: String(data.get("paymentAccountId")),
        });
      } else {
        postAssetRevaluation(state, {
          ...payload,
          assetAccountId: String(data.get("assetAccountId")),
        });
      }
      persist(`${actionLabels[action]}已入账`);
      closeModal();
      renderReports();
    } catch (error) {
      showToast(error.message, "error");
    }
  });
  modal.showModal();
}

function saveReportSnapshot(periodType, anchorDate) {
  try {
    createReportSnapshot(state, periodType, anchorDate);
    persist("报表快照已保存");
    renderReports();
  } catch (error) {
    showToast(error.message, "error");
  }
}

function openSnapshotDetail(snapshotId) {
  const snapshot = getSnapshotById(state, snapshotId);
  if (!snapshot) return;
  const data = snapshot.snapshot;
  const profit = data.profitStatement;
  const cashflow = data.cashFlowStatement;
  const balance = data.balanceSheet;
  const equity = data.equityStatement;
  const bridge = data.netWorthBridge;
  modalContent.innerHTML = `
    <div class="modal-inner snapshot-detail">
      <div class="modal-head">
        <div><h2>${escapeHtml(snapshot.label)}</h2><p>生成于 ${formatDate(snapshot.generatedAt.slice(0, 10))} · ${snapshot.status === "current" ? "有效快照" : "已过期快照"}</p></div>
        <button class="icon-button" id="modal-close" type="button" aria-label="关闭">×</button>
      </div>
      <div class="report-summary">
        <div class="report-summary-item"><span>收入</span><strong>${formatMoney(profit.incomeTotal)}</strong></div>
        <div class="report-summary-item"><span>费用</span><strong>${formatMoney(profit.expenseTotal)}</strong></div>
        <div class="report-summary-item"><span>净结余</span><strong>${formatMoney(profit.netSurplus)}</strong></div>
        <div class="report-summary-item"><span>期末净资产</span><strong>${formatMoney(balance.netWorthCents)}</strong></div>
      </div>

      <div class="report-section">
        <h3>利润表</h3>
        <table class="report-table">
          <thead><tr><th>项目</th><th>金额</th></tr></thead>
          <tbody>
            ${profit.incomeRows.map((row) => `<tr><td>${escapeHtml(row.account.name)}</td><td>${formatMoney(row.amountCents)}</td></tr>`).join("")}
            ${profit.expenseRows.map((row) => `<tr><td>${escapeHtml(row.account.name)}</td><td>${formatMoney(row.amountCents)}</td></tr>`).join("")}
            <tr class="report-total"><td>净结余</td><td>${formatMoney(profit.netSurplus)}</td></tr>
          </tbody>
        </table>
      </div>

      <div class="report-section">
        <h3>现金流量表</h3>
        <table class="report-table">
          <thead><tr><th>项目</th><th>金额</th></tr></thead>
          <tbody>
            <tr><td>经营活动净现金流</td><td>${formatMoney(cashflow.operatingNet)}</td></tr>
            <tr><td>投资活动净现金流</td><td>${formatMoney(cashflow.investingNet)}</td></tr>
            <tr><td>融资活动净现金流</td><td>${formatMoney(cashflow.financingNet)}</td></tr>
            <tr class="report-total"><td>现金净变动</td><td>${formatMoney(cashflow.netChange)}</td></tr>
          </tbody>
        </table>
      </div>

      <div class="report-section">
        <h3>资产负债表</h3>
        <table class="report-table">
          <tbody>
            <tr><td>资产合计</td><td>${formatMoney(balance.assetCents)}</td></tr>
            <tr><td>负债合计</td><td>${formatMoney(balance.liabilityCents)}</td></tr>
            <tr class="report-total"><td>净资产</td><td>${formatMoney(balance.netWorthCents)}</td></tr>
            <tr><td>其中：专项储备</td><td>${formatMoney(balance.reserveTotalCents)}</td></tr>
          </tbody>
        </table>
      </div>

      <div class="report-section">
        <h3>净资产变动桥</h3>
        <table class="report-table">
          <tbody>
            <tr><td>期初净资产</td><td>${formatMoney(bridge.openingNetWorthCents)}</td></tr>
            <tr><td>本期净结余</td><td>${formatMoney(bridge.currentSurplusCents)}</td></tr>
            <tr><td>资本性投入</td><td>${formatMoney(bridge.contributionCents)}</td></tr>
            <tr><td>资本性提款</td><td>${formatMoney(-bridge.withdrawalCents)}</td></tr>
            <tr class="report-total"><td>期末净资产</td><td>${formatMoney(bridge.actualClosingCents)}</td></tr>
          </tbody>
        </table>
        <p class="report-note ${bridge.balanced ? "amount-positive" : "amount-negative"}">${bridge.balanced ? "快照变动桥闭合" : "快照变动桥不闭合"}</p>
      </div>

      <div class="report-section">
        <h3>储备与借款</h3>
        <table class="report-table">
          <tbody>
            <tr><td>专项储备余额</td><td>${formatMoney(data.reserveSummary.totalCents)}</td></tr>
            ${data.loanSummary.map((item) => `<tr><td>${escapeHtml(item.loan.name)} 剩余本金</td><td>${formatMoney(item.summary.remainingPrincipalCents)}</td></tr>`).join("")}
          </tbody>
        </table>
      </div>

      <div class="form-actions">
        <button class="button button-ghost" id="snapshot-export" type="button">导出 JSON</button>
        <button class="button button-ghost" id="snapshot-export-csv" type="button">导出 CSV</button>
        <button class="button button-ghost" id="snapshot-print" type="button">打印</button>
        <button class="button button-primary" id="snapshot-close" type="button">关闭</button>
      </div>
    </div>
  `;
  bindModalClose();
  document.querySelector("#snapshot-export").addEventListener("click", () => {
    downloadText(
      `family-ledger-snapshot-${snapshot.periodKey}.json`,
      JSON.stringify(snapshot, null, 2),
    );
  });
  document.querySelector("#snapshot-export-csv").addEventListener("click", () => {
    exportSnapshotCsv(snapshot);
  });
  document.querySelector("#snapshot-print").addEventListener("click", () => window.print());
  document.querySelector("#snapshot-close").addEventListener("click", closeModal);
  modal.classList.add("modal-wide");
  modal.showModal();
}

function compareSnapshot(snapshotId) {
  try {
    const comparison = compareCurrentWithSnapshot(state, snapshotId);
    showToast(comparison.same ? "当前报表与快照一致" : "当前报表与快照存在差异");
  } catch (error) {
    showToast(error.message, "error");
  }
}

function exportSnapshot(snapshotId) {
  const snapshot = getSnapshotById(state, snapshotId);
  if (!snapshot) return;
  downloadText(
    `family-ledger-snapshot-${snapshot.periodKey}.json`,
    JSON.stringify(snapshot, null, 2),
  );
}

function exportSnapshotCsv(snapshot) {
  const profit = snapshot.snapshot.profitStatement;
  const cashflow = snapshot.snapshot.cashFlowStatement;
  const balance = snapshot.snapshot.balanceSheet;
  const bridge = snapshot.snapshot.netWorthBridge;
  const rows = [
    ["部分", "项目", "金额"],
    ["利润表", "收入合计", centsToYuan(profit.incomeTotal)],
    ["利润表", "费用合计", centsToYuan(profit.expenseTotal)],
    ["利润表", "净结余", centsToYuan(profit.netSurplus)],
    ["现金流量表", "经营净现金流", centsToYuan(cashflow.operatingNet)],
    ["现金流量表", "投资净现金流", centsToYuan(cashflow.investingNet)],
    ["现金流量表", "融资净现金流", centsToYuan(cashflow.financingNet)],
    ["资产负债表", "资产合计", centsToYuan(balance.assetCents)],
    ["资产负债表", "负债合计", centsToYuan(balance.liabilityCents)],
    ["资产负债表", "净资产", centsToYuan(balance.netWorthCents)],
    ["净资产变动桥", "期初净资产", centsToYuan(bridge.openingNetWorthCents)],
    ["净资产变动桥", "本期净结余", centsToYuan(bridge.currentSurplusCents)],
    ["净资产变动桥", "资本性投入", centsToYuan(bridge.contributionCents)],
    ["净资产变动桥", "资本性提款", centsToYuan(-bridge.withdrawalCents)],
    ["净资产变动桥", "期末净资产", centsToYuan(bridge.actualClosingCents)],
  ];
  const csv = rows.map((row) => row.map(csvEscape).join(",")).join("\r\n");
  downloadText(
    `family-ledger-snapshot-${snapshot.periodKey}.csv`,
    `\ufeff${csv}`,
    "text/csv;charset=utf-8",
  );
}

function openReopenPeriod(periodKey) {
  modalContent.innerHTML = `
    <div class="modal-inner">
      <div class="modal-head">
        <div><h2>重新打开期间</h2><p>${escapeHtml(periodKey)}</p></div>
        <button class="icon-button" id="modal-close" type="button" aria-label="关闭">×</button>
      </div>
      <form id="reopen-period-form">
        <label class="field"><span>重新打开原因</span><textarea class="textarea" name="reason" rows="4" required></textarea></label>
        <div class="warning-box">重新打开后，该期间可以再次记账，原有快照会标记为过期。</div>
        <div class="form-actions">
          <button class="button button-ghost" id="reopen-cancel" type="button">取消</button>
          <button class="button button-primary" type="submit">确认重新打开</button>
        </div>
      </form>
    </div>
  `;
  bindModalClose();
  document.querySelector("#reopen-cancel").addEventListener("click", closeModal);
  document.querySelector("#reopen-period-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      reopenPeriod(state, periodKey, String(data.get("reason")));
      persist("期间已重新打开");
      closeModal();
      renderReports();
    } catch (error) {
      showToast(error.message, "error");
    }
  });
  modal.showModal();
}

function renderProfitTable(profit) {
  return `
    <table class="report-table">
      <thead><tr><th>项目</th><th>说明</th><th>金额</th></tr></thead>
      <tbody>
        <tr class="report-subhead"><td colspan="3">收入</td></tr>
        ${
          profit.incomeRows.length
            ? profit.incomeRows
                .map(
                  (row) =>
                    `<tr><td>${escapeHtml(row.account.name)}</td><td class="muted">${escapeHtml(categoryLabels[row.account.category] || row.account.category)}</td><td>${formatMoney(row.amountCents)}</td></tr>`,
                )
                .join("")
            : `<tr><td class="muted">本期没有收入</td><td></td><td>${formatMoney(0)}</td></tr>`
        }
        <tr class="report-total"><td>收入合计</td><td></td><td>${formatMoney(profit.incomeTotal)}</td></tr>
        <tr class="report-subhead"><td colspan="3">费用</td></tr>
        ${
          profit.expenseRows.length
            ? profit.expenseRows
                .map(
                  (row) =>
                    `<tr><td>${escapeHtml(row.account.name)}</td><td class="muted">${row.oneOffCents ? `一次性 ${formatMoney(row.oneOffCents)}` : escapeHtml(categoryLabels[row.account.category] || row.account.category)}</td><td>${formatMoney(row.amountCents)}</td></tr>`,
                )
                .join("")
            : `<tr><td class="muted">本期没有费用</td><td></td><td>${formatMoney(0)}</td></tr>`
        }
        <tr class="report-total"><td>费用合计</td><td></td><td>${formatMoney(profit.expenseTotal)}</td></tr>
        <tr class="report-total"><td>净结余</td><td>收入减全部费用</td><td class="${profit.netSurplus >= 0 ? "amount-positive" : "amount-negative"}">${formatMoney(profit.netSurplus)}</td></tr>
      </tbody>
    </table>
  `;
}

function renderCashFlowTable(cashflow) {
  const bucketRows = (key, title) => {
    const bucket = cashflow.buckets[key];
    return `
      <tr class="report-subhead"><td colspan="2">${title}</td></tr>
      ${bucket.rows
        .map(
          (row) =>
            `<tr><td>${formatDate(row.date)} · ${escapeHtml(row.description)}</td><td class="${row.amountCents >= 0 ? "amount-positive" : "amount-negative"}">${formatMoney(row.amountCents, { signed: true })}</td></tr>`,
        )
        .join("")}
      <tr class="report-total"><td>${title}净现金流</td><td>${formatMoney(bucket.inflow - bucket.outflow)}</td></tr>
    `;
  };

  return `
    <table class="report-table">
      <thead><tr><th>项目</th><th>金额</th></tr></thead>
      <tbody>
        ${bucketRows("operating", "经营活动")}
        ${bucketRows("investing", "投资活动")}
        ${bucketRows("financing", "融资活动")}
        <tr class="report-total"><td>现金净变动</td><td>${formatMoney(cashflow.netChange)}</td></tr>
        <tr><td>期初现金</td><td>${formatMoney(cashflow.openingCash)}</td></tr>
        <tr class="report-total"><td>期末现金</td><td>${formatMoney(cashflow.closingCash)}</td></tr>
      </tbody>
    </table>
  `;
}

function renderBalanceSheetTable(balance) {
  const fixedRows = balance.fixedAccounts
    .map((account) => ({
      name: account.name,
      amount: Math.max(0, balance.balances.get(account.id) || 0),
    }))
    .filter((row) => row.amount);

  return `
    <table class="report-table">
      <thead><tr><th>项目</th><th>金额</th></tr></thead>
      <tbody>
        <tr class="report-subhead"><td colspan="2">资产</td></tr>
        <tr><td>现金及等价物</td><td>${formatMoney(balance.cashCents)}</td></tr>
        <tr><td>预付费用</td><td>${formatMoney(balance.prepaidCents)}</td></tr>
        ${fixedRows.map((row) => `<tr><td>${escapeHtml(row.name)}</td><td>${formatMoney(row.amount)}</td></tr>`).join("")}
        <tr><td>减：累计折旧</td><td>${formatMoney(balance.accumulatedDepreciation)}</td></tr>
        <tr><td>固定资产净值</td><td>${formatMoney(balance.fixedNetCents)}</td></tr>
        <tr><td>投资资产</td><td>${formatMoney(balance.investmentCents)}</td></tr>
        <tr class="report-total"><td>资产合计</td><td>${formatMoney(balance.assetCents)}</td></tr>
        <tr class="report-subhead"><td colspan="2">负债</td></tr>
        ${balance.liabilityAccounts
          .map((account) => ({
            name: account.name,
            amount: Math.max(0, balance.balances.get(account.id) || 0),
          }))
          .filter((row) => row.amount)
          .map((row) => `<tr><td>${escapeHtml(row.name)}</td><td>${formatMoney(row.amount)}</td></tr>`)
          .join("")}
        <tr class="report-total"><td>负债合计</td><td>${formatMoney(balance.liabilityCents)}</td></tr>
        <tr class="report-total"><td>净资产</td><td class="${balance.netWorthCents >= 0 ? "amount-positive" : "amount-negative"}">${formatMoney(balance.netWorthCents)}</td></tr>
      </tbody>
    </table>
  `;
}

function renderSettings() {
  const openingEntry = state.entries.find((entry) => entry.kind === "opening");
  const openingValues = openingEntry ? openingEntryValues(openingEntry) : {};
  const pwa = getPWAState();

  root.innerHTML = `
    <div class="settings-grid">
      <section class="panel">
        <div class="panel-head"><div><h2>会计政策</h2><p>资本化门槛</p></div></div>
        <div class="panel-body">
          <form id="policy-form" class="form-grid">
            <label class="field field-full">
              <span>固定资产门槛（元）</span>
              <input class="input" name="threshold" type="number" min="0" step="100" value="${(state.settings.capitalizationThresholdCents / 100).toFixed(0)}" />
            </label>
            <div class="form-actions field-full">
              <button class="button button-primary" type="submit">保存</button>
            </div>
          </form>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><div><h2>自然语言模型</h2><p>兼容 OpenAI 接口</p></div><span class="tag ${aiConfigured(state.settings) ? "tag-green" : "tag-blue"}">${aiConfigured(state.settings) ? "已启用" : "规则解析"}</span></div>
        <div class="panel-body">
          <form id="ai-form" class="form-grid">
            <label class="checkbox-row field-full">
              <input name="aiEnabled" type="checkbox" ${state.settings.aiEnabled ? "checked" : ""} />
              <span>启用模型解析，失败时自动回退</span>
            </label>
            <label class="checkbox-row field-full">
              <input name="enableMultiTransaction" type="checkbox" ${state.settings.enableMultiTransaction !== false ? "checked" : ""} />
              <span>启用一句话生成多笔交易草稿</span>
            </label>
            <label class="field field-full">
              <span>接口地址</span>
              <input class="input" name="aiEndpoint" type="url" value="${escapeHtml(state.settings.aiEndpoint)}" />
            </label>
            <label class="field">
              <span>模型名称</span>
              <input class="input" name="aiModel" value="${escapeHtml(state.settings.aiModel)}" />
            </label>
            <label class="field">
              <span>API Key（可选）</span>
              <input class="input" name="aiApiKey" type="password" value="${escapeHtml(state.settings.aiApiKey)}" autocomplete="off" />
            </label>
            <div class="form-actions field-full">
              <button class="button button-primary" type="submit">保存</button>
            </div>
          </form>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><div><h2>期初余额</h2><p>${openingEntry ? "已设置" : "尚未设置"}</p></div><span class="tag ${openingEntry ? "tag-green" : "tag-amber"}">${openingEntry ? "已锁定" : "待设置"}</span></div>
        <div class="panel-body">
          <form id="opening-form" class="form-grid">
            ${openingField("cash", "现金", openingValues.cash, openingEntry)}
            ${openingField("bank", "银行卡", openingValues.bank, openingEntry)}
            ${openingField("wechat", "微信余额", openingValues.wechat, openingEntry)}
            ${openingField("alipay", "支付宝余额", openingValues.alipay, openingEntry)}
            ${openingField("money_fund", "货币基金", openingValues.money_fund, openingEntry)}
            ${openingField("investment_asset", "投资资产", openingValues.investment_asset, openingEntry)}
            ${openingField("credit_card", "信用卡待还", openingValues.credit_card, openingEntry)}
            ${openingField("loan", "长期借款", openingValues.loan, openingEntry)}
            ${openingField("other_payable", "其他应付款", openingValues.other_payable, openingEntry)}
            ${
              openingEntry
                ? ""
                : `<div class="form-actions field-full"><button class="button button-primary" type="submit">建立期初余额</button></div>`
            }
          </form>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><div><h2>数据</h2><p>${state.entries.length} 笔交易 · ${ACCOUNTS.length} 个科目</p></div></div>
        <div class="panel-body stack" style="gap:10px">
          ${
            loadFailure
              ? `<div class="warning-box">${escapeHtml(loadFailure)}。为防止覆盖原始数据，自动保存已暂停；请先导出原始恢复文件，或导入经过校验的有效备份。</div>`
              : ""
          }
          <button class="button button-ghost" id="settings-export" type="button">导出 JSON 备份</button>
          <button class="button button-ghost" id="settings-import-button" type="button">导入 JSON 备份</button>
          <input id="settings-import-file" class="hidden" type="file" accept=".json,application/json" />
          <button class="button button-ghost" id="settings-demo" type="button">载入示例账本</button>
          <button class="button button-danger" id="settings-reset" type="button">清空本地账本</button>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div><h2>应用与存储</h2><p>手机安装、离线缓存和本地数据保护</p></div>
          <span class="tag ${pwa.online ? "tag-green" : "tag-amber"}">${pwa.online ? "在线" : "离线可用"}</span>
        </div>
        <div class="panel-body stack" style="gap:10px">
          <div class="status-list">
            <div class="status-row"><span class="status-key">安装状态</span><span class="status-value">${pwa.installed ? "已安装" : pwa.installable ? "可以安装" : "浏览器菜单安装"}</span></div>
            <div class="status-row"><span class="status-key">本地存储估算</span><span class="status-value" id="storage-estimate">计算中</span></div>
          </div>
          <button class="button button-ghost" id="settings-install-app" type="button" ${pwa.installed ? "disabled" : ""}>${pwa.installed ? "已安装到桌面" : "安装到桌面"}</button>
          <p class="report-note">定期导出 JSON 备份。浏览器站点数据被清除后，本地账本无法由服务器恢复。</p>
        </div>
      </section>
    </div>
  `;

  document.querySelector("#policy-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    state.settings.capitalizationThresholdCents = yuanToCents(data.get("threshold"));
    persist("会计政策已保存");
    renderSettings();
  });

  document.querySelector("#ai-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    state.settings.aiEnabled = data.get("aiEnabled") === "on";
    state.settings.enableMultiTransaction = data.get("enableMultiTransaction") === "on";
    state.settings.aiEndpoint = String(data.get("aiEndpoint") || "").trim();
    state.settings.aiModel = String(data.get("aiModel") || "").trim();
    state.settings.aiApiKey = String(data.get("aiApiKey") || "").trim();
    persist("模型配置已保存");
    renderSettings();
  });

  const openingForm = document.querySelector("#opening-form");
  openingForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const balances = {};
    for (const accountId of [
      "cash",
      "bank",
      "wechat",
      "alipay",
      "money_fund",
      "investment_asset",
      "credit_card",
      "loan",
      "other_payable",
    ]) {
      balances[accountId] = yuanToCents(data.get(accountId));
    }
    try {
      postOpeningBalance(state, balances);
      persist("期初余额已建立");
      renderSettings();
    } catch (error) {
      showToast(error.message, "error");
    }
  });

  document.querySelector("#settings-export").addEventListener("click", () => {
    if (loadFailureRaw) {
      exportRawBackup(loadFailureRaw, "load-recovery");
    } else {
      exportState(state);
    }
  });
  document.querySelector("#settings-import-button").addEventListener("click", () => {
    document.querySelector("#settings-import-file").click();
  });
  document.querySelector("#settings-import-file").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      if (loadFailureRaw) {
        exportRawBackup(loadFailureRaw, "pre-import-recovery");
      } else {
        exportState(state);
      }
      const imported = await importState(file);
      state = imported;
      loadFailure = "";
      loadFailureRaw = "";
      persist("备份已导入");
      render();
    } catch (error) {
      showToast(`导入失败：${error.message}`, "error");
    }
  });
  document.querySelector("#settings-demo").addEventListener("click", loadDemoLedger);
  document.querySelector("#settings-reset").addEventListener("click", () => {
    if (!window.confirm("清空当前账本？请先确认已经导出备份。")) return;
    clearStoredState();
    state = createInitialState();
    loadFailure = "";
    loadFailureRaw = "";
    persist("账本已清空");
    render();
  });
  document.querySelector("#settings-install-app").addEventListener("click", async () => {
    const result = await promptPWAInstall();
    if (result.outcome === "unavailable") {
      showToast("请使用浏览器菜单中的“添加到主屏幕”或“安装应用”", "error");
      return;
    }
    if (result.outcome === "accepted") {
      showToast("安装请求已确认");
    }
  });
  updateStorageEstimate();
}

async function updateStorageEstimate() {
  const estimate = await getStorageEstimate();
  const element = document.querySelector("#storage-estimate");
  if (!element) return;
  element.textContent = estimate?.usage != null
    ? `${formatBytes(estimate.usage)}${estimate.quota ? ` / ${formatBytes(estimate.quota)}` : ""}`
    : "浏览器未提供";
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "未知";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

function openingEntryValues(entry) {
  const values = {};
  for (const line of entry.lines) {
    const account = accountById(line.accountId);
    if (!account || !["asset", "liability"].includes(account.type)) continue;
    values[line.accountId] =
      account.normal === "debit"
        ? Number(line.debit || 0) - Number(line.credit || 0)
        : Number(line.credit || 0) - Number(line.debit || 0);
  }
  return values;
}

function openingField(accountId, label, amountCents, disabled) {
  return `
    <label class="field">
      <span>${escapeHtml(label)}</span>
      <input class="input" name="${accountId}" type="number" min="0" step="0.01" value="${amountCents ? centsToYuan(amountCents) : ""}" ${disabled ? "disabled" : ""} />
    </label>
  `;
}

function bindDashboardEvents() {
  document.querySelector("#natural-form").addEventListener("submit", handleNaturalSubmit);
  document.querySelector("#structured-entry").addEventListener("click", openQuickEntry);
  document.querySelector("#dashboard-close").addEventListener("click", () => {
    closeMonth(monthKey(dashboardAnchor));
  });
  document.querySelector("[data-go-reports]")?.addEventListener("click", () => setPage("reports"));
  document.querySelector("[data-go-ledger]")?.addEventListener("click", () => setPage("ledger"));
  document.querySelectorAll("[data-view-entry]").forEach((button) => {
    button.addEventListener("click", () => openEntryDetail(button.dataset.viewEntry));
  });
  document.querySelectorAll("[data-add-asset]").forEach((button) => {
    button.addEventListener("click", () => openAssetEntry());
  });
  document.querySelectorAll("[data-add-prepaid]").forEach((button) => {
    button.addEventListener("click", () => openPrepaidEntry());
  });
  document.querySelectorAll("[data-close-month]").forEach((button) => {
    button.addEventListener("click", () => closeMonth(button.dataset.closeMonth));
  });
}

function bindEntryLinks() {
  document.querySelectorAll("[data-view-entry]").forEach((button) => {
    button.addEventListener("click", () => openEntryDetail(button.dataset.viewEntry));
  });
}

async function handleNaturalSubmit(event) {
  event.preventDefault();
  const input = document.querySelector("#natural-input");
  const submit = document.querySelector("#natural-submit");
  const text = input.value.trim();
  if (!text) {
    showToast("请输入一句话", "error");
    input.focus();
    return;
  }

  const originalLabel = submit.textContent;
  submit.disabled = true;
  submit.textContent = "解析中";
  let draft;
  let batchDrafts;
  let source = "nl";

  try {
    if (aiConfigured(state.settings)) {
      try {
        if (state.settings.enableMultiTransaction !== false) {
          batchDrafts = await parseBatchWithAI(text, state.settings);
          source = "batch-ai";
        } else {
          draft = await parseWithAI(text, state.settings);
          source = "ai";
        }
      } catch (error) {
        console.warn("AI parser failed, falling back to rules", error);
        batchDrafts = parseNaturalLanguageBatch(text, state.settings);
        source = "batch-nl";
        showToast("模型不可用，已使用规则解析", "error");
      }
    } else {
      if (state.settings.enableMultiTransaction !== false) {
        batchDrafts = parseNaturalLanguageBatch(text, state.settings);
        source = "batch-nl";
      } else {
        draft = parseNaturalLanguage(text, state.settings);
      }
    }
    input.value = "";
    if (batchDrafts?.length > 1) {
      openBatchDraftEditor(batchDrafts, source, text);
    } else {
      openDraftEditor(batchDrafts?.[0] || draft || parseNaturalLanguage(text, state.settings), source);
    }
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    submit.disabled = false;
    submit.textContent = originalLabel;
  }
}

function openQuickEntry() {
  openDraftEditor(createBlankDraft("expense"), "manual");
}

function openAssetEntry() {
  openDraftEditor(createBlankDraft("asset_purchase"), "manual");
}

function openPrepaidEntry() {
  openDraftEditor(createBlankDraft("prepaid_purchase"), "manual");
}

function createBlankDraft(type) {
  return {
    type,
    date: todayString(),
    amountCents: 0,
    description: "",
    expenseAccountId: "food",
    incomeAccountId: "salary_income",
    paymentAccountId: "bank",
    assetClass: "electronics",
    usefulLifeMonths: ASSET_CLASSES.electronics.defaultMonths,
    residualPercent: 0,
    prepaidType: "insurance",
    months: PREPAID_TYPES.insurance.defaultMonths,
    liabilityAccountId: "credit_card",
    interestCents: 0,
    fromAccountId: "bank",
    toAccountId: "money_fund",
    investmentName: "",
    tags: [],
    warnings: [],
    confidence: 1,
  };
}

function openDraftEditor(draft, source = "manual") {
  const warnings = Array.isArray(draft.warnings) ? draft.warnings.filter(Boolean) : [];
  const expenseAccountId = draft.expenseAccountId || "other_expense";
  const incomeAccountId = draft.incomeAccountId || "other_income";
  const paymentAccountId = draft.paymentAccountId || "bank";
  const assetClass = draft.assetClass || "electronics";
  const prepaidType = draft.prepaidType || "insurance";
  const liabilityAccountId = draft.liabilityAccountId || "credit_card";
  const amountYuan = draft.amountCents ? centsToYuan(draft.amountCents) : "";
  const interestYuan = draft.interestCents ? centsToYuan(draft.interestCents) : "";

  const typeOptions = [
    ["expense", "生活支出"],
    ["income", "收入"],
    ["transfer", "内部转账"],
    ["asset_purchase", "资产购置"],
    ["prepaid_purchase", "预付费用"],
    ["debt_payment", "债务偿还"],
  ];

  modalContent.innerHTML = `
    <div class="modal-inner">
      <div class="modal-head">
        <div>
          <h2>交易草稿</h2>
          <p>${source === "ai" ? "模型建议" : source === "nl" ? "规则解析建议" : "结构化录入"} · 确认后入账</p>
        </div>
        <button class="icon-button" id="modal-close" type="button" aria-label="关闭">×</button>
      </div>
      ${warnings.length ? `<div class="warning-box">${warnings.map(escapeHtml).join("<br />")}</div>` : ""}
      <form id="draft-form">
        <div class="form-grid">
          <label class="field">
            <span>日期</span>
            <input class="input" name="date" type="date" value="${escapeHtml(draft.date || todayString())}" required />
          </label>
          <label class="field">
            <span>交易类型</span>
            <select class="select" name="type">
              ${typeOptions.map(([value, label]) => `<option value="${value}" ${draft.type === value ? "selected" : ""}>${label}</option>`).join("")}
            </select>
          </label>
          <label class="field">
            <span id="amount-label">金额（元）</span>
            <input class="input" name="amount" type="number" min="0" step="0.01" value="${amountYuan}" required />
          </label>
          <label class="field type-field" data-types="debt_payment">
            <span>其中利息与手续费（元）</span>
            <input class="input" name="interest" type="number" min="0" step="0.01" value="${interestYuan}" />
          </label>
          <label class="field field-full">
            <span>事项</span>
            <input class="input" name="description" value="${escapeHtml(draft.description || "")}" placeholder="例如：午饭" required />
          </label>

          <label class="field type-field" data-types="expense">
            <span>费用科目</span>
            <select class="select" name="expenseAccount">${accountOptions(EXPENSE_ACCOUNTS, expenseAccountId)}</select>
          </label>
          <label class="field type-field" data-types="income">
            <span>收入科目</span>
            <select class="select" name="incomeAccount">${accountOptions(INCOME_ACCOUNTS, incomeAccountId)}</select>
          </label>
          <label class="field type-field" data-types="expense income asset_purchase prepaid_purchase debt_payment">
            <span>支付账户</span>
            <select class="select" name="paymentAccount" id="payment-account-select">
              ${paymentAccountOptions(paymentAccountId)}
            </select>
          </label>

          <label class="field type-field" data-types="asset_purchase">
            <span>资产类别</span>
            <select class="select" name="assetClass" id="asset-class-select">
              ${Object.entries(ASSET_CLASSES).map(([value, item]) => `<option value="${value}" ${assetClass === value ? "selected" : ""}>${item.label}</option>`).join("")}
            </select>
          </label>
          <label class="field type-field" data-types="asset_purchase">
            <span>使用月数</span>
            <input class="input" name="assetLife" type="number" min="1" step="1" value="${draft.usefulLifeMonths || ASSET_CLASSES[assetClass]?.defaultMonths || 36}" />
          </label>
          <label class="field type-field" data-types="asset_purchase">
            <span>预计残值（%）</span>
            <input class="input" name="assetResidual" type="number" min="0" max="95" step="1" value="${draft.residualPercent || 0}" />
          </label>

          <label class="field type-field" data-types="prepaid_purchase">
            <span>预付类别</span>
            <select class="select" name="prepaidType">
              ${Object.entries(PREPAID_TYPES).map(([value, item]) => `<option value="${value}" ${prepaidType === value ? "selected" : ""}>${item.label}</option>`).join("")}
            </select>
          </label>
          <label class="field type-field" data-types="prepaid_purchase">
            <span>受益月数</span>
            <input class="input" name="prepaidMonths" type="number" min="1" step="1" value="${draft.months || PREPAID_TYPES[prepaidType]?.defaultMonths || 12}" />
          </label>

          <label class="field type-field" data-types="debt_payment">
            <span>负债科目</span>
            <select class="select" name="liabilityAccount">
              ${accountOptions(LIABILITY_ACCOUNTS, liabilityAccountId)}
            </select>
          </label>
          <label class="field type-field" data-types="transfer">
            <span>转出账户</span>
            <select class="select" name="fromAccount">${cashAccountOptions(draft.fromAccountId || "bank")}</select>
          </label>
          <label class="field type-field" data-types="transfer">
            <span>转入账户</span>
            <select class="select" name="toAccount" id="transfer-target-select">${transferTargetAccountOptions(draft.toAccountId || "money_fund")}</select>
          </label>
          <label class="field type-field transfer-investment-field hidden" data-types="transfer">
            <span>投资名称</span>
            <input class="input" name="investmentName" value="${escapeHtml(draft.investmentName || "")}" placeholder="例如：沪深300指数基金" />
          </label>
          <label class="checkbox-row field-full">
            <input name="oneOff" type="checkbox" ${draft.tags?.includes("一次性") ? "checked" : ""} />
            <span>标记为一次性支出</span>
          </label>
        </div>

        <div class="journal-preview">
          <h3>预计分录</h3>
          <div id="journal-preview-body"></div>
        </div>

        <div class="form-actions">
          <button class="button button-ghost" id="draft-cancel" type="button">取消</button>
          <button class="button button-primary" type="submit">确认入账</button>
        </div>
      </form>
    </div>
  `;

  const form = document.querySelector("#draft-form");
  updateDraftVisibility(form);
  updateJournalPreview(form);

  document.querySelector("#modal-close").addEventListener("click", closeModal);
  document.querySelector("#draft-cancel").addEventListener("click", closeModal);
  form.querySelector("[name='type']").addEventListener("change", () => {
    updateDraftVisibility(form);
    updateJournalPreview(form);
  });
  form.querySelector("#asset-class-select").addEventListener("change", (event) => {
    const definition = ASSET_CLASSES[event.target.value];
    form.querySelector("[name='assetLife']").value = definition.defaultMonths;
    form.querySelector("[name='assetResidual']").value = definition.defaultResidualPercent || 0;
    updateJournalPreview(form);
  });
  form.querySelector("#transfer-target-select").addEventListener("change", () => {
    updateTransferInvestmentField(form);
  });
  updateTransferInvestmentField(form);
  form.addEventListener("input", () => updateJournalPreview(form));
  form.addEventListener("change", () => updateJournalPreview(form));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      commitDraft(form, source);
    } catch (error) {
      showToast(error.message, "error");
    }
  });

  modal.showModal();
}

function openBatchDraftEditor(drafts, source, rawText) {
  const normalizedDrafts = drafts.map((draft) => ({
    type: "expense",
    date: todayString(),
    amountCents: 0,
    description: "",
    expenseAccountId: "other_expense",
    incomeAccountId: "other_income",
    paymentAccountId: "bank",
    assetClass: "electronics",
    usefulLifeMonths: ASSET_CLASSES.electronics.defaultMonths,
    residualPercent: 0,
    prepaidType: "insurance",
    months: PREPAID_TYPES.insurance.defaultMonths,
    liabilityAccountId: "credit_card",
    interestCents: 0,
    fromAccountId: "bank",
    toAccountId: "money_fund",
    investmentName: "",
    tags: [],
    warnings: [],
    ...draft,
    selected: draft.selected !== false,
    validationErrors: Array.isArray(draft.validationErrors) ? draft.validationErrors : [],
  }));
  const typeOptions = [
    ["expense", "生活支出"],
    ["income", "收入"],
    ["transfer", "内部转账"],
    ["asset_purchase", "资产购置"],
    ["prepaid_purchase", "预付费用"],
    ["debt_payment", "债务偿还"],
  ];

  modalContent.innerHTML = `
    <div class="modal-inner batch-modal">
      <div class="modal-head">
        <div>
          <h2>批量交易草稿</h2>
          <p>${source === "batch-ai" ? "模型建议" : "规则解析建议"} · ${normalizedDrafts.length} 笔 · 确认后原子入账</p>
        </div>
        <button class="icon-button" id="modal-close" type="button" aria-label="关闭">×</button>
      </div>
      <div class="batch-raw-text">${escapeHtml(rawText)}</div>
      <div class="batch-draft-list">
        ${normalizedDrafts
          .map((draft, index) => {
            const rowId = `batch-draft-${index}`;
            return `
              <article class="batch-draft" id="${rowId}" data-index="${index}">
                <div class="batch-draft-head">
                  <label class="checkbox-row">
                    <input class="batch-selected" type="checkbox" ${draft.selected ? "checked" : ""} />
                    <strong>草稿 ${index + 1}</strong>
                  </label>
                  <span class="batch-confidence">置信度 ${Math.round(Number(draft.confidence || 0) * 100)}%</span>
                </div>
                ${draft.warnings?.length ? `<div class="warning-box">${draft.warnings.map(escapeHtml).join("<br />")}</div>` : ""}
                <div class="batch-field-grid">
                  <label class="field"><span>日期</span><input class="input" name="date" type="date" value="${escapeHtml(draft.date)}" required /></label>
                  <label class="field"><span>类型</span><select class="select" name="type">${typeOptions.map(([value, label]) => `<option value="${value}" ${draft.type === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>
                  <label class="field"><span>金额（元）</span><input class="input" name="amount" type="number" min="0" step="0.01" value="${draft.amountCents ? centsToYuan(draft.amountCents) : ""}" required /></label>
                  <label class="field field-full"><span>事项</span><input class="input" name="description" value="${escapeHtml(draft.description || "")}" required /></label>

                  <label class="field batch-type-field" data-types="expense"><span>费用科目</span><select class="select" name="expenseAccount">${accountOptions(EXPENSE_ACCOUNTS, draft.expenseAccountId)}</select></label>
                  <label class="field batch-type-field" data-types="income"><span>收入科目</span><select class="select" name="incomeAccount">${accountOptions(INCOME_ACCOUNTS, draft.incomeAccountId)}</select></label>
                  <label class="field batch-type-field" data-types="expense income asset_purchase prepaid_purchase debt_payment"><span>支付账户</span><select class="select" name="paymentAccount">${paymentAccountOptions(draft.paymentAccountId)}</select></label>

                  <label class="field batch-type-field" data-types="transfer"><span>转出账户</span><select class="select" name="fromAccount">${cashAccountOptions(draft.fromAccountId)}</select></label>
                  <label class="field batch-type-field" data-types="transfer"><span>转入账户</span><select class="select batch-transfer-target" name="toAccount">${transferTargetAccountOptions(draft.toAccountId)}</select></label>
                  <label class="field batch-type-field batch-investment-field" data-types="transfer"><span>投资名称</span><input class="input" name="investmentName" value="${escapeHtml(draft.investmentName || "")}" /></label>

                  <label class="field batch-type-field" data-types="asset_purchase"><span>资产类别</span><select class="select" name="assetClass">${Object.entries(ASSET_CLASSES).map(([value, item]) => `<option value="${value}" ${draft.assetClass === value ? "selected" : ""}>${item.label}</option>`).join("")}</select></label>
                  <label class="field batch-type-field" data-types="asset_purchase"><span>使用月数</span><input class="input" name="assetLife" type="number" min="1" value="${draft.usefulLifeMonths || ASSET_CLASSES.electronics.defaultMonths}" /></label>
                  <label class="field batch-type-field" data-types="asset_purchase"><span>预计残值（%）</span><input class="input" name="assetResidual" type="number" min="0" max="95" value="${draft.residualPercent || 0}" /></label>

                  <label class="field batch-type-field" data-types="prepaid_purchase"><span>预付类别</span><select class="select" name="prepaidType">${Object.entries(PREPAID_TYPES).map(([value, item]) => `<option value="${value}" ${draft.prepaidType === value ? "selected" : ""}>${item.label}</option>`).join("")}</select></label>
                  <label class="field batch-type-field" data-types="prepaid_purchase"><span>受益月数</span><input class="input" name="prepaidMonths" type="number" min="1" value="${draft.months || 12}" /></label>

                  <label class="field batch-type-field" data-types="debt_payment"><span>负债科目</span><select class="select" name="liabilityAccount">${accountOptions(LIABILITY_ACCOUNTS, draft.liabilityAccountId)}</select></label>
                  <label class="field batch-type-field" data-types="debt_payment"><span>利息（元）</span><input class="input" name="interest" type="number" min="0" value="${centsToYuan(draft.interestCents || 0)}" /></label>
                </div>
                <div class="batch-entry-preview"></div>
              </article>
            `;
          })
          .join("")}
      </div>
      <div class="batch-summary" id="batch-summary"></div>
      <div class="form-actions batch-actions">
        <button class="button button-ghost" id="batch-cancel" type="button">取消全部</button>
        <button class="button button-ghost" id="batch-confirm-selected" type="button">确认选中</button>
        <button class="button button-primary" id="batch-confirm-all" type="button">全部确认</button>
      </div>
    </div>
  `;

  bindModalClose();
  document.querySelector("#batch-cancel").addEventListener("click", closeModal);
  document.querySelectorAll(".batch-draft").forEach((row) => {
    updateBatchRowVisibility(row);
    row.querySelector("[name='type']").addEventListener("change", () => {
      updateBatchRowVisibility(row);
      updateBatchSummary();
    });
    row.querySelector(".batch-transfer-target").addEventListener("change", () => {
      updateBatchRowVisibility(row);
      updateBatchSummary();
    });
    row.querySelectorAll("input, select").forEach((input) => {
      input.addEventListener("input", updateBatchSummary);
      input.addEventListener("change", updateBatchSummary);
    });
  });
  document.querySelector("#batch-confirm-selected").addEventListener("click", () => {
    commitBatchDraftEditor(source);
  });
  document.querySelector("#batch-confirm-all").addEventListener("click", () => {
    document.querySelectorAll(".batch-selected").forEach((input) => {
      input.checked = true;
    });
    updateBatchSummary();
    commitBatchDraftEditor(source);
  });
  updateBatchSummary();
  modal.classList.add("modal-wide");
  modal.showModal();
}

function updateBatchRowVisibility(row) {
  const type = row.querySelector("[name='type']").value;
  row.querySelectorAll(".batch-type-field").forEach((field) => {
    field.classList.toggle("hidden", !field.dataset.types.split(" ").includes(type));
  });
  const target = row.querySelector(".batch-transfer-target")?.value;
  row
    .querySelector(".batch-investment-field")
    ?.classList.toggle("hidden", type !== "transfer" || target !== "investment_asset");
}

function batchValue(row, name) {
  return row.querySelector(`[name='${name}']`)?.value || "";
}

function batchDraftFromRow(row) {
  const type = batchValue(row, "type");
  let paymentAccountId = batchValue(row, "paymentAccount");
  if (["income", "debt_payment"].includes(type) && paymentAccountId === "credit_card") {
    paymentAccountId = "bank";
  }
  return {
    type,
    date: batchValue(row, "date"),
    amountCents: yuanToCents(batchValue(row, "amount")),
    description: batchValue(row, "description"),
    expenseAccountId: batchValue(row, "expenseAccount") || "other_expense",
    incomeAccountId: batchValue(row, "incomeAccount") || "other_income",
    paymentAccountId: paymentAccountId || "bank",
    assetClass: batchValue(row, "assetClass") || "electronics",
    usefulLifeMonths: Number(batchValue(row, "assetLife")) || ASSET_CLASSES.electronics.defaultMonths,
    residualPercent: Number(batchValue(row, "assetResidual")) || 0,
    prepaidType: batchValue(row, "prepaidType") || "service",
    months: Number(batchValue(row, "prepaidMonths")) || 12,
    liabilityAccountId: batchValue(row, "liabilityAccount") || "credit_card",
    interestCents: yuanToCents(batchValue(row, "interest")),
    fromAccountId: batchValue(row, "fromAccount") || "bank",
    toAccountId: batchValue(row, "toAccount") || "money_fund",
    investmentName: batchValue(row, "investmentName"),
    tags: [],
  };
}

function draftPreviewFromDraft(draft) {
  const amount = draft.amountCents;
  if (!amount) return [];
  if (draft.type === "expense") {
    return [
      { accountId: draft.expenseAccountId, debit: amount, credit: 0 },
      { accountId: draft.paymentAccountId, debit: 0, credit: amount },
    ];
  }
  if (draft.type === "income") {
    return [
      { accountId: draft.paymentAccountId, debit: amount, credit: 0 },
      { accountId: draft.incomeAccountId, debit: 0, credit: amount },
    ];
  }
  if (draft.type === "transfer") {
    return [
      { accountId: draft.toAccountId, debit: amount, credit: 0 },
      { accountId: draft.fromAccountId, debit: 0, credit: amount },
    ];
  }
  if (draft.type === "asset_purchase") {
    return [
      {
        accountId: (ASSET_CLASSES[draft.assetClass] || ASSET_CLASSES.other).accountId,
        debit: amount,
        credit: 0,
      },
      { accountId: draft.paymentAccountId, debit: 0, credit: amount },
    ];
  }
  if (draft.type === "prepaid_purchase") {
    return [
      {
        accountId: (PREPAID_TYPES[draft.prepaidType] || PREPAID_TYPES.service).assetAccountId,
        debit: amount,
        credit: 0,
      },
      { accountId: draft.paymentAccountId, debit: 0, credit: amount },
    ];
  }
  if (draft.type === "debt_payment") {
    const lines = [
      { accountId: draft.liabilityAccountId, debit: amount, credit: 0 },
      {
        accountId: draft.paymentAccountId,
        debit: 0,
        credit: amount + (draft.interestCents || 0),
      },
    ];
    if (draft.interestCents) {
      lines.push({ accountId: "interest_expense", debit: draft.interestCents, credit: 0 });
    }
    return lines;
  }
  return [];
}

function updateBatchSummary() {
  const rows = [...document.querySelectorAll(".batch-draft")];
  let selectedCount = 0;
  let debitTotal = 0;
  let incomeTotal = 0;
  let expenseTotal = 0;
  let assetTotal = 0;
  let transferTotal = 0;
  let invalidCount = 0;

  rows.forEach((row) => {
    const selected = row.querySelector(".batch-selected").checked;
    const draft = batchDraftFromRow(row);
    const lines = draftPreviewFromDraft(draft);
    const errors = [];
    if (!draft.date) errors.push("请选择日期");
    if (!draft.amountCents || draft.amountCents <= 0) errors.push("金额必须大于零");
    if (!draft.description.trim()) errors.push("请填写事项");
    if (!lines.length) errors.push("无法生成分录");
    if (lines.length) {
      const debit = lines.reduce((sum, line) => sum + line.debit, 0);
      const credit = lines.reduce((sum, line) => sum + line.credit, 0);
      if (debit !== credit) errors.push("借贷不平衡");
    }
    row.classList.toggle("invalid", selected && errors.length > 0);
    row.querySelector(".batch-entry-preview").innerHTML = errors.length
      ? `<span class="amount-negative">${errors.map(escapeHtml).join("；")}</span>`
      : lines
          .map(
            (line) =>
              `<span>${escapeHtml(accountName(line.accountId))}　借 ${line.debit ? formatMoney(line.debit) : "-"}　贷 ${line.credit ? formatMoney(line.credit) : "-"}</span>`,
          )
          .join("");
    if (!selected) return;
    selectedCount += 1;
    if (errors.length) {
      invalidCount += 1;
      return;
    }
    debitTotal += lines.reduce((sum, line) => sum + line.debit, 0);
    if (draft.type === "income") incomeTotal += draft.amountCents;
    if (draft.type === "expense" || draft.type === "debt_payment") expenseTotal += draft.amountCents;
    if (draft.type === "asset_purchase" || draft.type === "prepaid_purchase") assetTotal += draft.amountCents;
    if (draft.type === "transfer") transferTotal += draft.amountCents;
  });

  const summary = document.querySelector("#batch-summary");
  if (!summary) return;
  summary.innerHTML = `
    <div><span>已选草稿</span><strong>${selectedCount} 笔</strong></div>
    <div><span>借方合计</span><strong>${formatMoney(debitTotal)}</strong></div>
    <div><span>收入合计</span><strong>${formatMoney(incomeTotal)}</strong></div>
    <div><span>费用合计</span><strong>${formatMoney(expenseTotal)}</strong></div>
    <div><span>资产与预付</span><strong>${formatMoney(assetTotal)}</strong></div>
    <div><span>转账合计</span><strong>${formatMoney(transferTotal)}</strong></div>
    ${invalidCount ? `<div class="amount-negative"><span>需要修正</span><strong>${invalidCount} 笔</strong></div>` : ""}
  `;
}

function commitBatchDraftEditor(source) {
  const rows = [...document.querySelectorAll(".batch-draft")];
  const selectedRows = rows.filter((row) => row.querySelector(".batch-selected").checked);
  if (!selectedRows.length) {
    showToast("请至少选择一笔草稿", "error");
    return;
  }
  const drafts = selectedRows.map(batchDraftFromRow);
  const invalid = drafts.find(
    (draft) => !draft.amountCents || draft.amountCents <= 0 || !draft.description.trim(),
  );
  if (invalid) {
    showToast("选中的草稿仍有错误，请修正后再提交", "error");
    updateBatchSummary();
    return;
  }

  try {
    const result = commitDraftBatch(state, drafts, source);
    state = result.nextState;
    persist(`已原子入账 ${drafts.length} 笔交易`);
    closeModal();
    render();
  } catch (error) {
    showToast(error.message, "error");
    updateBatchSummary();
  }
}

function updateDraftVisibility(form) {
  const type = form.elements.type.value;
  form.querySelectorAll(".type-field").forEach((field) => {
    field.classList.toggle("hidden", !field.dataset.types.split(" ").includes(type));
  });

  const amountLabel = form.querySelector("#amount-label");
  if (type === "debt_payment") amountLabel.textContent = "偿还本金（元）";
  else if (type === "asset_purchase") amountLabel.textContent = "资产原值（元）";
  else if (type === "prepaid_purchase") amountLabel.textContent = "预付金额（元）";
  else amountLabel.textContent = "金额（元）";

  const paymentSelect = form.querySelector("#payment-account-select");
  if (paymentSelect) {
    const current = paymentSelect.value;
    paymentSelect.innerHTML =
      type === "debt_payment" || type === "income"
        ? cashAccountOptions(current)
        : paymentAccountOptions(current);
  }
  updateTransferInvestmentField(form);
}

function updateTransferInvestmentField(form) {
  const type = form.elements.type?.value;
  const target = form.querySelector("#transfer-target-select")?.value;
  const field = form.querySelector(".transfer-investment-field");
  field?.classList.toggle("hidden", type !== "transfer" || target !== "investment_asset");
}

function updateJournalPreview(form) {
  const lines = draftPreviewLines(form);
  const body = form.querySelector("#journal-preview-body");
  if (!lines.length) {
    body.innerHTML = `<span class="muted small">填写金额后显示分录。</span>`;
    return;
  }
  const totalDebit = lines.reduce((sum, line) => sum + line.debit, 0);
  const totalCredit = lines.reduce((sum, line) => sum + line.credit, 0);
  body.innerHTML = `
    <table class="journal-lines">
      <thead><tr><th>科目</th><th>借方</th><th>贷方</th></tr></thead>
      <tbody>
        ${lines
          .map(
            (line) => `
              <tr>
                <td>${escapeHtml(accountName(line.accountId))}</td>
                <td>${line.debit ? formatMoney(line.debit) : ""}</td>
                <td>${line.credit ? formatMoney(line.credit) : ""}</td>
              </tr>
            `,
          )
          .join("")}
        <tr>
          <td>合计</td>
          <td>${formatMoney(totalDebit)}</td>
          <td>${formatMoney(totalCredit)}</td>
        </tr>
      </tbody>
    </table>
    <p class="report-note ${totalDebit === totalCredit ? "" : "amount-negative"}">${totalDebit === totalCredit ? "借贷平衡" : "借贷不平衡，请检查金额。"}</p>
  `;
}

function draftPreviewLines(form) {
  const data = new FormData(form);
  const type = data.get("type");
  const amount = yuanToCents(data.get("amount"));
  if (!amount) return [];

  if (type === "expense") {
    return [
      { accountId: String(data.get("expenseAccount")), debit: amount, credit: 0 },
      { accountId: String(data.get("paymentAccount")), debit: 0, credit: amount },
    ];
  }
  if (type === "income") {
    return [
      { accountId: String(data.get("paymentAccount")), debit: amount, credit: 0 },
      { accountId: String(data.get("incomeAccount")), debit: 0, credit: amount },
    ];
  }
  if (type === "transfer") {
    return [
      { accountId: String(data.get("toAccount")), debit: amount, credit: 0 },
      { accountId: String(data.get("fromAccount")), debit: 0, credit: amount },
    ];
  }
  if (type === "asset_purchase") {
    const definition = ASSET_CLASSES[String(data.get("assetClass"))] || ASSET_CLASSES.other;
    return [
      { accountId: definition.accountId, debit: amount, credit: 0 },
      { accountId: String(data.get("paymentAccount")), debit: 0, credit: amount },
    ];
  }
  if (type === "prepaid_purchase") {
    const definition = PREPAID_TYPES[String(data.get("prepaidType"))] || PREPAID_TYPES.service;
    return [
      { accountId: definition.assetAccountId, debit: amount, credit: 0 },
      { accountId: String(data.get("paymentAccount")), debit: 0, credit: amount },
    ];
  }
  if (type === "debt_payment") {
    const interest = yuanToCents(data.get("interest"));
    const lines = [
      { accountId: String(data.get("liabilityAccount")), debit: amount, credit: 0 },
      { accountId: String(data.get("paymentAccount")), debit: 0, credit: amount + interest },
    ];
    if (interest) {
      lines.push({ accountId: "interest_expense", debit: interest, credit: 0 });
    }
    return lines;
  }
  return [];
}

function commitDraft(form, source) {
  const data = new FormData(form);
  const amountCents = yuanToCents(data.get("amount"));
  if (!amountCents) throw new Error("金额必须大于零");

  const type = data.get("type");
  const tags = data.get("oneOff") === "on" ? ["一次性"] : [];
  const entrySource = source === "ai" ? "ai" : source === "nl" ? "nl" : "manual";
  postDraft(state, {
    type,
    date: String(data.get("date")),
    amountCents,
    description: String(data.get("description") || "").trim() || "未命名交易",
    expenseAccountId: String(data.get("expenseAccount") || "other_expense"),
    incomeAccountId: String(data.get("incomeAccount") || "other_income"),
    paymentAccountId: String(data.get("paymentAccount") || "bank"),
    assetClass: String(data.get("assetClass") || "electronics"),
    usefulLifeMonths: Number(data.get("assetLife")),
    residualPercent: Number(data.get("assetResidual") || 0),
    prepaidType: String(data.get("prepaidType") || "service"),
    months: Number(data.get("prepaidMonths")),
    liabilityAccountId: String(data.get("liabilityAccount") || "credit_card"),
    interestCents: yuanToCents(data.get("interest")),
    fromAccountId: String(data.get("fromAccount") || "bank"),
    toAccountId: String(data.get("toAccount") || "money_fund"),
    investmentName: String(data.get("investmentName") || ""),
    tags,
  }, entrySource);

  persist("交易已入账");
  closeModal();
  render();
}

function accountOptions(accounts, selected) {
  return accounts
    .map(
      (account) =>
        `<option value="${account.id}" ${account.id === selected ? "selected" : ""}>${account.code} · ${escapeHtml(account.name)}</option>`,
    )
    .join("");
}

function paymentAccountOptions(selected) {
  return PAYMENT_ACCOUNTS.map(
    (account) =>
      `<option value="${account.id}" ${account.id === selected ? "selected" : ""}>${escapeHtml(account.name)}</option>`,
  ).join("");
}

function cashAccountOptions(selected) {
  const cashAccounts = ACCOUNTS.filter((account) => CASH_ACCOUNT_IDS.has(account.id));
  return accountOptions(cashAccounts, selected);
}

function transferTargetAccountOptions(selected) {
  return TRANSFER_TARGET_ACCOUNTS.map(
    (account) =>
      `<option value="${account.id}" ${account.id === selected ? "selected" : ""}>${escapeHtml(account.name)}</option>`,
  ).join("");
}

function openEntryDetail(entryId) {
  const entry = state.entries.find((item) => item.id === entryId);
  if (!entry) return;
  const canReverse =
    entry.kind !== "reversal" &&
    !entry.reversedBy &&
    !entry.metadata?.assetId &&
    !entry.metadata?.prepaidId;

  modalContent.innerHTML = `
    <div class="modal-inner">
      <div class="modal-head">
        <div><h2>${escapeHtml(entry.description)}</h2><p>${formatDate(entry.date)} · ${escapeHtml(entryKindLabels[entry.kind] || entry.kind)}</p></div>
        <button class="icon-button" id="modal-close" type="button" aria-label="关闭">×</button>
      </div>
      <div class="entry-detail-grid">
        <div><span>金额</span><strong>${formatMoney(entry.metadata?.amountCents || 0)}</strong></div>
        <div><span>现金流分类</span><strong>${escapeHtml(cashFlowLabels[entry.cashFlowCategory] || entry.cashFlowCategory)}</strong></div>
        <div><span>来源</span><strong>${escapeHtml(entry.source)}</strong></div>
      </div>
      <table class="journal-lines">
        <thead><tr><th>科目</th><th>借方</th><th>贷方</th></tr></thead>
        <tbody>
          ${entry.lines
            .map(
              (line) => `
                <tr>
                  <td>${escapeHtml(accountName(line.accountId))}</td>
                  <td>${line.debit ? formatMoney(line.debit) : ""}</td>
                  <td>${line.credit ? formatMoney(line.credit) : ""}</td>
                </tr>
              `,
            )
            .join("")}
        </tbody>
      </table>
      <div class="form-actions">
        ${entry.reversedBy ? `<span class="tag tag-red">已冲销</span>` : ""}
        <button class="button ${canReverse ? "button-danger" : "button-ghost"}" id="reverse-entry" type="button" ${canReverse ? "" : "disabled"}>冲销这笔交易</button>
        <button class="button button-primary" id="detail-close" type="button">关闭</button>
      </div>
    </div>
  `;
  document.querySelector("#modal-close").addEventListener("click", closeModal);
  document.querySelector("#detail-close").addEventListener("click", closeModal);
  document.querySelector("#reverse-entry").addEventListener("click", () => {
    if (!window.confirm("生成一笔反向分录冲销该交易？")) return;
    try {
      reverseEntry(state, entry.id);
      persist("交易已冲销");
      closeModal();
      render();
    } catch (error) {
      showToast(error.message, "error");
    }
  });
  modal.showModal();
}

function closeMonth(targetMonthKey) {
  try {
    closeMonthWithSnapshot(state, targetMonthKey);
    persist(`${targetMonthKey} 已月结、生成快照并锁定`);
    render();
  } catch (error) {
    showToast(error.message, "error");
  }
}

function bindModalClose() {
  document.querySelector("#modal-close")?.addEventListener("click", closeModal);
}

function closeModal() {
  modal.classList.remove("modal-wide");
  if (modal.open) modal.close();
}

function entryAmountClass(entry) {
  if (entry.kind === "income") return "amount-positive";
  if (["expense", "asset_purchase", "prepaid_purchase", "debt_payment"].includes(entry.kind)) {
    return "amount-negative";
  }
  if (entry.kind === "reversal") return "amount-neutral";
  return "amount-neutral";
}

function exportEntriesCsv(start, end) {
  const entries = state.entries
    .filter((entry) => entry.date >= start && entry.date <= end)
    .sort((a, b) => `${a.date}${a.createdAt}`.localeCompare(`${b.date}${b.createdAt}`));
  const rows = [
    ["日期", "事项", "类型", "借方科目", "借方金额", "贷方科目", "贷方金额", "现金流", "标签", "来源"],
  ];
  for (const entry of entries) {
    const debitLines = entry.lines.filter((line) => line.debit);
    const creditLines = entry.lines.filter((line) => line.credit);
    const count = Math.max(debitLines.length, creditLines.length);
    for (let index = 0; index < count; index += 1) {
      const debit = debitLines[index];
      const credit = creditLines[index];
      rows.push([
        entry.date,
        entry.description,
        entryKindLabels[entry.kind] || entry.kind,
        debit ? accountName(debit.accountId) : "",
        debit ? centsToYuan(debit.debit) : "",
        credit ? accountName(credit.accountId) : "",
        credit ? centsToYuan(credit.credit) : "",
        cashFlowLabels[entry.cashFlowCategory] || entry.cashFlowCategory,
        (entry.tags || []).join("|"),
        entry.source,
      ]);
    }
  }
  const csv = rows.map((row) => row.map(csvEscape).join(",")).join("\r\n");
  downloadText(`family-ledger-${start}-${end}.csv`, `\ufeff${csv}`, "text/csv;charset=utf-8");
}

function csvEscape(value) {
  const text = String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

function downloadText(filename, text, type = "application/json") {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function loadDemoLedger() {
  if (loadFailure) {
    showToast("本地账本加载失败，请先导出恢复文件或导入有效备份", "error");
    return;
  }
  if (state.entries.length && !window.confirm("载入示例会替换当前账本，是否继续？")) return;
  const demo = createInitialState();
  const now = new Date();
  const currentMonthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  const previousMonthStart = addMonths(currentMonthStart, -1);

  postOpeningBalance(demo, {
    cash: 100000,
    bank: 5000000,
    wechat: 150000,
    credit_card: 120000,
  });
  postIncome(demo, {
    date: currentMonthStart,
    amountCents: 1800000,
    description: "工资到账",
    incomeAccountId: "salary_income",
    paymentAccountId: "bank",
    source: "manual",
  });
  postExpense(demo, {
    date: currentMonthStart,
    amountCents: 3500,
    description: "午饭",
    expenseAccountId: "food",
    paymentAccountId: "wechat",
    source: "manual",
  });
  postExpense(demo, {
    date: currentMonthStart,
    amountCents: 46500,
    description: "日用品采购",
    expenseAccountId: "daily_goods",
    paymentAccountId: "alipay",
    source: "manual",
  });
  postExpense(demo, {
    date: currentMonthStart,
    amountCents: 450000,
    description: "周末旅行",
    expenseAccountId: "travel",
    paymentAccountId: "bank",
    tags: ["一次性"],
    source: "manual",
  });
  postAssetPurchase(demo, {
    date: previousMonthStart,
    amountCents: 1200000,
    description: "工作电脑",
    assetClass: "electronics",
    paymentAccountId: "bank",
    usefulLifeMonths: 36,
    residualPercent: 0,
    source: "manual",
  });
  postPrepaidPurchase(demo, {
    date: previousMonthStart,
    amountCents: 1200000,
    description: "年度医疗保险",
    prepaidType: "insurance",
    paymentAccountId: "bank",
    months: 12,
    source: "manual",
  });
  postDebtPayment(demo, {
    date: currentMonthStart,
    principalCents: 50000,
    description: "偿还信用卡",
    liabilityAccountId: "credit_card",
    paymentAccountId: "bank",
    source: "manual",
  });
  postPeriodAdjustments(demo, monthKey(previousMonthStart));
  postPeriodAdjustments(demo, monthKey(currentMonthStart));
  state = demo;
  persist("示例账本已载入");
  render();
}

document.querySelectorAll("[data-page]").forEach((button) => {
  button.addEventListener("click", () => setPage(button.dataset.page));
});

document.querySelector("#button-quick-entry").addEventListener("click", openQuickEntry);
document.querySelector("#button-backup").addEventListener("click", () => exportState(state));

modal.addEventListener("click", (event) => {
  if (event.target === modal) closeModal();
});
modal.addEventListener("close", () => modal.classList.remove("modal-wide"));

setPage("dashboard");
if (loadFailure) {
  showToast("本地账本加载失败，已暂停自动保存。请到设置页导出恢复文件或导入有效备份。", "error");
}

initPWA({
  installAvailable() {
    if (activePage === "settings") renderSettings();
  },
  installed() {
    showToast("家账已安装到桌面");
    if (activePage === "settings") renderSettings();
  },
  updateAvailable() {
    showToast("家账有新版本，刷新页面后生效");
  },
  connection(online) {
    showToast(online ? "网络已恢复" : "当前处于离线状态，规则解析仍可用", online ? "success" : "error");
  },
  error(error) {
    console.warn("PWA setup failed", error);
  },
}).catch((error) => console.warn("PWA initialization failed", error));
