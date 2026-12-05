# 家庭管理总账 V2 升级实施说明

> 目标读者：接手升级工作的 Codex 或开发者。  
> 当前代码目录：`outputs/family-ledger`。  
> 本文档描述第二版需要新增、修改和验证的全部功能。  
> 实施时必须以现有第一版为基线，不得推翻已经验证过的复式记账、自然语言草稿确认和报表派生逻辑。

---

## 1. 第二版目标

第二版需要把当前“可用的家庭总账原型”升级成一套更接近长期实际使用的家庭管理会计系统。

本版本必须实现以下八项功能：

1. 一句话生成多笔交易草稿；
2. PWA 安装到手机桌面；
3. 设立专项储备卡片；
4. 所有者权益完整拆分；
5. 资产出售、报废与减值；
6. 借款卡片与还款计划；
7. 报表快照和净资产变动桥；
8. 在“内部转账”交易类型中增加投资资产目标账户。

第二版仍然保持以下产品定位：

- 单用户、本地优先；
- 浏览器端运行；
- 不依赖收费模型；
- 模型只生成草稿，不能直接写账；
- 日记账是唯一事实来源；
- 利润表、现金流量表、资产负债表全部从日记账和辅助账派生；
- 金额全部使用整数“分”，禁止使用浮点数保存金额；
- 已入账分录不可直接覆盖，更正通过冲销或反向分录完成。

---

## 2. 当前第一版基线

### 2.1 当前主要文件

| 文件 | 当前职责 |
|---|---|
| `index.html` | 应用外壳、侧边栏、顶部栏、弹窗容器 |
| `styles.css` | 桌面和移动端样式 |
| `app.js` | 页面渲染、导航、草稿编辑器、设置页、事件处理 |
| `js/accounts.js` | 科目表、费用关键词、资产类别、预付类别 |
| `js/store.js` | `localStorage` 持久化、导入导出、审计日志 |
| `js/money.js` | 金额转换、日期和月份工具 |
| `js/ledger.js` | 借贷分录、支出、收入、转账、资产、预付、折旧、摊销、冲销 |
| `js/parser.js` | 本地规则自然语言解析、AI 结果归一化 |
| `js/ai.js` | OpenAI 兼容接口调用 |
| `js/reports.js` | 利润表、现金流量表、资产负债表、期间范围、趋势 |
| `scripts/dev-server.js` | 零依赖静态开发服务器 |
| `test/ledger.test.js` | 账务内核测试 |

### 2.2 当前状态结构

当前 `localStorage` 键名：

```text
family-ledger-v1
```

当前状态大致为：

```js
{
  version: 1,
  createdAt: "ISO_DATE",
  settings: {
    capitalizationThresholdCents: 200000,
    aiEnabled: false,
    aiEndpoint: "http://localhost:11434/v1",
    aiModel: "qwen2.5:7b",
    aiApiKey: ""
  },
  entries: [],
  assets: [],
  prepaids: [],
  auditLog: []
}
```

### 2.3 当前重要数据约束

- 金额以整数分存储。
- `postEntry()` 会检查借贷是否平衡。
- `assets` 保存固定资产卡片。
- `prepaids` 保存预付费用卡片。
- `postPeriodAdjustments()` 按月生成折旧和摊销，并通过 `adjustmentKey` 防重复。
- `getProfitStatement()` 从收入、费用科目计算利润表。
- `getCashFlowStatement()` 从现金流分类和现金账户变动计算现金流量表。
- `getBalanceSheet()` 目前以“资产减负债”计算净资产。
- 普通交易可以冲销，资产和预付交易暂不支持直接冲销。
- AI 解析失败时自动回退到本地规则解析。

### 2.4 第二版不能破坏的行为

- 旧的 `family-ledger-v1` 数据必须自动迁移，不能要求用户清空账本。
- 现有自然语言表达仍应可用。
- 现有测试必须继续通过。
- 普通支出、收入、资产购买、预付费用、折旧、摊销和信用卡还款结果不能因升级改变。
- 报表必须仍然能够从日记账重新计算。

---

## 3. 版本、迁移和持久化

### 3.1 状态版本升级

将状态版本升级为：

```js
version: 2
```

建议保留原 `localStorage` 键名 `family-ledger-v1`，避免用户数据因键名变化而消失。版本通过 `state.version` 区分。

也可以采用兼容读取：

1. 先读 `family-ledger-v2`；
2. 不存在时读 `family-ledger-v1`；
3. 迁移后写到 `family-ledger-v2`；
4. 第一次成功迁移后保留旧键一段时间，供回滚。

无论采用哪种方式，都必须满足：

- 不丢失旧账本；
- 不重复导入；
- 迁移过程可测试；
- 迁移完成后 `state.version === 2`。

### 3.2 第二版状态结构建议

```js
{
  version: 2,
  createdAt: "ISO_DATE",
  updatedAt: "ISO_DATE",
  settings: {
    capitalizationThresholdCents: 200000,
    aiEnabled: false,
    aiEndpoint: "http://localhost:11434/v1",
    aiModel: "qwen2.5:7b",
    aiApiKey: "",
    enableMultiTransaction: true,
    pwaInstallPromptDismissed: false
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
  auditLog: []
}
```

如果实际实现中需要更多字段，可以增加，但不能删除旧字段或改变已有字段的语义。

### 3.3 迁移函数

在 `js/store.js` 中增加：

```js
export function migrateState(input) {
  // 1. normalize version 1
  // 2. add arrays and defaults
  // 3. migrate assets/prepaids status
  // 4. preserve entries/auditLog/settings
  // 5. set version = 2
  // 6. return migrated state
}
```

迁移要求：

- `entries` 保持原样；
- `assets` 增加 `status: "active"`、`disposedAt: null`、`impairmentCents: 0` 等默认字段；
- `prepaids` 增加 `status: "active"`；
- `reserveCards`、`reserveMovements`、`loans`、`loanPayments`、`reportSnapshots`、`periodLocks` 初始化为空数组；
- 不确定字段使用默认值，不得删除旧字段；
- 迁移失败不能覆盖原数据。

### 3.4 导入导出

导出 JSON 必须包含全部第二版新增数据：

- 交易；
- 资产；
- 预付；
- 储备卡片；
- 储备变动；
- 借款；
- 还款记录；
- 报表快照；
- 期间锁定；
- 审计记录；
- 设置和迁移信息。

导入时需要：

1. 校验 JSON；
2. 运行 `migrateState()`；
3. 检查关键数据结构；
4. 显示导入摘要；
5. 用户确认后替换当前状态；
6. 写入审计记录。

---

## 4. 公共设计约束

以下约束适用于全部八项功能。

### 4.1 日记账是唯一事实来源

不得把资产负债表、利润表或现金流量表作为可手工编辑的源数据。

正确关系：

```text
交易草稿
→ 日记账分录
→ 辅助账
→ 报表派生
```

### 4.2 已入账记录不可直接修改

已入账交易只能：

- 生成反向冲销分录；
- 通过专门的更正流程；
- 在期间锁定后通过“重新打开期间”修改。

不能直接覆盖原分录金额或借贷科目。

### 4.3 模型和规则都不能直接记账

自然语言模型的输出只能是交易草稿。

必须经过：

```text
解析
→ 标准化
→ 规则校验
→ 用户确认
→ postEntry()
```

### 4.4 所有新交易保持借贷平衡

任何新增交易类型都必须提供：

- 借方合计；
- 贷方合计；
- 相等检查；
- 金额大于零检查；
- 科目存在检查。

### 4.5 金额使用整数分

禁止使用：

```js
const amount = 35.5;
```

必须使用：

```js
const amountCents = 3550;
```

所有 API 输入使用元，进入账本前转换为分。

---

## 5. 功能一：一句话生成多笔交易草稿

### 5.1 目标

用户输入一句包含多笔交易的话，系统生成多张交易草稿，用户可以选择、编辑和确认。

示例：

```text
午饭35微信，打车20支付宝，工资8000银行卡
```

期望生成：

1. 食品餐饮支出35元，微信余额；
2. 交通支出20元，支付宝余额；
3. 工资收入8000元，银行卡。

### 5.2 数据模型

新增批量草稿模型：

