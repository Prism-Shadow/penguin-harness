/** The model providers the proxy's test asks, as the pages show them. */
import type { ProxyProbeProvider } from "@prismshadow/penguin-server/api";

/** Brand names: identical in every locale, so they are keyed off the server's provider id rather than doubled into both dictionaries. */
export const PROVIDER_LABEL: Readonly<Record<ProxyProbeProvider, string>> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Gemini",
  deepseek: "DeepSeek",
  // GLM's two hosts, named by the one each key comes from: the global endpoint the catalog
  // defaults to, and the mainland one a bigmodel.cn key needs.
  zai: "Z.AI",
  bigmodel: "BigModel",
};

/** The model group whose logo each provider wears, as on the Models page. */
export const MODEL_GROUP: Readonly<Record<ProxyProbeProvider, string>> = {
  openai: "openai",
  anthropic: "anthropic",
  gemini: "google",
  deepseek: "deepseek",
  zai: "zai",
  bigmodel: "bigmodel",
};
