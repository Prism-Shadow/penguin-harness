/**
 * The purchases that wait, as people wrote them, and what the form wants to know of each. All of it
 * is sample data. A value that is not in the message is left out: nobody guesses it.
 */
export const FIELDS = ["title", "kind", "amount", "vendor", "reason"] as const;
export type Field = (typeof FIELDS)[number];
export type Form = Record<Field, string>;
export const EMPTY: Form = { title: "", kind: "", amount: "", vendor: "", reason: "" };

export interface Request {
  id: string;
  from: string;
  message: string;
  /** What goes into each field, and the words of the message it was read from. */
  values: Partial<Record<Field, { value: string; read: string }>>;
}

const zh: readonly Request[] = [
  {
    id: "monitors",
    from: "设计部",
    message: "新来的两位同事需要显示器，想买 2 台 27 寸的，样例电脑城报价共 3200 元，本周要用。",
    values: {
      title: { value: "采购显示器 2 台", read: "2 台 27 寸的" },
      kind: { value: "gear", read: "显示器" },
      amount: { value: "3200", read: "3200 元" },
      vendor: { value: "样例电脑城", read: "样例电脑城" },
      reason: { value: "新同事入职使用", read: "新来的两位同事" },
    },
  },
  {
    id: "training",
    from: "客服部",
    message: "申请给 12 位客服安排一天的沟通培训，示例培训中心报价 9600 元，用于提升服务质量。",
    values: {
      title: { value: "客服沟通培训一天", read: "一天的沟通培训" },
      kind: { value: "service", read: "培训" },
      amount: { value: "9600", read: "9600 元" },
      vendor: { value: "示例培训中心", read: "示例培训中心" },
      reason: { value: "提升客服服务质量", read: "提升服务质量" },
    },
  },
  {
    id: "chairs",
    from: "行政部",
    message: "三楼会议室的椅子坏了 6 把，想从样例家具店补齐，报价还在等对方回复。",
    values: {
      title: { value: "补齐会议室椅子 6 把", read: "6 把" },
      kind: { value: "office", read: "椅子" },
      vendor: { value: "样例家具店", read: "样例家具店" },
      reason: { value: "三楼会议室椅子损坏", read: "三楼会议室的椅子坏了" },
    },
  },
  {
    id: "paper",
    from: "财务部",
    message: "打印纸快用完了，请从示例文具店订 20 箱，合计 2400 元，留作本季度备用。",
    values: {
      title: { value: "采购打印纸 20 箱", read: "20 箱" },
      kind: { value: "office", read: "打印纸" },
      amount: { value: "2400", read: "2400 元" },
      vendor: { value: "示例文具店", read: "示例文具店" },
      reason: { value: "本季度备用", read: "本季度备用" },
    },
  },
];

const en: readonly Request[] = [
  {
    id: "monitors",
    from: "Design",
    message:
      "Our two new hires need monitors. Two 27-inch ones from Sample Electronics come to $640. We need them this week.",
    values: {
      title: { value: "Two 27-inch monitors", read: "Two 27-inch ones" },
      kind: { value: "gear", read: "monitors" },
      amount: { value: "640", read: "$640" },
      vendor: { value: "Sample Electronics", read: "Sample Electronics" },
      reason: { value: "For two new hires", read: "two new hires" },
    },
  },
  {
    id: "training",
    from: "Support",
    message:
      "Could we book a one-day communication workshop for 12 agents? Example Training quotes $2,400. It's for better customer service.",
    values: {
      title: { value: "One-day communication workshop", read: "one-day communication workshop" },
      kind: { value: "service", read: "workshop" },
      amount: { value: "2400", read: "$2,400" },
      vendor: { value: "Example Training", read: "Example Training" },
      reason: { value: "Better customer service", read: "better customer service" },
    },
  },
  {
    id: "chairs",
    from: "Office",
    message:
      "Six chairs in the third-floor meeting room are broken. We'd like new ones from Sample Furniture; still waiting on their quote.",
    values: {
      title: { value: "Six meeting room chairs", read: "Six chairs" },
      kind: { value: "office", read: "chairs" },
      vendor: { value: "Sample Furniture", read: "Sample Furniture" },
      reason: { value: "Third-floor chairs are broken", read: "are broken" },
    },
  },
  {
    id: "paper",
    from: "Finance",
    message:
      "We're almost out of printer paper. Please order 20 boxes from Example Stationery, $560 in total, to cover this quarter.",
    values: {
      title: { value: "20 boxes of printer paper", read: "20 boxes" },
      kind: { value: "office", read: "printer paper" },
      amount: { value: "560", read: "$560" },
      vendor: { value: "Example Stationery", read: "Example Stationery" },
      reason: { value: "To cover this quarter", read: "to cover this quarter" },
    },
  },
];

export const REQUESTS = { zh, en };

/** From this amount on finance has a look as well. */
export const LIMIT = { zh: 5000, en: 1000 };
export const amountOf = (text: string) => Number(text.replace(/[,\s]/g, "")) || 0;
/** Who has to agree, in turn; nobody yet while there is no amount. */
export function approversOf(amount: number, lang: "zh" | "en"): readonly ("manager" | "finance")[] {
  if (amount <= 0) return [];
  return amount >= LIMIT[lang] ? ["manager", "finance"] : ["manager"];
}
/** What still has to be filled in before the form can go. */
export const missing = (form: Form): Field[] =>
  FIELDS.filter((field) => (field === "amount" ? amountOf(form.amount) <= 0 : !form[field].trim()));

/** What the Agent does next with a form: the first empty field it can answer. */
export const nextField = (form: Form, request: Request): Field | null =>
  FIELDS.find((field) => !form[field].trim() && request.values[field]) ?? null;
