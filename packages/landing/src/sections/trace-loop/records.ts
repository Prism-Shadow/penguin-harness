/**
 * What stands on the tapes: records of a Trace as PenguinHarness writes them, in their order, and
 * of its many types the three a reader looks for: what was said, what was called, what came back.
 * The task is staged, a refund support Agent on five cases.
 */
import type { TapeLine } from "./tapes";

export interface Case {
  /** Whether v1 loses points here. */
  lost: boolean;
  /** The Trace of v1's run and of v2's; the last two records are the question and the answer. */
  runs: Record<1 | 2, readonly TapeLine[]>;
}

const user = (text: string): TapeLine => ({ text, bright: true });
const agent = (text: string): TapeLine => ({ text });
const call = (text: string): TapeLine => ({ kind: "tool_call", text });
const back = (text: string): TapeLine => ({ kind: "tool_call_output", text });

interface Talk {
  hello: string;
  order: string;
  asks: string;
  /** What v1 answers, and v2 where it differs. */
  says: string;
  then?: string;
}
const TALKS: Record<"zh" | "en", { asksBack: string; talks: readonly Talk[] }> = {
  zh: {
    asksBack: "请提供订单号",
    talks: [
      {
        hello: "你好，我想退票",
        order: "A-2071",
        asks: "明天的票能退吗？",
        says: "可以，全额退款",
        then: "可以，收手续费",
      },
      { hello: "演出改期了", order: "A-1984", asks: "新日期去不了", says: "可以，免费退票" },
      {
        hello: "我买了两张票",
        order: "A-2103",
        asks: "今晚的退一张",
        says: "可以，全额退款",
        then: "可以，收手续费",
      },
      { hello: "你好", order: "A-1896", asks: "下个月的票想退", says: "可以，免费退票" },
      {
        hello: "临时有事",
        order: "A-2118",
        asks: "今天的票能退吗？",
        says: "可以，全额退款",
        then: "可以，收手续费",
      },
    ],
  },
  en: {
    asksBack: "Your order number?",
    talks: [
      {
        hello: "Hi, I need a refund",
        order: "A-2071",
        asks: "It's for tomorrow",
        says: "Yes, a full refund",
        then: "Yes, less the fee",
      },
      {
        hello: "The show has moved",
        order: "A-1984",
        asks: "I can't make it",
        says: "Yes, free of charge",
      },
      {
        hello: "I have two tickets",
        order: "A-2103",
        asks: "Return one, tonight",
        says: "Yes, a full refund",
        then: "Yes, less the fee",
      },
      { hello: "Hello", order: "A-1896", asks: "It's next month", says: "Yes, free of charge" },
      {
        hello: "Something came up",
        order: "A-2118",
        asks: "The show is today",
        says: "Yes, a full refund",
        then: "Yes, less the fee",
      },
    ],
  },
};

export const casesFor = (locale: "zh" | "en"): Case[] => {
  const { asksBack, talks } = TALKS[locale];
  return talks.map(({ hello, order, asks, says, then }) => {
    const run = (answer: string) => [
      call("AGENTS.md"),
      back("# Refunds"),
      user(hello),
      agent(asksBack),
      user(order),
      call("orders.mjs"),
      back("paid"),
      call("shows.mjs"),
      back("found"),
      user(asks),
      agent(answer),
    ];
    return { lost: then !== undefined, runs: { 1: run(says), 2: run(then ?? says) } };
  });
};

/**
 * The long conversation Exploration Mode looks back over. Marked is what was asked for again and
 * again, and becomes a habit.
 */