```js
{
  id: "batch_uuid",
  rawText: "午饭35微信，打车20支付宝",
  source: "rule" | "ai",
  createdAt: "ISO_DATE",
  status: "pending" | "confirmed" | "discarded",
  drafts: [
    {
      id: "draft_uuid",
      type: "expense",
      date: "YYYY-MM-DD",
      amountCents: 3500,
      description: "午饭",
      expenseAccountId: "food",
      paymentAccountId: "wechat",
      tags: [],
      confidence: 0.9,
      warnings: [],
      selected: true,
      validationErrors: []
    }
  ]
}
```

批量草稿不需要持久化到本地账本，除非用户关闭页面后希望恢复未确认草稿。第一版 V2 可以只在内存中维护。

### 5.3 规则解析方案

在 `js/parser.js` 增加：

```js
export function splitTransactionText(text) {}
export function parseNaturalLanguageBatch(text, settings) {}
```

`splitTransactionText()` 支持以下分隔：

- 换行；
- 中文逗号 `，`；
- 英文逗号 `,`；
- 分号 `；`、`;`；
- 句号 `。`；
- “然后”；
- “另外”；
- “还有”；
- “以及”。

需要注意：

- 不能把小数金额 `35.5` 当成句号拆开；
- 不能把日期 `2026.12.04` 拆开；
- 不能把“银行卡和微信一共支付”误拆成两笔；
- 如果切分后的片段没有金额，可以并入上一笔描述或产生警告；
- 每笔独立执行现有 `parseNaturalLanguage()`；
- 多笔默认使用相同日期，若某笔明确包含日期则使用该日期。

### 5.4 AI 解析方案

当前 AI 返回单个对象，需要增加批量模式。

提示词要求模型返回：

```json
{
  "transactions": [
    {
      "type": "expense",
      "date": "YYYY-MM-DD",
      "description": "午饭",
      "amountYuan": 35,
      "paymentAccountId": "wechat",
      "expenseAccountId": "food"
    }
  ]
}
```

要求：

- 最多 20 笔；
- 不得虚构金额；
- 无法确定的字段放入 `warnings`；
- 每笔交易必须包含 `type`；
- 所有金额使用元；
- 日期统一为 `YYYY-MM-DD`；
- 输出必须为 JSON。

在 `js/ai.js` 增加：

```js
export async function parseBatchWithAI(text, settings) {}
```

同时保留旧的 `parseWithAI()` 作为兼容入口。

### 5.5 归一化和校验

复用并扩展 `normalizeAIDraft()`：

```js
export function normalizeAIDraftBatch(raw, settings) {}
```

需要校验：

- `transactions` 是数组；
- 数组长度不超过 20；
- 每笔交易类型合法；
- 金额非负且大于零；
- 科目 ID 存在；
- 支付账户允许；
- 资产类别合法；
- 预付类别合法；
- 负债科目合法；
- 转账账户合法；
- 日期合法。

无效草稿不能自动入账，只能显示错误。

### 5.6 批量确认界面

新增“批量草稿确认”弹窗。

界面应包含：

- 原始文本；
- 草稿数量；
- 每笔交易的卡片；
- 每笔的日期、类型、金额、科目、支付账户；
- 单笔编辑按钮；
- 单笔删除或取消选择；
- 全部确认；
- 确认选中；
- 取消全部。

批量汇总：

```text
总借方金额
总贷方金额
收入总额
支出总额
资产购置总额
转账总额
```

如果有任何草稿校验失败：

- 默认阻止整批提交；
- 明确显示错误草稿；
- 允许用户修正后重新校验；
- 不允许静默跳过无效草稿。

### 5.7 原子提交

批量交易必须原子提交：

1. 克隆当前 `state`；
2. 在克隆状态中逐笔调用对应记账函数；
3. 所有草稿成功后检查借贷平衡；
4. 全部成功后才替换正式状态；
5. 任意失败则回滚，不产生部分入账。

建议：

```js
function commitDraftBatch(state, drafts, source) {
  const working = structuredClone(state);
  const entries = drafts.map((draft) => postDraft(working, draft, source));
  validateState(working);
  return { nextState: working, entries };
}
```

### 5.8 重复交易提示

可选增加重复提示：

- 同日期；
- 同金额；
- 同描述；
- 同支付账户；
- 创建时间相差不超过 5 分钟。

重复交易只提示，不自动删除。

### 5.9 测试用例

必须覆盖：

- 一句三笔交易；
- 中文逗号、分号和换行；
- 某笔缺金额；
- 某笔科目不明确；
- AI 返回数组；
- AI 返回单个对象时可兼容；
- 批量中一笔失败时不产生部分入账；
- 批量确认后利润表和现金流量表正确。

---

## 6. 功能二：PWA 安装到手机桌面

### 6.1 目标

让应用可以在 Android 和 iOS 上添加到主屏幕，并具备：

- 独立窗口启动；
- 应用图标；
- 离线缓存；
- 版本更新；
- 手机安全区适配；
- 本地数据持久化提示。

### 6.2 新增文件

新增：

```text
manifest.webmanifest
service-worker.js
icons/icon-192.png
icons/icon-512.png
icons/icon-maskable-512.png
icons/apple-touch-icon.png
```

如果项目部署在 GitHub Pages 子路径，所有路径必须使用相对路径或基于 `./`。

### 6.3 Manifest 要求

`manifest.webmanifest` 至少包含：

```json
{
  "name": "家账 · 家庭管理总账",
  "short_name": "家账",
  "description": "本地优先的家庭管理会计账本",
  "lang": "zh-CN",
  "start_url": "./",
  "scope": "./",
  "display": "standalone",
  "orientation": "portrait-primary",
  "background_color": "#f2f5f1",
  "theme_color": "#17483c",
  "icons": []
}
```

图标要求：

- 192×192 PNG；
- 512×512 PNG；
- 512×512 maskable PNG，四周留安全边距；
- Apple Touch Icon。

### 6.4 HTML 修改

在 `index.html` 的 `<head>` 中增加：

```html
<link rel="manifest" href="./manifest.webmanifest" />
<meta name="theme-color" content="#17483c" />
<link rel="apple-touch-icon" href="./icons/apple-touch-icon.png" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-status-bar-style" content="default" />
<meta name="apple-mobile-web-app-title" content="家账" />
```

### 6.5 Service Worker 缓存策略

`service-worker.js` 使用版本化缓存：

```js
const CACHE_NAME = "family-ledger-app-v2.0.0";
```

预缓存至少包含：

```text
./
./index.html
./styles.css
./app.js
./manifest.webmanifest
./js/accounts.js
./js/ai.js
./js/ledger.js
./js/money.js
./js/parser.js
./js/reports.js
./js/store.js
./icons/icon-192.png
./icons/icon-512.png
```

缓存策略：

- 页面导航：network first，失败时回退缓存 `index.html`；
- 静态 HTML/CSS/JS/图标：cache first；
- 模型接口、外部 API、POST 请求：network only，不做缓存；
- 版本更新：`activate` 时删除旧缓存；
- 可选的 `skipWaiting()` 和 `clientsClaim()`。

禁止缓存：

- 用户交易数据；
- 模型 API 请求；
- 带 Authorization 的请求；
- 非 GET 请求。

### 6.6 Service Worker 注册

新增 `js/pwa.js`，并在 `app.js` 顶部引入，或者在 `index.html` 中单独加载。

注册逻辑：

```js
export async function registerPWA() {
  if (!("serviceWorker" in navigator)) return;

  const registration = await navigator.serviceWorker.register("./service-worker.js", {
    scope: "./"
  });

  return registration;
}
```

需要处理：

- 注册失败；
- 更新可用；
- 新版本激活后提示刷新；
- 离线状态提示；
- 不因为 Service Worker 失败阻止记账。

### 6.7 安装提示

Android Chrome：

- 监听 `beforeinstallprompt`；
- 保存事件对象；
- 在界面中显示“安装到桌面”；
- 用户点击时调用 `prompt()`；
- 记录用户选择。

iOS Safari：

- 不能依赖自动安装提示；
- 页面可显示添加到主屏幕的引导；
- 需要检测 standalone 模式。

### 6.8 本地存储保护

