const asset = (id, code, name, category, extra = {}) => ({
  id,
  code,
  name,
  type: "asset",
  category,
  normal: "debit",
  ...extra,
});

const liability = (id, code, name, category) => ({
  id,
  code,
  name,
  type: "liability",
  category,
  normal: "credit",
});

const income = (id, code, name, category) => ({
  id,
  code,
  name,
  type: "income",
  category,
  normal: "credit",
});

const expense = (id, code, name, category) => ({
  id,
  code,
  name,
  type: "expense",
  category,
  normal: "debit",
});

const equity = (id, code, name, category) => ({
  id,
  code,
  name,
  type: "equity",
  category,
  normal: "credit",
});

const contraEquity = (id, code, name, category) => ({
  id,
  code,
  name,
  type: "equity",
  category,
  normal: "debit",
});

export const ACCOUNTS = [
  asset("cash", "1001", "库存现金", "cash", { cashAccount: true, paymentAccount: true }),
  asset("bank", "1002", "银行卡", "cash", { cashAccount: true, paymentAccount: true }),
  asset("wechat", "1003", "微信余额", "cash", { cashAccount: true, paymentAccount: true }),
  asset("alipay", "1004", "支付宝余额", "cash", { cashAccount: true, paymentAccount: true }),
  asset("money_fund", "1005", "货币基金", "cash", { cashAccount: true, paymentAccount: true }),
  asset("reserve_cash", "1006", "专项储备账户", "cash", {
    cashAccount: true,
    paymentAccount: true,
    restrictedCash: true,
  }),
  asset("prepaid_insurance", "1301", "预付保险费", "prepaid"),
  asset("prepaid_rent", "1302", "预付房租", "prepaid"),
  asset("prepaid_education", "1303", "预付学费", "prepaid"),
  asset("prepaid_service", "1304", "预付服务费", "prepaid"),
  asset("fixed_electronics", "1501", "固定资产·电子设备", "fixed_asset"),
  asset("fixed_appliance", "1502", "固定资产·家用电器", "fixed_asset"),
  asset("fixed_furniture", "1503", "固定资产·家具", "fixed_asset"),
  asset("fixed_vehicle", "1504", "固定资产·交通工具", "fixed_asset"),
  asset("fixed_renovation", "1505", "固定资产·装修改良", "fixed_asset"),
  asset("fixed_other", "1506", "固定资产·其他耐用品", "fixed_asset"),
  asset("accumulated_depreciation", "1591", "累计折旧", "contra_asset", {
    normal: "credit",
    isContra: true,
  }),
  asset("accumulated_impairment", "1592", "累计资产减值", "contra_asset", {
    normal: "credit",
    isContra: true,
  }),
  asset("investment_asset", "1701", "投资资产", "investment"),
  liability("credit_card", "2001", "信用卡待还", "short_debt"),
  liability("loan", "2101", "长期借款", "long_debt"),
  liability("other_payable", "2201", "其他应付款", "other_liability"),
  equity("opening_equity", "3001", "期初净资产", "equity"),
  equity("equity_retained", "3002", "累计留存结余", "equity"),
  equity("equity_revaluation", "3003", "资产重估储备", "equity"),
  equity("equity_contribution", "3004", "资本性投入", "equity"),
  contraEquity("equity_withdrawal", "3005", "资本性提款", "contra_equity"),
  equity("equity_adjustment", "3006", "会计调整", "equity"),
  income("salary_income", "4001", "工资收入", "labor"),
  income("bonus_income", "4002", "奖金收入", "labor"),
  income("business_income", "4003", "经营与副业收入", "business"),
  income("interest_income", "4201", "利息和股息", "property"),
  income("gift_income", "4301", "礼金及其他收入", "other"),
  income("asset_disposal_gain", "4302", "资产处置收益", "other"),
  income("other_income", "4309", "其他收入", "other"),
  expense("food", "5001", "食品餐饮", "food"),
  expense("housing", "5101", "居住", "housing"),
  expense("transport", "5201", "交通", "transport"),
  expense("communications", "5301", "通讯网络", "communications"),
  expense("daily_goods", "5401", "日用品", "daily"),
  expense("clothing", "5501", "服饰美容", "clothing"),
  expense("health", "5601", "医疗健康", "health"),
  expense("education", "5701", "教育成长", "education"),
  expense("family", "5751", "家庭育儿与赡养", "family"),
  expense("insurance", "5761", "保险保障", "insurance"),
  expense("leisure", "5771", "休闲娱乐", "leisure"),
  expense("travel", "5781", "旅行", "travel"),
  expense("social", "5791", "社交人情", "social"),
  expense("digital", "5801", "数字服务", "digital"),
  expense("tax", "5811", "税费行政", "tax"),
  expense("work", "5821", "工作经营", "work"),
  expense("other_expense", "5831", "其他生活支出", "other"),
  expense("asset_disposal_loss", "6101", "资产处置损失", "nonrecurring"),
  expense("asset_impairment_loss", "6102", "资产减值损失", "nonrecurring"),
  expense("depreciation_expense", "5901", "折旧费用", "depreciation"),
  expense("amortization_expense", "5902", "摊销费用", "amortization"),
  expense("interest_expense", "6001", "利息和手续费", "financing"),
  expense("loan_fee_expense", "6002", "借款手续费", "financing"),
];

