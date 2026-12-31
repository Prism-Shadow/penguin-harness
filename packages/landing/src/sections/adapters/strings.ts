/**
 * The section's own copy, both languages side by side (the site's dictionaries, lib/strings*.ts,
 * hold the rest of the page). Chat apps carry the names readers know them by; model vendors are
 * named the same in both languages.
 */
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { EvolvingApp } from "./algorithms";
import type { ModelInUse, ModelVendor, ThinkingLevel } from "./models";
import type { ChatApp } from "./run";

/** A reply as the agent writes it: a line, then a list whose items may begin with a word in bold. */
export interface Reply {
  head: string;
  /** Whether the first line is the reply's heading. */
  heading: boolean;
  ordered: boolean;
  items: readonly { term?: string; text: string }[];
}

export interface AdaptersStrings {
  title: string;
  lead: string;
  /** The two ends of the conversation, each in a line of its own. */
  chatLine: string;
  modelLine: string;
  /** What the figure shows, for a reader who cannot see it. */
  picture: string;
  /** The list of chat apps to see the conversation in. */
  chatIn: string;
  /** The bot the agent answers as. */
  agent: string;
  bot: string;
  apps: Readonly<Record<ChatApp, string>>;
  film: string;
  models: Readonly<Record<ModelVendor, string>>;
  /** The conversation, as the film has it. */
  rounds: readonly [{ ask: string; reply: Reply }, { ask: string; reply: Reply }];
  spec: {
    api: string;
    cache: string;
    context: string;
    thinking: string;
    price: string;
    caches: Readonly<Record<ModelInUse["cache"], string>>;
    levels: Readonly<Record<ThinkingLevel, string>>;
    cacheRead: string;
    cacheWrite: string;
    output: string;
  };
  demo: string;
}

const VENDORS = {
  anthropic: "Anthropic",
  deepseek: "DeepSeek",
  openai: "OpenAI",
  qwen: "Qwen",
  google: "Gemini",
  moonshot: "Moonshot",
  minimax: "MiniMax",
  zhipu: "Z.AI",
} as const;