当前数据仍可使用 `localStorage`。V2 至少增加：

```js
if (navigator.storage?.persist) {
  await navigator.storage.persist();
}
```

同时：

- 显示存储空间估算；
- 提醒定期导出 JSON；
- 对数据变更设置保存失败提示；
- 捕获 `QuotaExceededError`；
- 不允许静默丢失数据。

IndexedDB 迁移可以作为 V3 任务，但 V2 必须确保 `localStorage` 写入失败有明确提示。

### 6.9 手机安全区和界面适配

CSS 增加：

```css
:root {
  --safe-bottom: env(safe-area-inset-bottom, 0px);
  --safe-top: env(safe-area-inset-top, 0px);
}

.mobile-nav {
  padding-bottom: max(5px, var(--safe-bottom));
}

.workspace {
  padding-top: var(--safe-top);
}
```

还需要处理：

- 底部导航不覆盖弹窗按钮；
- 模态框最大高度不超过可视区域；
- 输入框获得焦点时页面不跳动；
- 横向表格可滚动；
- 手机端报表卡片化；
- 触控按钮高度不小于 40px。

### 6.10 PWA 测试

必须验证：

- HTTPS 或 localhost 下能注册 Service Worker；
- Android Chrome 显示安装入口；
- iOS Safari 可添加到主屏幕；
- 安装后独立窗口启动；
- 断网后仍可打开；
- 离线时自然语言规则解析仍可用；
- 离线时模型请求失败并自动回退；
- 版本更新后旧缓存被清理；
- 手机重启后本地账本仍在；
- JSON 备份可恢复；
- PWA 安装不会改变数据实际存储地址。

### 6.11 部署说明

PWA 必须通过 HTTPS 或 localhost 访问。

可选部署：

- GitHub Pages；
- Cloudflare Pages；
- Netlify；
- 自有 HTTPS 服务器。

部署到 GitHub Pages 时：

- `start_url` 和 `scope` 使用相对路径；
- 确认仓库根目录有 `manifest.webmanifest` 和 `service-worker.js`；
- 不要在子目录部署时写死 `/` 绝对路径；
- 更新版本时修改缓存名。

---

## 7. 功能三：设立专项储备卡片

### 7.1 目标

允许用户为未来支出建立专项储备，例如：

- 应急储备；
- 旅行储备；
- 医疗储备；
- 保险和税费储备；
- 车辆更换储备；
- 房屋维修储备；
- 教育储备。

专项储备的核心规则：

> 存钱时不确认费用，只有实际消费或资产购置时才确认相关费用或资产。

### 7.2 数据模型

新增 `reserveCards`：

```js
{
  id: "reserve_uuid",
  name: "旅行储备",
  category: "travel",
  targetCents: 2400000,
  targetDate: "2027-08-01",
  defaultMonthlyPlanCents: 200000,
  linkedCashAccountId: "reserve_cash",
  fundingMode: "transfer" | "memo",
  priority: "high" | "normal" | "low",
  status: "active" | "paused" | "completed" | "cancelled",
  notes: "",
  createdAt: "ISO_DATE",
  updatedAt: "ISO_DATE"
}
```

新增 `reserveMovements`：

```js
{
  id: "reserve_movement_uuid",
  reserveId: "reserve_uuid",
  date: "YYYY-MM-DD",
  type: "contribution" | "use" | "release" | "withdraw" | "adjustment",
  amountCents: 200000,
  fundingMode: "transfer" | "memo",
  entryId: "journal_entry_uuid_or_null",
  linkedEntryId: "journal_entry_uuid_or_null",
  note: "",
  createdAt: "ISO_DATE"
}
```

字段说明：

- `contribution`：向储备增加资金或指定用途；
- `use`：实际使用储备；
- `release`：取消用途指定，但资金仍在账户中；
- `withdraw`：把储备资金转回普通现金账户；
- `adjustment`：盘点或差错调整；
- `entryId`：储备变动对应的日记账分录；
- `linkedEntryId`：使用储备时关联的消费或资产购买分录。

### 7.3 储备余额计算

储备余额必须从 `reserveMovements` 派生：

```text
储备余额
= contribution
+ adjustment positive
- adjustment negative
- use
- release
- withdraw
```

禁止把 `currentBalanceCents` 作为唯一事实来源。可以在卡片上缓存计算结果，但每次渲染时必须重新计算或校验缓存。

新增函数：

```js
export function getReserveBalance(state, reserveId) {}
export function getReserveSummary(state, reserveId) {}
export function getReserveTotal(state) {}
```

`getReserveSummary()` 返回：

```js
{
  balanceCents,
  targetCents,
  remainingCents,
  usedCents,
  fundedCents,
  progressPercent,
  monthsRemaining,
  requiredMonthlyCents,
  status,
  isOverTarget
}
```

每月应存金额：

```text
requiredMonthlyCents =
max(0, targetCents - balanceCents) / max(1, monthsRemaining)
```

最后一个月应补足剩余金额，避免舍入误差。

### 7.4 储备资金模式

支持两种模式：

#### 模式 A：memo，仅指定用途

资金仍留在原账户，只建立用途限制。

不生成日记账分录，只生成：

```text
reserveMovements.contribution
```

这种模式适合：

- 不想单独开银行卡；
- 只需要心理和报表上的用途划分；
- 资金仍然留在工资卡或货币基金中。

报表影响：

- 总资产不变；
- 总负债不变；
- 总净资产不变；
- 自由净资产减少；
- 指定用途净资产增加。

#### 模式 B：transfer，实际转入独立账户

例如从银行卡转入专项储备账户：

```text
借：专项储备账户 2,000
贷：银行卡       2,000
```

同时生成 `reserveMovements.contribution`。

这种模式适合：

- 独立银行卡；
- 独立货币基金；
- 专项储蓄账户。

日记账现金流分类：

```text
cashFlowCategory = "internal"
```

因为这是家庭内部资产转移，不改变家庭现金总额。

如果希望把“专项储备账户”作为独立资产科目，可以在 `js/accounts.js` 中增加：

```js
asset("reserve_cash", "1006", "专项储备账户", "cash", {
  cashAccount: true,
  restrictedCash: true,
  paymentAccount: true
})
```

如果增加 `restrictedCash`：

- 现金流量表的现金账户仍包括它；
- “可自由支配现金”指标应排除它；
- 资产负债表中应单独展示。

### 7.5 使用储备

例如使用旅行储备支付5,000元旅行费用：

```text
借：旅行费用     5,000
贷：银行卡       5,000
```

如果支付账户是专项储备账户：

```text
借：旅行费用         5,000
贷：专项储备账户     5,000
```

同时生成：

```js
{
  reserveId,
  type: "use",
  amountCents: 500000,
  linkedEntryId: expenseEntry.id
}
```

利润表在此时确认旅行费用，而不是每月存钱时确认。

### 7.6 资产购置使用储备

例如使用车辆更换储备购买汽车：

```text
借：固定资产·交通工具 200,000
贷：专项储备账户       108,000
贷：银行卡              92,000
```

同时记录 `reserveMovements.use` 108,000元。

购置资产不影响当期利润表，之后按车辆使用年限计提折旧。

### 7.7 取消用途和转回普通账户

取消用途但不转出资金：

```text
reserveMovements.type = "release"
```

不生成日记账分录。

把资金转回普通账户：

```text
借：银行卡           2,000
贷：专项储备账户     2,000
```

同时生成：

```text
reserveMovements.type = "withdraw"
```

### 7.8 界面设计

新增页面或页面内区块：

```text
储备卡片
```

每张卡片展示：

- 储备名称；
- 目标金额；
- 当前余额；
- 已使用金额；
- 目标日期；
- 剩余月份；
- 每月应存；
- 进度条；
- 资金模式；
- 关联账户；
- 操作按钮。

操作：

- 新增储备；
- 存入；
- 使用；
- 取消用途；
- 转回普通账户；
- 暂停；
- 完成；
- 调整；
- 查看变动明细。

所有会生成日记账的操作必须先显示预览。

### 7.9 报表呈现

利润表：

- 存入储备不出现；
- 使用储备时按实际费用确认；
- 资产购置不确认费用。

现金流量表：

