/**
 * What the figure tells, on the seconds of its film (packages/ui-gallery/scripts/films/scenes/
 * adaptation.mjs): a question comes in from a chat app, the model in use answers it and the reply
 * goes back to the same chat; the conversation then changes its model, and the next question is
 * answered by the other one.
 */
/** In the order an American reader looks for them; the first is the one shown. */
export const CHAT_APPS = ["telegram", "feishu", "wechat", "qq"] as const;
export type ChatApp = (typeof CHAT_APPS)[number];

export type Beat = "ask" | "call" | "answer" | "reply" | "rest" | "change";
export type Round = 0 | 1;

export interface Moment {
  /** Seconds into the film. */
  at: number;
  round: Round;
  beat: Beat;
}

export const MOMENTS: readonly Moment[] = [
  { at: 0.3, round: 0, beat: "ask" },
  { at: 1.1, round: 0, beat: "call" },
  { at: 1.9, round: 0, beat: "answer" },
  { at: 3.3, round: 0, beat: "reply" },
  { at: 3.9, round: 0, beat: "rest" },
  { at: 8.1, round: 0, beat: "change" },
  { at: 8.8, round: 1, beat: "ask" },
  { at: 9.5, round: 1, beat: "call" },
  { at: 10.1, round: 1, beat: "answer" },
  { at: 11.7, round: 1, beat: "reply" },
  { at: 12.3, round: 1, beat: "rest" },
];
/** The finished picture. */
export const LAST = MOMENTS.length - 1;

/** The moment the film is in, as a place in `MOMENTS`; -1 before the first. */
export function momentAt(seconds: number): number {
  return MOMENTS.findLastIndex(({ at }) => at <= seconds);
}

/** Whether a round's question, and its reply, are in the chat by then. */
export function said(moment: number, round: Round): { question: boolean; reply: boolean } {
  const reached = (beat: Beat) =>
    MOMENTS.findIndex((m) => m.round === round && m.beat === beat) <= moment;
  return { question: reached("ask"), reply: reached("rest") };
}

/** Which of the two models is in use: 0 until the change, 1 from there on. */
export function modelInUse(moment: number): 0 | 1 {
  return moment >= MOMENTS.findIndex(({ beat }) => beat === "change") ? 1 : 0;
}

/** Where the light runs at a moment, if it does: on which wire, and whether towards the model. */
export function lightAt(moment: number): { wire: "chat" | "model"; forth: boolean } | null {
  switch (MOMENTS[moment]?.beat) {
    case "ask":
      return { wire: "chat", forth: true };
    case "call":
      return { wire: "model", forth: true };
    case "answer":
      return { wire: "model", forth: false };
    case "reply":
      return { wire: "chat", forth: false };
    default:
      return null;
  }
}
