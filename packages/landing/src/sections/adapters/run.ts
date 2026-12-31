/**
 * What the canvas plays: one exchange after another. In an exchange a message comes in from a chat
 * app, the agent calls the model in use, the answer streams back and the reply lands in the same
 * chat app. Between two exchanges either the app changes or the model does, never both, so each
 * change reads on its own: the conversation goes on under another model, or the same model answers
 * in another app. The agent is in every exchange and never changes.
 */
export const CHAT_APPS = ["feishu", "telegram", "wechat", "qq"] as const;
export type ChatApp = (typeof CHAT_APPS)[number];

/**
 * The vendors the built-in catalog calls through their own API, then vLLM, which serves a model on
 * the reader's own machine. In the order the agent takes them up, so that two in a row stand
 * apart on the canvas.
 */
export const MODEL_VENDORS = [
  "anthropic",
  "deepseek",
  "vllm",
  "openai",
  "qwen",
  "google",
  "moonshot",
  "minimax",
  "zhipu",
] as const;
export type ModelVendor = (typeof MODEL_VENDORS)[number];

export interface Exchange {
  app: ChatApp;
  model: ModelVendor;
}

/** The exchange at `index`, counted from 0 without end. */
export function exchangeAt(index: number): Exchange {
  return {
    app: CHAT_APPS[Math.floor(index / 2) % CHAT_APPS.length]!,
    model: MODEL_VENDORS[Math.ceil(index / 2) % MODEL_VENDORS.length]!,
  };
}

/**
 * An exchange's beats, in order. `rest` leaves the reply unread in its chat app; in `change` the
 * agent takes up the next exchange's model, or goes on resting when that is the same one.
 */
export const BEATS = ["ask", "call", "answer", "reply", "rest", "change"] as const;
export type Beat = (typeof BEATS)[number];

export interface Moment {
  index: number;
  beat: Beat;
}

export function nextMoment({ index, beat }: Moment): Moment {
  const next = BEATS[BEATS.indexOf(beat) + 1];
  return next ? { index, beat: next } : { index: index + 1, beat: BEATS[0] };
}

/** The model the agent is connected to at a moment. */
export function modelInUse({ index, beat }: Moment): ModelVendor {
  return exchangeAt(beat === "change" ? index + 1 : index).model;
}