- memo 模式没有现金流；
- transfer 模式属于内部转账；
- 实际使用储备时按消费性质归入经营或投资活动。

资产负债表：

- 现金账户仍按实际资金余额展示；
- 增加“其中：专项储备”附注；
- 权益部分展示“指定用途净资产”和“自由净资产”。

储备汇总表：

```text
储备名称
目标金额
当前余额
剩余需求
每月应存
已使用
状态
```

### 7.10 校验规则

- 储备金额不能为负；
- 使用金额不能超过储备余额，超额时允许使用但必须提示；
- 取消用途金额不能超过当前余额；
- 目标日期不能早于创建日期；
- `memo` 模式不得生成现金转移分录；
- `transfer` 模式必须有合法账户；
- 储备总额不能超过家庭净资产，超过时显示警告；
- 已完成的储备不能继续存入，除非重新打开；
- 储备变动必须可追溯；
- 不使用浮点数计算余额；
- 关联分录必须存在且借贷平衡。

### 7.11 测试用例

- 每月存入2,000元，利润表不变；
- memo 模式下净资产不变，自由净资产减少；
- transfer 模式下现金账户结构变化；
- 使用储备5,000元，费用确认5,000元；
- 储备使用超过余额时显示警告；
- 使用储备购买资产，不确认当期费用；
- 转回普通账户后余额归零；
- 储备进度和每月应存计算正确；
- 删除或取消储备时不残留孤立分录。

---

## 8. 功能四：所有者权益完整拆分

### 8.1 目标

当前资产负债表只以“资产减负债”展示净资产。第二版需要解释净资产的来源和用途限制。

最终应展示：

```text
期初净资产
+ 以前年度累计结余
+ 本年净结余
+ 资产重估储备
+ 资本性投入
- 资本性提款
± 会计调整
= 期末所有者权益
```

并进一步拆分：

```text
自由净资产
旅行专项储备
医疗专项储备
资产更换储备
应急储备
```

### 8.2 新增权益科目

在 `js/accounts.js` 新增：

```js
equity("equity_opening", "3001", "期初净资产", "equity"),
equity("equity_retained", "3002", "累计留存结余", "equity"),
equity("equity_revaluation", "3003", "资产重估储备", "equity"),
equity("equity_contribution", "3004", "资本性投入", "equity"),
equity("equity_withdrawal", "3005", "资本性提款", "contra_equity"),
equity("equity_adjustment", "3006", "会计调整", "equity")
```

现有 `opening_equity` 应迁移或保留别名，避免旧分录失效。

如果保留旧 ID `opening_equity`，直接在报表中映射到“期初净资产”。

`equity_withdrawal` 建议定义：

```js
{
  type: "equity",
  normal: "debit",
  category: "contra_equity"
}
```

### 8.3 权益交易类型

新增可选的“权益调整”操作，用于：

- 家庭启动资金；
- 从个人外部账户向家庭账本投入；
- 从家庭账本永久转出资金；
- 资产重估；
- 以前年度调整。

资本性投入分录：

```text
借：银行卡             10,000
贷：资本性投入         10,000
```

资本性提款分录：

```text
借：资本性提款         10,000
贷：银行卡             10,000
```

资产重估增加：

```text
借：投资资产            5,000
贷：资产重估储备        5,000
```

资产重估减少：

```text
借：资产重估储备        5,000
贷：投资资产            5,000
```

资产重估不能直接进入利润表，除非资产已经出售并实现收益。

### 8.4 新增报表函数

在 `js/reports.js` 增加：

```js
export function getEquityStatement(state, startDate, endDate) {}
export function getNetWorthBridge(state, startDate, endDate) {}
export function getEquityComposition(state, endDate) {}
```

`getEquityStatement()` 返回：

```js
{
  openingEquityCents,
  priorSurplusCents,
  currentSurplusCents,
  revaluationCents,
  contributionCents,
  withdrawalCents,
  adjustmentCents,
  closingEquityCents,
  calculatedNetWorthCents,
  differenceCents,
  balanced
}
```

### 8.5 权益计算口径

#### 期初净资产

期间开始前的权益科目余额，加上期间开始前累计的收入减费用。

#### 以前年度累计结余

年度报表中：

- 从账本开始日到上一年12月31日的累计净结余；
- 不包含本年净结余。

季度或月度报表可以展示“本年年初至期初累计结余”。

#### 本年净结余

直接使用利润表：

```text
本年净结余 = 本年收入 - 本年全部费用
```

#### 资产重估储备

从 `equity_revaluation` 科目余额或权益事件派生。

#### 资本性投入和提款

从 `equity_contribution` 和 `equity_withdrawal` 科目余额派生。

#### 会计调整

从 `equity_adjustment` 科目余额派生。

### 8.6 期末权益勾稽

必须验证：

```text
calculatedNetWorthCents = 总资产 - 总负债

calculatedNetWorthCents =
openingEquityCents
+ priorSurplusCents
+ currentSurplusCents
+ revaluationCents
+ contributionCents
- withdrawalCents
± adjustmentCents
```

如果 `differenceCents !== 0`：

- 报表显示“权益勾稽差异”；
- 不允许静默隐藏；
- 提供差异明细；
- 在测试中禁止出现非零差异。

### 8.7 指定用途储备的权益拆分

储备余额不是额外权益。权益总额拆分如下：

```text
自由净资产 =
期末所有者权益
- 所有储备余额
```

如果储备余额大于期末所有者权益：

- 自由净资产显示为零或负数；
- 显示数据异常警告；
- 不允许把指定用途储备加到总权益上。

### 8.8 界面设计

资产负债表增加：

```text
所有者权益
  期初净资产
  以前年度累计结余
  本年净结余
  资产重估储备
  资本性投入
  减：资本性提款
  会计调整
  所有者权益合计

其中：
  自由净资产
  旅行专项储备
  医疗专项储备
  车辆更换储备
  其他专项储备
```

增加“权益变动”页面或报表区块：

```text
期初权益
+ 本年净结余
+ 资产重估
+ 资本性投入
- 资本性提款
± 调整
= 期末权益
```

### 8.9 测试用例

- 期初权益等于建立期初余额时的净资产；
- 收入增加本期净结余；
- 费用减少本期净结余；
- 资本性投入不进入利润表；
- 资本性提款不进入利润表；
- 资产重估不进入利润表但增加权益；
- 期末权益等于总资产减总负债；
- 指定用途储备不重复增加权益；
- 储备超过权益时出现警告；
- 多年度报表的以前年度累计结余正确。

---

## 9. 功能五：资产出售、报废与减值

### 9.1 目标

资产购买后，需要支持：

- 出售；
- 报废；
- 减值；
- 停止折旧；
- 正确确认处置收益或损失；
- 更新资产负债表。

### 9.2 扩展资产卡片

现有 `assets` 卡片增加字段：

```js
{
  status: "active" | "sold" | "scrapped" | "impaired" | "cancelled",
  disposedAt: null,
  disposalProceedsCents: 0,
  disposalReason: "",
  disposalEntryId: null,
  impairmentCents: 0,
  impairmentDate: null,
  impairmentEntryId: null,
  impairmentReason: "",
  lastDepreciationMonth: null,
  notes: ""
}
```

为兼容旧资产，迁移时：

- `status = "active"`；
- 其余字段设置默认空值；
- 不修改旧折旧记录。

### 9.3 新增科目

建议新增：

```js
income("asset_disposal_gain", "4302", "资产处置收益", "other")
expense("asset_disposal_loss", "6101", "资产处置损失", "nonrecurring")
expense("asset_impairment_loss", "6102", "资产减值损失", "nonrecurring")
asset("accumulated_impairment", "1592", "累计资产减值", "contra_asset", {
  normal: "credit",
  isContra: true
})
```

### 9.4 资产出售分录

资产出售需要计算：

```text
账面净值 =
资产原值
- 累计折旧
- 累计减值
```

处置收益：

```text
处置收益 = 出售所得 - 账面净值
```

出售所得大于账面净值：

```text
借：现金或银行卡
借：累计折旧
借：累计资产减值
贷：固定资产
贷：资产处置收益
```

出售所得小于账面净值：

