/**
 * The section's own copy, both languages side by side (the site's dictionaries, lib/strings*.ts,
 * hold the rest of the page). Chat apps carry the names readers know them by; model vendors are
 * named the same in both languages.
 */
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { EvolvingApp } from "./algorithms";
import { CHAT_APPS, MODEL_VENDORS } from "./run";
import type { ChatApp, ModelVendor } from "./run";

export interface AdaptersStrings {
  title: string;
  lead: string;
  agent: string;
  apps: Readonly<Record<ChatApp, string>>;
  models: Readonly<Record<ModelVendor, string>>;
  /** The picture in words, given its names. */
  picture: (apps: string, vendors: string) => string;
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
    lead: "在飞书、微信等消息软件中使用 Agent，对话中可随时切换模型。思考等级、Prompt 缓存、上下文长度与计费按模型逐一适配。",
    agent: "你的 Agent",
    apps: { feishu: "飞书", telegram: "Telegram", wechat: "微信", qq: "QQ" },
    models: { ...VENDORS, vllm: "vLLM（本地）" },
    picture: (apps, vendors) =>
      `示意图：消息从${apps}发给你的 Agent，Agent 调用正在使用的模型，再把回复发回同一个聊天。模型可以是${vendors}的，也可以是用 vLLM 在本地部署的。换聊天软件、换模型，Agent 始终是同一个。`,
  },
  en: {
    title: "Deep integration with your models and chat apps",
    lead: "Agents run in Feishu/Lark, WeChat, and other chat apps, and can change models mid-conversation. Thinking levels, prompt caching, context length, and pricing are adapted model by model.",
    agent: "Your agent",
    apps: { feishu: "Feishu/Lark", telegram: "Telegram", wechat: "WeChat", qq: "QQ" },
    models: { ...VENDORS, vllm: "vLLM (local)" },
    picture: (apps, vendors) =>
      `Diagram: a message from ${apps} reaches your agent, which calls the model in use and sends the reply back to the same chat. The model can come from ${vendors}, or run locally on vLLM. The chat app and the model change; the agent stays the same.`,
  },
};

export function adaptersStrings(locale: SiteLocale): AdaptersStrings {
  return STRINGS[locale];
}

/** Everything the picture shows, as one text for readers who cannot see it. */
export function pictureText(locale: SiteLocale): string {
  const s = STRINGS[locale];
  const either = new Intl.ListFormat(locale, { type: "disjunction" });
  return s.picture(
    either.format(CHAT_APPS.map((app) => s.apps[app])),
    either.format(MODEL_VENDORS.filter((v) => v !== "vllm").map((v) => s.models[v])),
  );
}

export interface AlgorithmsStrings {
  title: string;
  lead: (count: number) => string;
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
    title: "自进化算法统一适配。",
    lead: (count) => `${count} 种 RSI 算法接入同一接口，适用于任意 Agent 应用。`,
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
    title: "One interface for self-evolution algorithms.",
    lead: (count) => `${count} RSI algorithms work with any agent app.`,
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