const STRINGS: Readonly<Record<SiteLocale, AdaptersStrings>> = {
  zh: {
    // A phone breaks the title at the mark, not inside a word.
    title: "深度适配各家模型\u200b和消息软件",
    lead: "思考等级、Prompt 缓存、上下文长度与计费，按模型逐一适配。",
    chatLine: "Agent 住进你常用的聊天软件",
    modelLine: "模型随时换，对话不断线",
    picture:
      "示意图：消息从聊天软件进入 PenguinHarness 中的同一个对话，由正在使用的模型回答，再发回原聊天。对话中途从 DeepSeek 切换到 Claude，接口、思考等级、Prompt 缓存与价格随之改变。",
    chatIn: "消息软件",
    agent: "客服 Agent",
    bot: "机器人",
    apps: { feishu: "飞书", wechat: "微信", telegram: "Telegram", qq: "QQ" },
    film: "PenguinHarness 中的同一个对话：回答第一个问题后切换模型，再由新模型回答第二个问题",
    models: { ...VENDORS, vllm: "vLLM 本地" },
    rounds: [
      {
        ask: "把今天的客户反馈按主题归类",
        reply: {
          head: "已归为三类：",
          heading: false,
          ordered: false,
          items: [
            { term: "配送", text: "：希望可选送达时段" },
            { term: "退款", text: "：不清楚到账进度" },
            { term: "安装", text: "：说明书缺少图示" },
          ],
        },
      },
      {
        ask: "起草一份给物流团队的改进建议",
        reply: {
          head: "配送改进建议",
          heading: true,
          ordered: true,
          items: [
            { text: "下单时可选送达时段" },
            { text: "发货当天确认送达时间" },
            { text: "改期后自动通知客户" },
          ],
        },
      },
    ],
    spec: {
      api: "接口",
      cache: "Prompt 缓存",
      context: "上下文长度",
      thinking: "思考等级",
      price: "价格，美元 / 百万 Token",
      caches: { automatic: "自动命中", marked: "请求中标记" },
      levels: { none: "关闭", low: "低", medium: "中", high: "高", xhigh: "极高", max: "最高" },
      cacheRead: "缓存命中",
      cacheWrite: "缓存未命中",
      output: "输出",
    },
    demo: "演示",
  },
  en: {
    title: "Deep integration with your models and chat apps",
    lead: "Thinking levels, prompt caching, context length, and pricing are adapted model by model.",
    chatLine: "Your agent lives in the chat apps you already use",
    modelLine: "Switch the model, keep the conversation",
    picture:
      "Diagram: a message from a chat app enters one conversation in PenguinHarness, the model in use answers it, and the reply goes back to the same chat. Mid-conversation the model changes from DeepSeek to Claude, and the API, thinking levels, prompt caching, and price change with it.",
    chatIn: "Chat apps",
    agent: "Support agent",
    bot: "Bot",
    apps: { feishu: "Feishu/Lark", wechat: "WeChat", telegram: "Telegram", qq: "QQ" },
    film: "The same conversation in PenguinHarness: after the first answer the model is switched, and the new one answers the second question",
    models: { ...VENDORS, vllm: "vLLM local" },
    rounds: [
      {
        ask: "Sort today's customer feedback by topic",
        reply: {
          head: "Three topics:",
          heading: false,
          ordered: false,
          items: [
            { term: "Delivery", text: ": want a time slot" },
            { term: "Refunds", text: ": status unclear" },
            { term: "Setup", text: ": needs pictures" },
          ],
        },
      },
      {
        ask: "Draft suggestions for the logistics team",
        reply: {
          head: "Delivery suggestions",
          heading: true,
          ordered: true,
          items: [
            { text: "Offer time slots at checkout" },
            { text: "Confirm the time at dispatch" },
            { text: "Notify customers of changes" },
          ],
        },
      },
    ],
    spec: {
      api: "API",
      cache: "Prompt cache",
      context: "Context length",
      thinking: "Thinking levels",
      price: "Price, USD per million tokens",
      caches: { automatic: "Automatic", marked: "Marked in request" },
      levels: {
        none: "off",
        low: "low",
        medium: "medium",
        high: "high",
        xhigh: "xhigh",
        max: "max",
      },
      cacheRead: "Cache read",
      cacheWrite: "Cache write",
      output: "Output",
    },
    demo: "Demo",
  },
};

export function adaptersStrings(locale: SiteLocale): AdaptersStrings {
  return STRINGS[locale];
}

export interface AlgorithmsStrings {
  title: (count: number) => string;
  lead: string;
  interface: string;
  pairs: string;
  apps: Readonly<Record<EvolvingApp, string>>;
  /** Under the algorithm that has no paper: the harness's own. */
  builtIn: string;
  /** A paper's link, read aloud. */
  paper: (name: string, arxiv: string) => string;
  /** What the picture shows, for assistive technology; its names are read from it. */
  picture: string;
}

const ALGORITHMS: Readonly<Record<SiteLocale, AlgorithmsStrings>> = {
  zh: {
    title: (count) => `${count} 种自进化算法，一个接口即插即用。`,
    lead: "适用于任意 Agent 应用。",
    interface: "统一 RSI 接口",
    pairs: "N 个应用 × N 种算法",
    apps: {
      refund: "退票客服",
      contract: "合同审查",
      data: "数据分析",
      report: "经营周报",
      code: "代码审查",
    },
    builtIn: "内置",
    paper: (name, arxiv) => `${name} 论文，arXiv ${arxiv}`,
    picture: "示意图：任意一种自进化算法都通过统一 RSI 接口接入任意一个应用，应用随之升级版本。",
  },
  en: {
    title: (count) => `${count} self-evolution algorithms plug into one interface.`,
    lead: "They work with any agent app.",
    interface: "One RSI interface",
    pairs: "N apps × N algorithms",
    apps: {
      refund: "Refund support",
      contract: "Contract review",
      data: "Data analysis",
      report: "Weekly report",
      code: "Code review",
    },
    builtIn: "Built in",
    paper: (name, arxiv) => `${name} paper, arXiv ${arxiv}`,
    picture:
      "Diagram: any self-evolution algorithm plugs into the one RSI interface and serves any app, whose version goes up.",
  },
};

export function algorithmsStrings(locale: SiteLocale): AlgorithmsStrings {
  return ALGORITHMS[locale];
}
