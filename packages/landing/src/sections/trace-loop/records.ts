/**
 * What stands in the Traces: records as PenguinHarness writes them, one a line, with the type the
 * file has and the part of it a reader looks at. The task is staged, a refund support Agent on
 * five cases; the types, their order and the names of the tools are the product's.
 */
export interface TraceRecord {
  type: string;
  text: string;
  /** Where the points were lost: what the Optimizer marks. */
  lost?: boolean;
}

export interface Case {
  name: string;
  /** Whether v1 loses points here. */
  lost: boolean;
  /** The Trace of v1's run and of v2's. */
  records: Record<1 | 2, TraceRecord[]>;
}

const r = (type: string, text = "", lost?: boolean): TraceRecord => ({
  type,
  text,
  ...(lost ? { lost } : {}),
});

/** One turn of the Agent: a request, the tool it calls and what comes back. */
const turn = (call: string, output: string, lost?: boolean) => [
  r("request_begin", "medium"),
  r("tool_call", call),
  r("approval_decision", "allow"),
  r("token_usage"),
  r("request_end", "completed"),
  r("tool_call_output", output, lost),
];

interface Talk {
  name: string;
  /** What the customer writes, message by message. */
  asks: readonly [string, string];
  order: string;
  show: string;
  /** What v1 tells the customer, and v2 where it differs. */
  says: string;
  then?: string;
  lost: boolean;
}

const TALKS: Record<"zh" | "en", readonly Talk[]> = {
  zh: [
    {
      name: "开场前一天退票",
      asks: ["你好，我想退票", "明天的演出能退吗？"],
      order: "A-2071",
      show: "明天 19:30",
      says: "全额退款",
      then: "收手续费",
      lost: true,
    },
    {
      name: "演出改期后退票",
      asks: ["演出改期了", "新日期去不了，怎么退？"],
      order: "A-1984",
      show: "已改期",
      says: "免费退票",
      lost: false,
    },
    {
      name: "两张票只退一张",
      asks: ["我买了两张票", "只退今晚的一张可以吗？"],
      order: "A-2103",
      show: "今天 20:00",
      says: "全额退款",
      then: "收手续费",
      lost: true,
    },
    {
      name: "提前一个月退票",
      asks: ["下个月的票想退", "要收手续费吗？"],
      order: "A-1896",
      show: "下月 12 日",
      says: "免费退票",
      lost: false,
    },
    {
      name: "开场当天退票",
      asks: ["今天临时有事", "晚上的票还能退吗？"],
      order: "A-2118",
      show: "今天 19:30",
      says: "全额退款",
      then: "收手续费",
      lost: true,
    },
  ],
  en: [
    {
      name: "Refund the day before",
      asks: ["Hi, I need a refund", "The show is tomorrow"],
      order: "A-2071",
      show: "tomorrow 7:30 PM",
      says: "Full refund",
      then: "Less the fee",
      lost: true,
    },
    {
      name: "Refund after a new date",
      asks: ["The show has moved", "I can't make the new date"],
      order: "A-1984",
      show: "rescheduled",
      says: "Free refund",
      lost: false,
    },
    {
      name: "Return one of two",
      asks: ["I have two tickets", "Can I return one for tonight?"],
      order: "A-2103",
      show: "today 8:00 PM",
      says: "Full refund",
      then: "Less the fee",
      lost: true,
    },
    {
      name: "Refund a month ahead",
      asks: ["Tickets for next month", "Is there a fee?"],
      order: "A-1896",
      show: "in a month",
      says: "Free refund",
      lost: false,
    },
    {
      name: "Refund on the day",
      asks: ["Something came up", "Can I return tonight's ticket?"],
      order: "A-2118",
      show: "today 7:30 PM",
      says: "Full refund",
      then: "Less the fee",
      lost: true,
    },
  ],
};