const u = (text: string, marked?: boolean): TapeLine => ({
  text,
  bright: true,
  ...(marked && { marked }),
});
const CONVERSATION: Record<"zh" | "en", readonly TapeLine[]> = {
  zh: [
    u("帮我整理这周的退票投诉"),
    agent("正在读取投诉邮件。"),
    u("改期的也算进去"),
    agent("已加入改期的投诉。"),
    u("整理好了吗？"),
    agent("整理好了，先说明一下背景……"),
    u("太长了，先说结论", true),
    agent("结论：多数问题与手续费有关。"),
    u("下一步做客服机器人"),
    agent("先列出它要回答的问题……"),
    u("结论放第一句", true),
    agent("明白，先做退票，再做改期。"),
    u("手机上也看一下"),
    agent("手机上的按钮已放大。"),
    u("以后都先给结论，再解释", true),
  ],
  en: [
    u("Sort this week's refund complaints"),
    agent("Reading the complaints."),
    u("Count the ones about new dates too"),
    agent("Added the ones about new dates."),
    u("Is it ready?"),
    agent("It is. First, some background…"),
    u("Too long. Conclusion first", true),
    agent("Conclusion: most are about the fee."),
    u("Next, build a support bot"),
    agent("First, a list of what it has to answer…"),
    u("Put the conclusion first", true),
    agent("Right. Refunds first, then new dates."),
    u("Look at it on a phone too"),
    agent("The buttons are larger on phones."),
    u("Conclusion first, always", true),
  ],
};
const WEB: Record<"zh" | "en", readonly TapeLine[]> = {
  zh: [
    { text: "nodejs.org", bright: true },
    { text: "Node.js 版本发布计划" },
    { text: "22 维护期长期支持版" },
    { text: "github.com", bright: true },
    { text: "release-notes" },
    { text: "支持到 2028 年 4 月" },
    { text: "npmjs.com", bright: true },
    { text: "版本与发布日期" },
    { text: "engines: node >= 24" },
    { text: "endoflife.date", bright: true },
    { text: "Node.js 20 已停止维护", marked: true },
    { text: "最后更新：2026 年 4 月" },
    { text: "nodejs.org", bright: true },
    { text: "下载" },
    { text: "Node.js 24 是长期支持版", bright: true, marked: true },
  ],
  en: [
    { text: "nodejs.org", bright: true },
    { text: "Node.js release schedule" },
    { text: "22 is in maintenance" },
    { text: "github.com", bright: true },
    { text: "release notes" },
    { text: "Supported until April 2028" },
    { text: "npmjs.com", bright: true },
    { text: "Versions and dates" },
    { text: "engines: node >= 24" },
    { text: "endoflife.date", bright: true },
    { text: "Node.js 20 has reached its end", marked: true },
    { text: "Last updated in April 2026" },
    { text: "nodejs.org", bright: true },
    { text: "Downloads" },
    { text: "Node.js 24 is the LTS version", bright: true, marked: true },
  ],
};

const PROJECTS: Record<"zh" | "en", readonly TapeLine[]> = {
  zh: [
    { text: "~/projects", bright: true },
    { text: "ticket-shop" },
    { text: "README.md" },
    { text: "seat-map", bright: true },
    { text: "AGENTS.md" },
    { text: "接口返回统一格式" },
    { text: "ticket-shop", bright: true },
    { text: "src/orders" },
    { text: "金额字段 amount_cents", marked: true },
    { text: "src/refunds" },
    { text: "单位：分", marked: true },
    { text: "ticket-shop", bright: true },
    { text: "AGENTS.md" },
    { text: "金额统一以分为单位", bright: true, marked: true },
  ],
  en: [
    { text: "~/projects", bright: true },
    { text: "ticket-shop" },
    { text: "README.md" },
    { text: "seat-map", bright: true },
    { text: "AGENTS.md" },
    { text: "One format for replies" },
    { text: "ticket-shop", bright: true },
    { text: "src/orders" },
    { text: "amount_cents", marked: true },
    { text: "src/refunds" },
    { text: "unit: cents", marked: true },
    { text: "ticket-shop", bright: true },
    { text: "AGENTS.md" },
    { text: "Amounts are in cents", bright: true, marked: true },
  ],
};