```text
借：现金或银行卡
借：累计折旧
借：累计资产减值
借：资产处置损失
贷：固定资产
```

必须保证借贷平衡。

出售所得等于账面净值：

- 不产生收益或损失；
- 只转出资产、累计折旧和累计减值。

### 9.5 资产报废分录

报废无残值：

```text
借：累计折旧
借：累计资产减值
借：资产处置损失
贷：固定资产
```

报废有残值收入：

```text
借：现金或银行卡
借：累计折旧
借：累计资产减值
借：资产处置损失
贷：固定资产
```

如果残值收入大于账面净值，应改为确认处置收益。

### 9.6 资产减值分录

减值不是出售，仍然保留资产，只是降低账面价值。

```text
借：资产减值损失
贷：累计资产减值
```

字段：

```js
asset.impairmentCents += amount
asset.impairmentDate = date
asset.impairmentReason = reason
asset.status = "impaired"
```

减值后资产仍可使用，状态可保持 `active`，另用 `impairmentCents` 标识，不必将状态永久设为 `impaired`。建议状态保持 `active`，除非资产完全报废。

### 9.7 减值后的折旧处理

当前折旧基于：

```text
月折旧 = (原值 - 残值) / 使用月数
```

发生减值后，需要调整未来折旧：

```text
减值后账面价值 =
原值 - 累计折旧 - 累计减值

剩余折旧基数 =
减值后账面价值 - 预计残值

剩余月数 =
原使用月数 - 已计提月数

新月折旧 =
剩余折旧基数 / 剩余月数
```

要求：

- 不重算过去已经生成的折旧；
- 只调整未来月份；
- 最后一次折旧吸收舍入差额；
- 已出售或报废资产不再提折旧；
- 减值后月折旧不能为负。

### 9.8 停止折旧规则

`postAssetDepreciation()` 必须检查：

- `asset.status === "active"`；
- `asset.disposedAt` 为空；
- 目标月份在折旧期间内；
- 资产尚未完全折旧；
- 出售或报废月份之后不再提折旧。

具体月份约定：

- 出售当月不再提折旧；
- 报废当月不再提折旧；
- 已在当月计提的折旧，在资产处置时需要先冲销或纳入处置计算；
- 实现中必须明确处置和折旧的先后顺序。

建议统一规则：

> 处置当月先停止折旧；若该月已经生成折旧，则在处置预览中提示用户，并要求先冲销该月折旧或把已提折旧纳入账面净值计算。

### 9.9 现金流分类

| 操作 | 利润表 | 现金流量表 |
|---|---|---|
| 出售资产 | 确认处置收益或损失 | 投资活动现金流入 |
| 报废资产 | 确认报废损失 | 通常无现金流入 |
| 报废收回残值 | 处置收益或损失 | 投资活动现金流入 |
| 资产减值 | 确认减值损失 | 非现金调整 |

### 9.10 界面设计

资产卡片增加操作：

- 出售；
- 报废；
- 减值；
- 查看处置记录。

出售表单：

- 处置日期；
- 出售所得；
- 收款账户；
- 原因和备注；
- 预计账面净值；
- 预计收益或损失；
- 预览分录。

报废表单：

- 报废日期；
- 残值收入；
- 收款账户；
- 报废原因；
- 预览损失。

减值表单：

- 减值日期；
- 减值金额；
- 原因；
- 减值后账面价值；
- 新月折旧额；
- 预览分录。

所有表单在提交前必须显示借方和贷方合计。

### 9.11 校验规则

- 出售所得不能为负；
- 减值金额不能超过资产当前账面价值；
- 累计减值不能超过资产原值；
- 已出售或报废资产不能再次处置；
- 已处置资产不能继续提折旧；
- 出售和报废必须减少固定资产原值及全部累计折旧；
- 处置收益和损失不能同时确认；
- 处置关联分录必须平衡；
- 资产卖出后必须更新状态和处置字段；
- 不能删除已出售资产的历史卡片。

### 9.12 测试用例

- 售价高于账面净值，确认处置收益；
- 售价低于账面净值，确认处置损失；
- 售价等于账面净值，无损益；
- 报废无残值；
- 报废有残值；
- 资产减值后账面净值下降；
- 减值后未来月折旧重新计算；
- 出售后停止折旧；
- 出售所得进入投资活动现金流；
- 损益进入利润表但不重复计入现金流；
- 处置分录借贷平衡；
- 旧资产迁移后仍能正常折旧。

---

## 10. 功能六：借款卡片与还款计划

### 10.1 目标

把当前只能记录“还信用卡”或“还贷款”的简单操作，升级为完整借款管理：

- 建立借款卡片；
- 生成还款计划；
- 拆分每期本金和利息；
- 记录实际还款；
- 查看剩余本金；
- 预测未来现金压力；
- 支持提前还款。

### 10.2 数据模型

新增 `loans`：

```js
{
  id: "loan_uuid",
  name: "房贷",
  lender: "某银行",
  loanType: "mortgage" | "car" | "consumer" | "student" | "other",
  principalCents: 100000000,
  annualRate: 0.049,
  termMonths: 240,
  startDate: "2026-01-01",
  firstPaymentDate: "2026-02-01",
  paymentDay: 1,
  repaymentMethod: "equal_payment" | "equal_principal" | "interest_only",
  paymentAccountId: "bank",
  liabilityAccountId: "loan",
  status: "active" | "paid_off" | "paused" | "cancelled",
  remainingPrincipalCents: 0,
  generatedSchedule: [],
  notes: "",
  createdAt: "ISO_DATE",
  updatedAt: "ISO_DATE"
}
```

`generatedSchedule` 每项：

```js
{
  sequence: 1,
  dueDate: "2026-02-01",
  paymentCents: 0,
  principalCents: 0,
  interestCents: 0,
  remainingPrincipalCents: 0,
  status: "planned" | "paid" | "partial" | "skipped",
  entryId: null
}
```

新增 `loanPayments`：

```js
{
  id: "loan_payment_uuid",
  loanId: "loan_uuid",
  date: "YYYY-MM-DD",
  paymentCents: 0,
  principalCents: 0,
  interestCents: 0,
  feeCents: 0,
  entryId: "journal_entry_uuid",
  scheduleSequence: 1,
  note: "",
  createdAt: "ISO_DATE"
}
```

### 10.3 还款方式

支持三种方式：

#### 等额本息

每月还款总额相同。

```text
月利率 r = annualRate / 12
还款月数 n = termMonths
月供 =
principal * r * (1 + r)^n / ((1 + r)^n - 1)
```

如果年利率为0：

```text
月供 = principal / termMonths
```

#### 等额本金

每月本金固定：

```text
每月本金 = principal / termMonths
每月利息 = 剩余本金 * 月利率
月供 = 每月本金 + 每月利息
```

#### 只付息

每月只支付利息，到期一次偿还本金：

```text
月利息 = 本金 * 月利率
最后一期 = 剩余本金 + 当期利息
```

### 10.4 金额舍入

所有计算使用整数分。

要求：

- 每期本金和利息四舍五入到分；
- 最后一期必须调整舍入差额；
- 计划本金合计必须等于贷款本金；
- 计划利息合计必须等于逐期利息计算总和；
- 不允许出现本金合计少一分或多一分；
- 生成计划后进行总额校验。

### 10.5 新增计算模块

建议新增：

```text
js/loans.js
```

提供：

```js
export function generateRepaymentSchedule({
  principalCents,
  annualRate,
  termMonths,
  startDate,
  firstPaymentDate,
  repaymentMethod
}) {}

export function getLoanSummary(loan, loanPayments) {}

export function getNextPayment(loan, date) {}

export function getLoanProjection(loans, startDate, endDate) {}
```

`getLoanSummary()` 返回：

```js
{
  originalPrincipalCents,
  remainingPrincipalCents,
  totalInterestCents,
  totalFeesCents,
  paidPaymentCents,
  paidPrincipalCents,
  paidInterestCents,
  progressPercent,
  nextPayment,
  monthsRemaining
}
```

### 10.6 新增记账函数

在 `js/ledger.js` 增加：