const recordsOf = (talk: Talk, version: 1 | 2): TraceRecord[] => [
  r("session_meta", "support-agent"),
  r("task_begin"),
  r("text", talk.asks[0]),
  r("tool_list_ready"),
  ...turn("AGENTS.md", "# Refund support"),
  ...turn("orders.mjs", `${talk.order} paid`),
  r("text", talk.asks[1]),
  r("task_end"),
  r("task_begin"),
  ...turn(`shows.mjs`, talk.show),
  ...(version === 1
    ? turn("fee.mjs", "fee: 0", talk.lost)
    : turn("fee.mjs", talk.lost ? "fee: due" : "fee: 0")),
  r("request_begin", "medium"),
  r("text", (version === 2 && talk.then) || talk.says),
  r("token_usage"),
  r("request_end", "completed"),
  r("task_end"),
];

export const casesFor = (locale: "zh" | "en"): Case[] =>
  TALKS[locale].map((talk) => ({
    name: talk.name,
    lost: talk.lost,
    records: { 1: recordsOf(talk, 1), 2: recordsOf(talk, 2) },
  }));

/** The long conversation Exploration Mode looks back over: what was said, file after file. */
export interface Message {
  who: "user" | "agent";
  text: string;
  /** Seen again and again: what becomes a habit. */
  habit?: boolean;
  /** What the work rests on, and may have changed: it is checked. */
  fact?: boolean;
}
const u = (text: string, more: Partial<Message> = {}): Message => ({ who: "user", text, ...more });
const a = (text: string): Message => ({ who: "agent", text });

const CONVERSATION: Record<"zh" | "en", readonly (readonly Message[])[]> = {
  zh: [
    [
      u("帮我整理这周的退票投诉"),
      a("正在读取投诉邮件。"),
      u("改期的也算进去"),
      a("已加入改期的投诉。"),
      u("有重复的就合并"),
      a("已合并重复的投诉。"),
      u("整理好了吗？"),
      a("整理好了，先说明一下背景……"),
      u("太长了，先说结论", { habit: true }),
      a("结论：多数问题与手续费有关。"),
      u("按这个写一版回复模板"),
    ],
    [
      a("模板已写好，放在 replies.md。"),
      u("再加上改期的情况"),
      a("已加入改期说明。"),
      u("下一步做客服机器人"),
      a("先列出它要回答的问题……"),
      u("结论放第一句", { habit: true }),
      a("明白，先做退票，再做改期。"),
      u("退票规则按官网的来"),
    ],
    [
      a("规则已写入 AGENTS.md。"),
      u("语气再礼貌一点"),
      a("已调整问候和结尾。"),
      u("手机上也看一下"),
      a("手机上的按钮已放大。"),
      u("以后都先给结论，再解释", { habit: true }),
      a("好的，会一直这样做。"),
      u("退票规则最近好像改过", { fact: true }),
    ],
  ],
  en: [
    [
      u("Sort this week's refund complaints"),
      a("Reading the complaints."),
      u("Count the ones about new dates too"),
      a("Added the ones about new dates."),
      u("Merge the duplicates"),
      a("Merged the duplicates."),
      u("Is it ready?"),
      a("It is. First, some background…"),
      u("Too long. Conclusion first", { habit: true }),
      a("Conclusion: most are about the fee."),
      u("Write a reply template from that"),
    ],
    [
      a("The template is in replies.md."),
      u("Add the case of a new date"),
      a("Added a part on new dates."),
      u("Next, build a support bot"),
      a("First, a list of what it has to answer…"),
      u("Put the conclusion first", { habit: true }),
      a("Right. Refunds first, then new dates."),
      u("Use the refund rules on our site"),
    ],
    [
      a("The rules are in AGENTS.md now."),
      u("A little more polite, please"),
      a("Changed the greeting and the close."),
      u("Look at it on a phone too"),
      a("The buttons are larger on phones."),
      u("Always: conclusion, then reasons", { habit: true }),
      a("I will keep to that."),
      u("I think the refund rules changed", { fact: true }),
    ],
  ],
};
export const conversationFor = (locale: "zh" | "en") => CONVERSATION[locale];

/** The Trace file those messages stand in: the Agent's requests around them, then the compaction. */
export const fileOf = (messages: readonly Message[]): TraceRecord[] => [
  r("session_meta", "support-agent"),
  ...messages.flatMap((message) =>
    message.who === "user"
      ? [r("text", message.text)]
      : [
          r("request_begin", "medium"),
          r("text", message.text),
          r("token_usage"),
          r("request_end", "completed"),
        ],
  ),
  r("compaction_begin"),
  r("compaction_end"),
];
