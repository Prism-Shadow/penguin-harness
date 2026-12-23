/**
 * A recorded run of Self-Evolution Mode, replayed as the conversation it was: what the person sent,
 * the Agent's short progress lines, and the last message with the answer and the evolution report.
 *
 * A recording is made by `scripts/record-evolution.ts` from a real Trace. It holds the visible
 * messages word for word with the time each one was finished; tool calls are left out, and the
 * waits between messages are what the replay shortens. Everything here is a function of the
 * replay's own time, so a pause, a replay and the finished picture need no state of their own.
 */

export interface RecordedMessage {
  from: "user" | "agent";
  /** When the message was complete, in ms since the run began. */
  at: number;
  /** Markdown and Floe, exactly as in the Trace. */
  text: string;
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
/** Text arrives at this pace, within limits that keep a line visible and a report short. */
const MS_PER_CHAR = 7;
const WRITE_MIN_MS = 400;
const WRITE_MAX_MS = 5000;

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
    if (i > 0) at += i === 1 ? READ_PROMPT_MS : wait;
    const start = at;
    if (message.from === "agent") {
      at += Math.min(WRITE_MAX_MS, Math.max(WRITE_MIN_MS, message.text.length * MS_PER_CHAR));
    }
    return { start, end: at };
  });
  beats.set(recording, made);
  return made;
}

/** How long the replay takes, ms. */
export const replayLength = (recording: Recording): number => beatsOf(recording).at(-1)?.end ?? 0;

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
      text:
        share < 1 ? prefix(message.text, Math.floor(message.text.length * share)) : message.text,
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