```js
export function postLoanPayment(state, {
  loanId,
  date,
  paymentCents,
  principalCents,
  interestCents,
  feeCents,
  paymentAccountId,
  liabilityAccountId,
  scheduleSequence,
  note
}) {}
```

分录：

```text
借：长期借款          本金
借：利息费用          利息
借：手续费费用        手续费
贷：银行卡            总支付额
```

如果暂时没有单独手续费科目，可以合并到利息费用，但建议新增：

```js
expense("loan_fee_expense", "6002", "借款手续费", "financing")
```

现金流分类：

```text
cashFlowCategory = "financing"
```

本金不是费用。只有利息和手续费进入利润表。

### 10.7 还款来源为储备或其他账户

支付账户可以使用：

- 银行卡；
- 现金；
- 微信或支付宝余额；
- 专项储备账户。

如果使用专项储备，应同时记录 `reserveMovements.use`，但还款本金和利息仍按贷方现金账户实际支付。

### 10.8 提前还款

提前还款表单需要：

- 提前还款日期；
- 提前偿还本金；
- 当期应付利息；
- 提前还款手续费；
- 支付账户；
- 还款后剩余本金；
- 是否终止剩余计划。

分录：

```text
借：长期借款          提前偿还本金
借：利息费用          应付利息
借：手续费费用        提前还款费用
贷：银行卡            总支付额
```

处理：

- 更新剩余本金；
- 后续计划标记为 `skipped`；
- 或重新生成剩余还款计划；
- 保留原计划历史；
- 添加提前还款审计记录。

### 10.9 界面设计

新增“借款”页面或“资产与科目”中的借款区块。

借款卡片展示：

- 借款名称；
- 类型；
- 原始本金；
- 年利率；
- 剩余本金；
- 已还本金；
- 已付利息；
- 月供；
- 下次还款日期；
- 剩余月数；
- 进度条。

操作：

- 新增借款；
- 查看计划；
- 记录还款；
- 提前还款；
- 暂停；
- 结清；
- 导出还款计划。

还款计划表列：

```text
期数
到期日
月供
本金
利息
剩余本金
状态
关联分录
```

### 10.10 报表呈现

资产负债表：

- 长期借款余额；
- 未来12个月到期本金；
- 未摊销或计划利息不作为负债，除非已经发生应付利息。

利润表：

- 利息费用；
- 借款手续费；
- 不含本金。

现金流量表：

- 本金偿还和利息支付归入融资活动；
- 如果采用家庭管理口径，可以在附注中展示利息支付。

未来现金压力：

```text
未来12个月计划还款总额
未来12个月本金
未来12个月利息
与可用现金对比
```

### 10.11 校验规则

- 借款本金大于零；
- 期限大于零；
- 年利率不能为负；
- 首次还款日期不能早于借款开始日期；
- 每期本金和利息之和等于月供；
- 所有计划本金合计等于原始本金；
- 还款本金不能超过剩余本金；
- 已结清借款不能继续还款；
- 还款分录借贷平衡；
- 不允许把全部月供直接记成利息费用；
- 提前还款后剩余本金不能为负。

### 10.12 测试用例

- 零利率等额本息计划；
- 有息等额本息计划；
- 等额本金计划；
- 只付息计划；
- 最后一期舍入调整；
- 本金合计等于原借款；
- 月供本金加利息等于总支付；
- 记录一期还款后剩余本金减少；
- 利息费用进入利润表；
- 本金偿还只减少负债；
- 提前还款后计划更新；
- 已结清借款拒绝继续还款。

---

## 11. 功能七：报表快照和净资产变动桥

### 11.1 目标

当前报表是实时计算的，历史交易变化会导致历史报表变化。第二版需要：

- 保存固定报表快照；
- 锁定已结账期间；
- 展示期初净资产到期初净资产的变动过程；
- 区分赚来的、重估的、投入的和提款导致的净资产变化。

### 11.2 报表快照数据

新增 `reportSnapshots`：

```js
{
  id: "snapshot_uuid",
  periodType: "month" | "quarter" | "year",
  periodKey: "2026-12",
  startDate: "2026-12-01",
  endDate: "2026-12-31",
  generatedAt: "ISO_DATE",
  ledgerVersion: 2,
  dataVersion: 1,
  hash: "optional_hash",
  label: "2026年12月结账快照",
  status: "current" | "stale",
  snapshot: {
    profitStatement: {},
    cashFlowStatement: {},
    balanceSheet: {},
    equityStatement: {},
    netWorthBridge: {},
    reserveSummary: {},
    loanSummary: {},
    assetSchedule: [],
    prepaidSchedule: [],
    entryCount: 0
  }
}
```

快照必须是保存时的完整计算结果，而不是只保存查询参数。

### 11.3 快照生成流程

“月末结账”应按以下顺序执行：

1. 检查期间是否已经锁定；
2. 生成该月折旧；
3. 生成该月摊销；
4. 检查未完成的借款还款或应计利息；
5. 校验借贷平衡；
6. 计算利润表；
7. 计算现金流量表；
8. 计算资产负债表；
9. 计算所有者权益；
10. 计算净资产变动桥；
11. 保存报表快照；
12. 锁定期间；
13. 写入审计记录。

新增：

```js
export function createReportSnapshot(state, periodType, anchorDate) {}
export function getSnapshotById(state, snapshotId) {}
export function compareCurrentWithSnapshot(state, snapshotId) {}
export function markSnapshotStale(state, snapshotId) {}
```

建议放在：

```text
js/snapshots.js
```

或扩展 `js/reports.js`。

### 11.4 期间锁定

新增 `periodLocks`：

```js
{
  id: "period_lock_uuid",
  periodType: "month",
  periodKey: "2026-12",
  startDate: "2026-12-01",
  endDate: "2026-12-31",
  status: "locked" | "open",
  lockedAt: "ISO_DATE",
  lockedBy: "local_user",
  reopenedAt: null,
  reopenReason: "",
  snapshotId: "snapshot_uuid"
}
```

锁定规则：

- 已锁定月份不能新增、冲销或修改交易；
- 不能重新计提折旧摊销；
- 如需修改，必须先“重新打开期间”；
- 重新打开必须填写原因；
- 重新打开写入审计日志；
- 修改后需要重新结账并生成新快照；
- 旧快照保持不变，但可标记为 `stale`。

需要提供：

```js
export function isDateLocked(state, date) {}
export function lockPeriod(state, periodKey, snapshotId) {}
export function reopenPeriod(state, periodKey, reason) {}
```

在以下函数入口检查锁定：

- `postEntry()`；
- `reverseEntry()`；
- `postPeriodAdjustments()`；
- 批量提交；
- 储备使用；
- 资产处置；
- 借款还款。

### 11.5 净资产变动桥

新增 `getNetWorthBridge()`：

```js
{
  openingNetWorthCents,
  currentSurplusCents,
  revaluationCents,
  contributionCents,
  withdrawalCents,
  adjustmentCents,
  reserveDesignationCents,
  calculatedClosingCents,
  actualClosingCents,
  differenceCents,
  balanced
}
```

公式：

```text
期初净资产
+ 本年净结余
+ 资产重估
+ 资本性投入
- 资本性提款
± 会计调整
= 期末净资产
```

`reserveDesignationCents` 只用于展示净资产内部用途变化，不能加到期末净资产总额中。

必须验证：

```text
calculatedClosingCents === actualClosingCents
```

如果不等：

- 显示“净资产变动桥不闭合”；
- 展示各组成项；
- 提供差额；
- 测试中禁止通过。

### 11.6 快照界面

新增“报表快照”页面或区块：

- 快照列表；
- 期间；
- 生成时间；
- 状态；
- 查看；
- 打印；
- 导出 JSON；
- 导出 CSV；
- 与当前账本比较；
- 标记过期。

快照详情：

```text
利润表
现金流量表
资产负债表
所有者权益
净资产变动桥
储备汇总
借款汇总
资产与预付明细
```

### 11.7 快照和当前报表的关系

- 未锁定期间：显示实时报表；
- 已锁定期间：默认显示快照；
- 用户可切换“查看实时计算”；
- 如果期间重新打开，快照标记为 `stale`；
- 重新结账后生成新快照；
- 不覆盖旧快照。

### 11.8 存储和清理

快照可能占用较多 `localStorage` 空间。

