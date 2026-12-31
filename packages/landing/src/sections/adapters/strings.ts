/**
 * The section's own copy, both languages side by side (the site's dictionaries, lib/strings*.ts,
 * hold the rest of the page). Chat apps carry the names readers know them by; model vendors are
 * named the same in both languages.
 */
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import { CHAT_APPS, MODEL_VENDORS } from "./run";
import type { ChatApp, ModelVendor } from "./run";

export interface AdaptersStrings {
  title: string;
  subtitle: readonly string[];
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
    subtitle: [
      "在常用的聊天软件里就能给 Agent 发消息，对话中途也能换模型。",
      "每家模型都走厂商自己的 API，思考等级、Prompt 缓存、上下文长度和成本都跟着模型走。",
    ],
    agent: "你的 Agent",
    apps: { feishu: "飞书", telegram: "Telegram", wechat: "微信", qq: "QQ" },
    models: { ...VENDORS, vllm: "vLLM（本地）" },
    picture: (apps, vendors) =>
      `示意图：消息从${apps}发给你的 Agent，Agent 调用正在使用的模型，再把回复发回同一个聊天。模型可以是${vendors}的，也可以是用 vLLM 在本地部署的。换聊天软件、换模型，Agent 始终是同一个。`,
  },
  en: {
    title: "Deep integration with your models and chat apps",
    subtitle: [
      "Message your agent from the chat apps you already use, and switch models mid-conversation.",
      "Each model runs on its vendor's own API, with thinking levels, prompt caching, context length, and cost to match.",
    ],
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