const OTHER_HARNESSES: Record<"zh" | "en", readonly TapeLine[]> = {
  zh: [
    { text: "Claude Code", bright: true },
    { text: "先搭订单查询" },
    { text: "已完成，测试通过。" },
    { text: "Codex", bright: true },
    { text: "给查询加上缓存" },
    { text: "已加，十分钟过期。" },
    { text: "Claude Code", bright: true },
    { text: "能直接改订单吗？" },
    { text: "可以，但有风险……" },
    { text: "不要改，只读", marked: true },
    { text: "已改为只读。" },
    { text: "Codex", bright: true },
    { text: "退款怎么提交？" },
    { text: "订单接口只读", bright: true, marked: true },
  ],
  en: [
    { text: "Claude Code", bright: true },
    { text: "Build the order lookup" },
    { text: "Done, tests pass." },
    { text: "Codex", bright: true },
    { text: "Cache the lookup" },
    { text: "Cached for ten minutes." },
    { text: "Claude Code", bright: true },
    { text: "Can it change orders?" },
    { text: "It can, with a risk…" },
    { text: "No, read only", marked: true },
    { text: "Read only now." },
    { text: "Codex", bright: true },
    { text: "How is a refund sent?" },
    { text: "Orders are read only", bright: true, marked: true },
  ],
};

/**
 * The places Exploration Mode can dig in; a tape ends with what was found there. `brief` is the
 * place and the finding where there is no room for more.
 */
const PLACES = {
  talk: {
    name: { zh: "长对话", en: "Long conversation" },
    lines: CONVERSATION,
    brief: { zh: ["长对话", "习惯"], en: ["Chat", "Habit"] },
  },
  projects: {
    name: { zh: "本机项目", en: "Projects here" },
    lines: PROJECTS,
    brief: { zh: ["本机项目", "约定"], en: ["Projects", "Rule"] },
  },
  harnesses: {
    name: { zh: "Claude Code 与 Codex", en: "Claude Code, Codex" },
    lines: OTHER_HARNESSES,
    brief: { zh: ["其他 Agent", "决定"], en: ["Other agents", "Decision"] },
  },
  web: {
    name: { zh: "互联网", en: "The web" },
    lines: WEB,
    brief: { zh: ["互联网", "新版本"], en: ["Web", "Version"] },
  },
};
export type Place = keyof typeof PLACES;
/**
 * The ones the page shows, from left to right: only what plugins/explore really reads. The
 * words about them (strings.ts) follow this list.
 */
export const DUG: readonly Place[] = ["talk", "web"];

export const sourcesFor = (locale: "zh" | "en", places = DUG) =>
  places.map((id) => ({
    name: PLACES[id].name[locale],
    lines: PLACES[id].lines[locale],
    brief: PLACES[id].brief[locale],
  }));

/** What a tape on a phone has room for, a word or two. */
const SHORT: Record<string, string> = {
  "AGENTS.md": "AGENTS",
  "# Refunds": "Refunds",
  "orders.mjs": "orders",
  "shows.mjs": "shows",
  "你好，我想退票": "想退票",
  演出改期了: "改期了",
  我买了两张票: "两张票",
  临时有事: "有事",
  "明天的票能退吗？": "明天的",
  新日期去不了: "去不了",
  今晚的退一张: "今晚的",
  下个月的票想退: "下个月",
  "今天的票能退吗？": "今天的",
  请提供订单号: "订单号？",
  "可以，全额退款": "全额退款",
  "可以，免费退票": "免费退票",
  "Hi, I need a refund": "A refund",
  "The show has moved": "It moved",
  "I have two tickets": "2 tickets",
  "Something came up": "Hi",
  "It's for tomorrow": "It's soon",
  "I can't make it": "Can't go",
  "Return one, tonight": "Tonight",
  "It's next month": "Later",
  "The show is today": "Today",
  "Your order number?": "Order?",
  "Yes, a full refund": "Refund",
  "Yes, free of charge": "Free",
};
export const shortly = (lines: readonly TapeLine[]): TapeLine[] =>
  lines.map(({ text, bright }) => ({ text: SHORT[text] ?? text, ...(bright && { bright }) }));