要求：

- 快照只保存最终报表和必要明细，不重复保存全部日记账；
- 建议最多保留120个月快照；
- 提供手动删除旧快照；
- 删除快照不能删除日记账或锁定记录；
- 导出 JSON 时默认包含快照；
- 如果存储不足，提示用户导出并清理旧快照。

### 11.9 测试用例

- 月结生成快照；
- 锁月后不能新增交易；
- 锁月后不能冲销；
- 重新打开期间需要原因；
- 修改后快照标记为 stale；
- 新快照不覆盖旧快照；
- 净资产变动桥闭合；
- 资本性投入不进入利润表；
- 资产重估不进入利润表；
- 指定用途储备不重复计入净资产；
- 导出和导入快照后数据一致。

---

## 12. 功能八：在内部转账中增加投资资产

### 12.1 业务场景

用户从银行卡转入同花顺或证券账户：

```text
银行卡 → 投资资产 10,000元
```

用户要求在现有“内部转账”交易类型中增加投资资产作为目标账户。

需要保留内部转账入口，但根据目标账户性质自动分类。

### 12.2 转账子类型

普通现金账户之间：

```text
银行卡 → 微信余额
```

处理：

```text
kind = "transfer"
cashFlowCategory = "internal"
```

目标为投资资产：

```text
银行卡 → 投资资产
```

处理：

```text
kind = "investment_transfer"
cashFlowCategory = "investing"
```

利润表：

```text
无影响
```

资产负债表：

```text
现金减少
投资资产增加
总资产不变
净资产不变
```

现金流量表：

```text
投资活动现金流出
```

### 12.3 账户模型

现有科目表中已有：

```js
asset("investment_asset", "1701", "投资资产", "investment")
```

第二版可以继续使用该科目。

如果未来需要区分证券账户现金和实际股票基金，可增加：

```js
asset("broker_cash", "1702", "证券账户现金", "investment_cash")
asset("investment_asset", "1701", "股票基金投资", "investment")
```

但本次功能八只要求：

- 内部转账目标账户中出现“投资资产”；
- 交易正确分类为投资活动；
- 不改变利润表和净资产。

### 12.4 UI 修改

当前 `cashAccountOptions()` 只列出现金账户。需要新增：

```js
export function transferTargetAccountOptions(selected) {}
```

目标账户分组：

```text
现金账户
  库存现金
  银行卡
  微信余额
  支付宝余额
  货币基金

投资资产
  投资资产
```

转出账户仍只允许现金类账户。

目标为投资资产时：

- 表单显示“投资标的”可选备注；
- 显示“投资转入”标签；
- 预览分录；
- 现金流量分类显示“投资活动”；
- 不允许选择信用卡作为转出账户。

### 12.5 修改 `postTransfer()`

当前 `postTransfer()` 直接使用：

```js
kind: "transfer",
cashFlowCategory: "internal"
```

需要改成：

```js
export function postTransfer(state, {
  date,
  amountCents,
  description,
  fromAccountId,
  toAccountId,
  source = "manual",
  investmentName = ""
}) {
  const fromAccount = accountById(fromAccountId);
  const toAccount = accountById(toAccountId);
  const isInvestment = toAccount?.category === "investment";

  return postEntry(state, {
    date,
    description,
    kind: isInvestment ? "investment_transfer" : "transfer",
    source,
    cashFlowCategory: isInvestment ? "investing" : "internal",
    tags: isInvestment ? ["投资"] : [],
    lines: [
      {
        accountId: toAccountId,
        debit: amountCents,
        credit: 0
      },
      {
        accountId: fromAccountId,
        debit: 0,
        credit: amountCents
      }
    ],
    metadata: {
      amountCents,
      fromAccountId,
      toAccountId,
      transferSubtype: isInvestment ? "investment_transfer" : "cash_transfer",
      investmentName
    }
  });
}
```

需要增加转出账户验证：

```js
if (!fromAccount || !["cash"].includes(fromAccount.category)) {
  throw new Error("转出账户必须是现金账户");
}
```

需要增加目标账户验证：

```js
if (!toAccount || !["cash", "investment"].includes(toAccount.category)) {
  throw new Error("目标账户必须是现金账户或投资资产");
}
```

### 12.6 自然语言解析

增加关键词：

```text
同花顺
证券账户
股票
基金
投资账户
投资转入
买基金
买股票
```

示例：

```text
从银行卡转10000到同花顺
银行卡转入证券账户10000
转入投资账户10000
```

期望：

```js
{
  type: "transfer",
  amountCents: 1000000,
  fromAccountId: "bank",
  toAccountId: "investment_asset",
  transferSubtype: "investment_transfer"
}
```

如果 AI 返回：

```json
{
  "type": "transfer",
  "toAccountId": "investment_asset"
}
```

则自动标记为投资转账。

### 12.7 交易类型标签

`app.js` 的 `entryKindLabels` 增加：

```js
investment_transfer: "投资转入"
```

日记账列表应显示：

- 内部转账；
- 投资转入；
- 投资转出。

### 12.8 报表处理

资产负债表：

- `cash` 减少；
- `investment` 增加；
- 总资产不变；
- 净资产不变。

现金流量表：

- `cashFlowCategory = "investing"`；
- 从现金账户减少的金额确认投资活动流出；
- 不能计入经营活动；
- 不能按普通内部转账净额为零。

利润表：

- 不产生收入和费用；
- 如果发生手续费，手续费应另记为融资或投资相关费用。

### 12.9 测试用例

- 银行卡到微信余额，现金流分类为 internal；
- 银行卡到投资资产，现金流分类为 investing；
- 投资转入后现金减少、投资资产增加；
- 总资产不变、净资产不变；
- 利润表无收入费用；
- 信用卡不能作为投资转账的转出账户；
- 投资资产不能作为现金转账的转出账户；
- 自然语言“从银行卡转10000到同花顺”解析正确；
- AI 返回 `investment_asset` 时自动分类；
- 锁定期间禁止投资转账。

---

## 13. 跨模块改造清单

### 13.1 `js/accounts.js`

需要：

- 增加权益科目；
- 增加资产处置收益、处置损失、减值损失；
- 增加累计资产减值；
- 增加借款手续费；
- 增加可选专项储备账户；
- 增加投资转账相关账户分组；
- 导出 `INVESTMENT_ACCOUNTS`；
- 导出 `TRANSFER_TARGET_ACCOUNTS`；
- 更新账户查找辅助函数。

### 13.2 `js/store.js`

需要：

- `migrateState()`；
- `validateState()`；
- 新数组初始化；
- 导入导出兼容；
- `QuotaExceededError` 处理；
- 审计日志；
- 旧状态迁移测试。

### 13.3 `js/ledger.js`

需要：

- `postInvestmentTransfer()` 或修改 `postTransfer()`；
- `postAssetSale()`；
- `postAssetScrap()`;
- `postAssetImpairment()`;
- `postLoanPayment()`;
- `postEquityContribution()`;
- `postEquityWithdrawal()`;
- `postAssetRevaluation()`;
- 锁定期间入口检查；
- 资产处置后的折旧停止；
- 减值后的折旧重算；
- 批量交易原子提交辅助函数。

### 13.4 `js/parser.js`

需要：

- `splitTransactionText()`；
- `parseNaturalLanguageBatch()`；
- `normalizeAIDraftBatch()`；
- 投资转账意图；
- 多笔交易日期继承；
- 多笔交易缺失字段警告；
- 兼容现有 `parseNaturalLanguage()`。

### 13.5 `js/ai.js`

需要：

- `parseBatchWithAI()`；
- 数组输出提示词；
- 事务数量限制；
- JSON 提取；
- 失败回退；
- 旧单笔接口兼容；
- 不缓存模型请求。

### 13.6 新增 `js/loans.js`

包含：

- 还款计划生成；
- 等额本息；
- 等额本金；
- 只付息；
- 舍入修正；
- 借款摘要；
- 未来还款预测。

### 13.7 新增 `js/snapshots.js`

包含：

- 创建快照；
- 读取快照；
- 比较快照与当前报表；
- 标记快照过期；
- 生成净资产变动桥快照。

### 13.8 `js/reports.js`

