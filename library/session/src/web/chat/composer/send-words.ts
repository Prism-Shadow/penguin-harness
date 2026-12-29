/** What the action button is called, and what the empty box says. */
import { S } from "@prismshadow/penguin-web/internal";

import type { MidRunAction } from "../composer-send";

export const sendLabel = (stops: boolean, running: boolean, midRun: MidRunAction): string => {
  if (stops) return S.chat.stop;
  if (!running) return S.chat.send;
  if (midRun === "queue") return S.chat.followUpSend;
  return midRun === "interrupt" ? S.chat.interruptSend : S.chat.steerSend;
};

/** Longest first: the box shows the first that fits its line. The keys are in Send's tooltip. */
export function hintsFor(running: boolean, way: "interrupt" | "followup" | "steer" | null) {
  const c = S.chat;
  const full = !running
    ? [c.inputPlaceholder]
    : way === "interrupt"
      ? [c.interruptPlaceholder, c.interruptPlaceholderShort]
      : way === "followup"
        ? [c.followUpPlaceholder, c.followUpPlaceholderShort]
        : way === "steer"
          ? [c.steerPlaceholder, c.steerPlaceholderShort]
          : [c.inputPlaceholder];
  return [...full, c.inputPlaceholderShort, c.inputPlaceholderShortest];
}
