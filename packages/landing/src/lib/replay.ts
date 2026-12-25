/**
 * A recorded run of Self-Evolution Mode, replayed as the conversation it was: what the person sent,
 * the first answer, the Agent's short progress lines with the scores of its rounds, the better answer
 * with its card, and what became of the Agent's version.
 *
 * A recording is made by `scripts/record-evolution.ts` from a real Trace. It holds the visible
 * messages word for word with the time each one was finished; tool calls are left out, and the
 * waits between messages are what the replay shortens. Everything here is a function of the
 * replay's own time, so a pause, a replay and the finished picture need no state of their own.
 */

import type { RunSteps } from "./rsi-loop";

export interface RecordedMessage {
  from: "user" | "agent";
  /** When the message was complete, in ms since the run began. */
  at: number;
  /** Markdown and Floe, exactly as in the Trace. */
  text: string;
  /** Where in `text` an answer to the task stands: the first one, or the better one. */
  answer?: readonly [start: number, end: number];
  /** What was known of the answer in force once this message was read. */
  standing?: Standing;
}

export interface Standing {
  /** Points of 100: the first answer's, then the better one's once the person has it. */
  score: readonly number[];
  /** The Agent's version, then the one it moved up to. */
  version: readonly number[];
}

export interface Recording {
  /** The case it is a run of: a key of `S.evolution.cases`. */
  case: string;
  lang: "zh" | "en";
  /** The model id the run used. */
  model: string;
  /** When the run began, ISO. */
  recordedAt: string;
  /** From the person's message to the report, ms. */
  durationMs: number;
  outcome: "improved" | "rolled_back" | "kept";
  /** How the final answer was checked against the case's known answer; null until it was. */
  checked: string | null;
  /**
   * For a result with no single right answer: how the delivered one did on checks prepared
   * beforehand and kept from the Agent. Shown beside the replay; the checks themselves are not.
   */
  acceptance?: { passed: number; total: number };
  /** What it came to at each step; recordings made before 2026-12-25 do not say. */
  steps?: RunSteps;
  messages: readonly RecordedMessage[];
  /** Made up for development; never in `src/recordings/`. */
  sample?: true;
}

export interface ReplayMessage extends RecordedMessage {
  /** More of the text is to come. */
  streaming: boolean;
}

export interface ReplayFrame {
  messages: readonly ReplayMessage[];
  /** The run's own time at this point of the replay, ms. */
  elapsed: number;
  done: boolean;
}

/** The person's message stands alone this long before the Agent starts. */
const READ_PROMPT_MS = 1800;
/** A wait between two messages, however long it was, takes this much of the replay... */
const WAIT_MS = 1100;
/** ...and all of a run's waits together at most this much: a long run has thirty messages. */
const WAITS_MAX_MS = 16_000;
/** Time to read an answer, and a card with scores, before the next message. */
const READ_ANSWER_MS = 2500;
const READ_CARD_MS = 5000;
/** An answer is folded once it is long; the part below the fold does not take time to arrive. */
const ABOVE_FOLD = 400;
/** Text arrives at this pace, within limits that keep a line visible and a report short. */
const MS_PER_CHAR = 7;
const WRITE_MIN_MS = 400;
const WRITE_MAX_MS = 5000;

/** The characters of a message that arrive unseen, below the fold of its answer. */
function unseen({ answer }: RecordedMessage): readonly [start: number, count: number] {
  if (!answer) return [0, 0];
  const start = Math.min(answer[0] + ABOVE_FOLD, answer[1]);
  return [start, answer[1] - start];
}

/** How long a message is left alone before the next one. */
function pauseAfter(message: RecordedMessage, wait: number): number {
  if (message.from === "user") return READ_PROMPT_MS;
  if (/<Evolution\b[^]*^\s*scores=/m.test(message.text)) return READ_CARD_MS;
  return message.answer ? READ_ANSWER_MS : wait;
}

interface Beat {
  start: number;
  end: number;
}

const beats = new WeakMap<Recording, readonly Beat[]>();

/** When each message starts and is complete, in replay time. */
function beatsOf(recording: Recording): readonly Beat[] {
  const known = beats.get(recording);
  if (known) return known;
  let at = 0;
  const wait = Math.min(WAIT_MS, WAITS_MAX_MS / recording.messages.length);
  const made = recording.messages.map((message, i): Beat => {
    if (i > 0) at += pauseAfter(recording.messages[i - 1]!, wait);
    const start = at;
    if (message.from === "agent") {
      const seen = message.text.length - unseen(message)[1];
      at += Math.min(WRITE_MAX_MS, Math.max(WRITE_MIN_MS, seen * MS_PER_CHAR));
    }
    return { start, end: at };
  });
  beats.set(recording, made);
  return made;
}

/** How long the replay takes, ms. */
export const replayLength = (recording: Recording): number => beatsOf(recording).at(-1)?.end ?? 0;

/** What has arrived of a message after this share of its time. */
function arrived(message: RecordedMessage, share: number): string {
  const [fold, hidden] = unseen(message);
  const seen = Math.floor((message.text.length - hidden) * share);
  return prefix(message.text, seen < fold ? seen : seen + hidden);
}

/** The first `count` UTF-16 units of `text`, never half a character. */
function prefix(text: string, count: number): string {
  const last = text.charCodeAt(count - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? count - 1 : count);
}

/** What the replay shows `t` ms in; any `t` past the end shows it finished. */
export function replayAt(recording: Recording, t: number): ReplayFrame {
  const timing = beatsOf(recording);
  const messages: ReplayMessage[] = [];
  let elapsed = 0;
  for (const [i, message] of recording.messages.entries()) {
    const { start, end } = timing[i]!;
    if (t < start) {
      // The run's clock crosses a shortened wait at an even pace, up to the next message.
      const from = timing[i - 1]?.end ?? 0;
      elapsed += (message.at - elapsed) * (Math.max(0, t - from) / (start - from));
      break;
    }
    const share = end > start ? Math.min(1, (t - start) / (end - start)) : 1;
    messages.push({
      ...message,
      text: share < 1 ? arrived(message, share) : message.text,
      streaming: share < 1,
    });
    elapsed = message.at;
  }
  const done = t >= replayLength(recording);
  return { messages, elapsed: done ? recording.durationMs : elapsed, done };
}

/** `12:05`, or `1:02:05` from an hour on. */
export function clockText(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  const minutes = Math.floor(seconds / 60);
  return minutes < 60
    ? `${minutes}:${two(seconds % 60)}`
    : `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(seconds % 60)}`;
}