需要：

- 所有者权益报表；
- 净资产变动桥；
- 投资资产现金流处理；
- 借资产负债表摘要；
- 储备汇总；
- 快照兼容；
- 期间锁定后的数据口径。

### 13.9 `app.js`

需要：

- 批量草稿界面；
- 多笔交易编辑和选择；
- 原子提交；
- PWA 注册和安装入口；
- 储备卡片页面；
- 权益报表；
- 资产处置界面；
- 借款页面和还款计划；
- 报表快照页面；
- 投资转账目标账户；
- 期间锁定和重新打开；
- 迁移提示。

### 13.10 `styles.css`

需要：

- 批量草稿卡片；
- 储备卡片；
- 借款卡片；
- 还款计划表格；
- 权益变动表；
- PWA 安装入口；
- 安全区域；
- 移动端弹窗滚动；
- 处置和减值表单；
- 锁定状态提示。

### 13.11 PWA 文件

新增：

- `manifest.webmanifest`；
- `service-worker.js`；
- PWA 图标；
- `js/pwa.js`。

### 13.12 测试文件

建议新增：

```text
test/parser-batch.test.js
test/reserves.test.js
test/equity.test.js
test/assets-disposal.test.js
test/loans.test.js
test/snapshots.test.js
test/investment-transfer.test.js
test/migration.test.js
test/pwa.test.js
```

浏览器测试可以使用 Chrome DevTools CLI 或 Playwright。PWA 安装测试需要实际运行在 HTTPS 或 localhost。

---

## 14. 公共数据不变量

每次保存状态前都应验证：

1. 所有日记账分录借贷平衡；
2. 金额均为整数分；
3. 引用的科目均存在；
4. 资产处置后不再生成折旧；
5. 已锁定期间没有新分录；
6. 储备余额不为负；
7. 借款剩余本金不为负；
8. 还款计划本金合计等于借款本金；
9. 快照数据与快照期间的报表一致；
10. 净资产变动桥闭合；
11. 所有者权益总额等于总资产减总负债；
12. 指定用途储备不超过所有者权益；
13. 导入后状态版本为2；
14. 不产生孤立资产、预付、借款或储备记录。

---

## 15. 测试矩阵

### 15.1 单元测试

- 多笔自然语言解析；
- 批量提交原子性；
- 储备余额计算；
- 储备使用；
- 权益勾稽；
- 净资产变动桥；
- 资产出售；
- 资产报废；
- 资产减值；
- 减值后折旧；
- 四种借款计划；
- 还款分录；
- 提前还款；
- 投资转账现金流；
- 状态迁移；
- 锁定期间。

### 15.2 集成测试

- 一句话三笔交易确认后三张报表正确；
- 月度储备存入不影响利润表；
- 使用储备后费用正确；
- 资产出售后资产负债表正确；
- 借款还款后负债和利息正确；
- 月结生成快照并锁定期间；
- 重新打开期间后快照变旧；
- 投资转账后总资产和净资产不变；
- PWA 离线打开；
- 导入旧版 JSON 后继续使用。

### 15.3 浏览器测试

桌面：

- 批量草稿界面；
- 储备页面；
- 借款计划表；
- 权益报表；
- 快照比较。

手机：

- 底部导航不遮挡按钮；
- 批量草稿可滚动；
- 安装提示；
- 安全区；
- 输入框和键盘；
- 长表格横向滚动。

离线：

- 关闭网络后重新打开；
- 规则解析可用；
- 模型解析失败回退；
- 本地账本仍能保存。

### 15.4 回归测试

必须继续通过第一版测试：

- 支出借贷平衡；
- 收入；
- 资产购买；
- 折旧；
- 预付摊销；
- 信用卡消费和还款；
- 期初余额；
- 普通冲销；
- 现有规则解析。

---

## 16. 实施顺序

建议按以下顺序完成，避免同时修改过多模块。

### 阶段 1：基础迁移和科目

1. 升级状态版本；
2. 实现迁移；
3. 增加新科目；
4. 增加状态校验；
5. 保证第一版测试通过。

### 阶段 2：核心记账能力

1. 投资转账；
2. 专项储备；
3. 资产出售、报废、减值；
4. 借款计划与还款；
5. 所有者权益；
6. 期间锁定。

### 阶段 3：批量自然语言

1. 文本切分；
2. 多草稿模型；
3. 批量 AI；
4. 批量确认界面；
5. 原子提交；
6. 测试。

### 阶段 4：报表和快照

1. 权益报表；
2. 净资产变动桥；
3. 快照生成；
4. 快照比较；
5. 锁定与重开；
6. 导出。

### 阶段 5：PWA

1. Manifest；
2. 图标；
3. Service Worker；
4. 注册和安装入口；
5. 安全区；
6. 离线测试；
7. 版本更新。

### 阶段 6：浏览器验收和发布

1. 桌面测试；
2. 手机测试；
3. 离线测试；
4. 旧数据迁移；
5. GitHub Pages；
6. README 更新；
7. 发布 GitHub Release。

---

## 17. 验收标准

第二版只有满足以下条件才算完成：

### 17.1 数据兼容

- 第一版 JSON 可以导入；
- 第一版 `localStorage` 自动迁移；
- 迁移后原有报表结果保持合理；
- 不丢失历史交易和资产卡片。

### 17.2 多笔交易

- 一句话可以生成多张草稿；
- 每张草稿可以编辑；
- 可以确认全部或确认选中；
- 任一笔错误不会造成部分入账；
- 确认后报表正确。

### 17.3 PWA

- HTTPS 下可以安装；
- Android 有安装入口；
- iOS 可以添加到主屏幕；
- 离线可以打开；
- 版本更新缓存正确；
- 数据保存失败有提示。

### 17.4 储备

- 存入不进入利润表；
- 使用才确认费用或资产；
- 卡片余额可追溯；
- 净资产拆分正确；
- 储备总额不重复增加净资产。

### 17.5 权益

- 权益组成完整；
- 权益总额等于总资产减总负债；
- 资本性投入和提款不进入利润表；
- 指定用途储备不重复计算。

### 17.6 资产处置

- 出售、报废、减值均可使用；
- 收益和损失正确；
- 处置后停止折旧；
- 资产负债表和现金流量表正确。

### 17.7 借款

- 可以建立三种还款计划；
- 每期本金和利息拆分；
- 还款后负债正确；
- 利息进入利润表；
- 本金不进入费用；
- 未来还款压力可查看。

### 17.8 快照

- 月结生成快照；
- 快照可以查看和导出；
- 锁定期间不能修改；
- 重新打开需要原因；
- 净资产变动桥闭合。

### 17.9 投资转账

- 内部转账目标账户包含投资资产；
- 投资转入分类为投资活动；
- 总资产和净资产不变；
- 利润表不受影响；
- 自然语言和结构化录入均可用。

---

## 18. 交付物

第二版最终应交付：

- 完整源代码；
- 第二版 `README.md`；
- 本升级说明更新版；
- 全部测试；
- PWA 图标和 Manifest；
- GitHub Pages 可部署版本；
- 示例账本；
- 旧版本迁移说明；
- 数据备份和恢复说明；
- 已知限制清单。

---

## 19. 已知边界和后续版本

第二版仍可以不包含：

- 云端数据库；
- 多设备实时同步；
- 用户登录和多家庭权限；
- 银行流水自动导入；
- 收据 OCR；
- 多币种；
- 税务申报；
- 投资组合行情和公允价值自动更新；
- 家庭成员权益法律归属；
- 原生 iOS/Android App。

这些更适合放入 V3 或后续产品化阶段。

---

## 20. 给实施 Codex 的最后要求

实施时请按以下原则执行：

1. 先读现有代码和测试，不要凭空重写。
2. 优先完成状态迁移和核心数据模型。
3. 每完成一个功能立即补测试。
4. 不在模型层直接写账。
5. 不让储备卡片和权益拆分重复计算。
6. 不把借款本金记成费用。
7. 不把投资转账记成普通内部转账现金流。
8. 不以直接删除历史分录代替冲销。
9. 不破坏第一版现有的自然语言表达。
10. 每次修改后运行全部测试，并在桌面和手机尺寸下做浏览器检查。