export const ACCOUNT_MAP = new Map(ACCOUNTS.map((account) => [account.id, account]));

export const PAYMENT_ACCOUNTS = ACCOUNTS.filter(
  (account) => account.paymentAccount || account.id === "credit_card",
);

export const CASH_ACCOUNT_IDS = new Set(
  ACCOUNTS.filter((account) => account.cashAccount).map((account) => account.id),
);

export const EXPENSE_ACCOUNTS = ACCOUNTS.filter(
  (account) =>
    account.type === "expense" &&
    !["depreciation", "amortization", "financing"].includes(account.category),
);

export const INCOME_ACCOUNTS = ACCOUNTS.filter((account) => account.type === "income");

export const LIABILITY_ACCOUNTS = ACCOUNTS.filter((account) => account.type === "liability");

export const INVESTMENT_ACCOUNTS = ACCOUNTS.filter(
  (account) => account.category === "investment",
);

export const TRANSFER_TARGET_ACCOUNTS = ACCOUNTS.filter(
  (account) => account.category === "cash" || account.category === "investment",
);

export const EQUITY_ACCOUNTS = ACCOUNTS.filter((account) => account.type === "equity");

export const ASSET_CLASSES = {
  electronics: {
    label: "电子设备",
    accountId: "fixed_electronics",
    defaultMonths: 36,
  },
  appliance: {
    label: "家用电器",
    accountId: "fixed_appliance",
    defaultMonths: 96,
  },
  furniture: {
    label: "家具",
    accountId: "fixed_furniture",
    defaultMonths: 96,
  },
  vehicle: {
    label: "交通工具",
    accountId: "fixed_vehicle",
    defaultMonths: 96,
    defaultResidualPercent: 25,
  },
  renovation: {
    label: "装修改良",
    accountId: "fixed_renovation",
    defaultMonths: 84,
  },
  other: {
    label: "其他耐用品",
    accountId: "fixed_other",
    defaultMonths: 60,
  },
};

export const PREPAID_TYPES = {
  insurance: {
    label: "保险",
    assetAccountId: "prepaid_insurance",
    expenseAccountId: "insurance",
    defaultMonths: 12,
  },
  rent: {
    label: "房租",
    assetAccountId: "prepaid_rent",
    expenseAccountId: "housing",
    defaultMonths: 12,
  },
  education: {
    label: "学费或课程",
    assetAccountId: "prepaid_education",
    expenseAccountId: "education",
    defaultMonths: 12,
  },
  service: {
    label: "其他服务",
    assetAccountId: "prepaid_service",
    expenseAccountId: "digital",
    defaultMonths: 12,
  },
};

export const EXPENSE_KEYWORDS = {
  food: ["早饭", "午饭", "晚饭", "餐饮", "外卖", "咖啡", "奶茶", "餐厅", "食材", "买菜", "零食"],
  housing: ["房租", "物业", "水费", "电费", "燃气", "取暖", "维修", "保洁", "家政"],
  transport: ["打车", "地铁", "公交", "加油", "充电", "停车", "过路", "保养", "车险"],
  communications: ["手机", "宽带", "流量", "话费"],
  daily_goods: ["日用品", "纸巾", "清洁", "厨具", "耗材"],
  clothing: ["衣服", "鞋", "包", "理发", "美容", "化妆"],
  health: ["医院", "药", "体检", "牙", "门诊", "康复"],
  education: ["课程", "书", "学费", "考试", "培训", "兴趣班"],
  family: ["育儿", "托育", "老人", "赡养", "家庭"],
  insurance: ["保险", "保费"],
  leisure: ["电影", "演出", "游戏", "健身", "运动", "娱乐"],
  travel: ["旅行", "旅游", "酒店", "机票", "门票"],
  social: ["礼物", "红包", "聚会", "请客", "捐赠"],
  digital: ["会员", "软件", "订阅", "云存储", "音视频", "ai"],
  tax: ["税", "罚款", "证件", "手续费"],
  work: ["办公", "差旅", "工作", "业务"],
  other_expense: ["其他"],
};

export function accountById(id) {
  return ACCOUNT_MAP.get(id);
}

export function accountName(id) {
  return ACCOUNT_MAP.get(id)?.name || id;
}
