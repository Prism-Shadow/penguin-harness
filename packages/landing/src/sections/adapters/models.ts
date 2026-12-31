/**
 * The vendors the figure connects to, each with the API its models are called through, and the
 * two models the film's conversation runs on. All of it is what the product does: the APIs are
 * those of MMSP's clients, the rest is the models' rows in the built-in catalog. A model changes
 * here and in the film together.
 */

export const MODEL_VENDORS = [
  "openai",
  "anthropic",
  "google",
  "deepseek",
  "qwen",
  "moonshot",
  "zhipu",
  "minimax",
  "vllm",
] as const;
export type ModelVendor = (typeof MODEL_VENDORS)[number];

export const VENDOR_API: Readonly<Record<ModelVendor, string>> = {
  openai: "Responses",
  anthropic: "Messages",
  google: "Interactions",
  deepseek: "Responses",
  qwen: "Chat Completions",
  moonshot: "Chat Completions",
  zhipu: "Chat Completions",
  minimax: "Responses",
  vllm: "Chat Completions",
};

export type ThinkingLevel = "none" | "low" | "medium" | "high" | "xhigh" | "max";

export interface ModelInUse {
  vendor: ModelVendor;
  name: string;
  levels: readonly ThinkingLevel[];
  /** How a prompt gets into the vendor's cache: by itself, or where the request marks it. */
  cache: "automatic" | "marked";
  /** In thousands of tokens. */
  context: number;
  /** US dollars per million tokens, as the catalog lists them. */
  price: { cacheRead: number; cacheWrite: number; output: number };
}

/** The level the conversation is set to; it stays when the model changes. */
export const THINKING_LEVEL: ThinkingLevel = "high";

export const MODELS_IN_USE: readonly [ModelInUse, ModelInUse] = [
  {
    vendor: "deepseek",
    name: "DeepSeek V4.1 Flash",
    levels: ["none", "low", "high", "max"],
    cache: "automatic",
    context: 1000,
    price: { cacheRead: 0.0057, cacheWrite: 0.29, output: 1.14 },
  },
  {
    vendor: "anthropic",
    name: "Claude Opus 5.5",
    levels: ["low", "medium", "high", "xhigh", "max"],
    cache: "marked",
    context: 1000,
    price: { cacheRead: 0.2, cacheWrite: 5, output: 20 },
  },
];
