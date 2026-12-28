/**
 * How long a Request's reply was being generated, read back out of its records: the denominator
 * of an output rate. Every reader that times a Request — live, windowed or from the whole
 * Trace — applies this one rule, so they agree.
 *
 * A Request's span holds a person's wait for an approval in two ways. The engine that wrote
 * Traces until 2026-12-22 stopped reading the reply while a call waited for its decision, so the
 * wait is no generation time and comes off. Since then the reply goes on meanwhile, and the span
 * is generation time throughout. The records say which it was: a reply that produced anything
 * while one of its calls waited was not held back.
 *
 * A text record does not say since when it was written, so text behind the call counts as the reply
 * going on. That is always right for a Trace of today; one from before with text behind a call that
 * waited reads long, by that wait.
 */

/** What a reader notes of the open Request. Plain data: a reader may store it. */
export interface ReplyTiming {
  beginMs: number;
  /** Each call decided while the Request was open: when it was made, and when it was decided. */
  waits: [number, number][];
  /** Since when, and until when, each complete record of the reply was being written. */
  produced: [number, number][];
}

export const openReplyTiming = (beginMs: number): ReplyTiming => ({
  beginMs,
  waits: [],
  produced: [],
});

/** Notes a complete text, thinking or tool_call record of the reply, made at `atMs`. */
export function noteProduced(
  timing: ReplyTiming,
  payload: { type?: unknown; started_at?: unknown },
  atMs: number,
): void {
  if (!Number.isFinite(atMs)) return;
  const since =
    payload.type === "text" ? timing.beginMs : Date.parse(String(payload.started_at ?? ""));
  timing.produced.push([Number.isFinite(since) ? since : atMs, atMs]);
}

/** The approval waits that held the reply back, in milliseconds: all of the Request's, or none. */
export function heldBackMs({ waits, produced }: ReplyTiming): number {
  const wentOn = waits.some(([called, decided]) =>
    produced.some(([since, at]) => since < decided && at > called),
  );
  return wentOn ? 0 : waits.reduce((sum, [called, decided]) => sum + (decided - called), 0);
}

/** The Request's span less what held its reply back, never below 0. */
export function generationMs(timing: ReplyTiming, endMs: number): number {
  return Math.max(0, endMs - timing.beginMs - heldBackMs(timing));
}
