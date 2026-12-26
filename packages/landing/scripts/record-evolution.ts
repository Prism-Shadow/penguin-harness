/**
 * Turns one real run of Self-Evolution Mode into the data the home page replays.
 *
 *   node scripts/record-evolution.ts --run <EVOLVE.json> --traces <dir> --case <id> --out <file>
 *                                    [--checked "<how the final answer was checked>"]
 *                                    [--pool <file> --outputs <file>]
 *
 * `--traces` is the Agent's `traces/` folder or any folder that holds the Session's Trace files. The
 * run's own folder `evolve/<run>/` has to lie beside its EVOLVE.json, as the mode left it.
 *
 * It only leaves things out: tool calls and their output, thinking, the harness's own messages and
 * the time between messages. What is left is word for word what the Trace says. Where the text could
 * not be published as it is (a path of the machine it ran on), or its figures are not the run's,
 * the script stops; it never repairs a recording. A run that did not improve is recorded like any
 * other. It also marks where in a message an answer stands (the first one, and the better one), found
 * by comparing with the answer that was scored. Of an answer that comes with a program the mode may
 * have left sentences out, never added one.
 *
 * A file under `src/recordings/` is on the page, so writing one there needs `--checked`: someone
 * has compared the final answer with the case's known answer. The run also has to have been given the
 * case's present text. The refund bot has no single right
 * answer; its recording says instead how many of the hidden conversations the delivered bot passed.
 * That count comes from `--pool` and `--outputs` (see `measure-program.ts`), and so does the reason
 * to turn a program down that is not really better than the first one.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { measure, runFolder } from "./measure-program.ts";
import type { Gain } from "./measure-program.ts";
import type { RecordedMessage, Recording, Standing } from "../src/lib/replay";
import type { RunSteps } from "../src/lib/rsi-loop";

interface TraceRecord {
  timestamp: string;
  type: string;
  origin?: unknown[];
  payload: {
    type?: string;
    role?: string;
    sender?: string;
    text?: string;
    model_id?: string;
  };
}

interface Score {
  total: number;
}

/** What is read of a run's EVOLVE.json. */
export interface EvolveRun {
  run: string;
  status: string;
  outcome?: string;
  session: string;
  language: "zh" | "en";
  request: string;
  offered_at: string;
  agent?: { from: number | string; to: number | string };
  /** The case the Agent was improved on. */
  at?: number;
  /** The step whose answer the person has in the end; the first answer is "base". */
  best?: string;
  /** What went wrong in the mode's own scripts, also where the run got over it. */
  faults?: { error: string }[];
  cases: {
    base?: string;
    first?: { score: Score };
    start_score?: Score;
    rounds?: {
      step: string;
      from: string;
      same_as?: string;
      scored?: boolean;
      lost?: boolean;
      unchanged?: boolean;
      /** It did better than the best before it. */
      helped?: boolean;
      score?: Score;
    }[];
    /** Each time a better result was tested again, by two judges who had not seen it. */
    confirmations?: {
      step: string;
      passed: boolean;
      scores: Record<string, Score>;
      /** Only for a program: its tests that nobody had seen. */
      tally?: { of: number; won: number; lost: number };
    }[];
    confirmed?: { scores: Record<string, Score> };
    /** Only once two judges have confirmed that a later answer is better. */
    gain?: object;
  }[];
  /** The points on another task, without and with what was learned. */
  check?: { from: number; to: number };
}

/** Cases whose result is a program: it is run on fixed trials instead of compared with one answer. */
const PROGRAM_CASES: readonly string[] = ["refund-bot"];

/** SHA-256 of the text of each case, which the page's runs have to be made with. */
const REQUESTS: Readonly<Record<string, string>> = {
  "refund-bot.zh": "806c5673c20ccd17b6473f0a25d8d3944a65bd176e86ff341be65061eeb78b7c",
  "refund-bot.en": "a7274c4962b2ae8648447dd98a822bf07029d28310e023efb55a97ec7ed6dab0",
  "settlement.zh": "e145fe9ab7bbe41e990203251c30cdcabdc84f972aa2cc2f18024889d5517923",
  "settlement.en": "6a5afc8b6bcd95aa204acd780a5ca0393f7eaafcc6d988605bbd73f9af018d27",
  "fare.zh": "d3b6dd7af812fb1180609d990a94795e9c68637ee2fad9d1a993121291d5581d",
  "fare.en": "ab1a01a32e5e1902e6467fdfd3817a90944b4f728618c3a93e834b8f77d22875",
  "day-trip.zh": "f723891b4ca7edf499a03d83d877b85d7633646de8626e7694c7bb972d73be45",
  "day-trip.en": "02d9b67a8f458ddbdf30e6c907dc13c8771369878285ba4378341468abd8acc2",
};

/** What a public page must not carry: a home folder, an address, a key. */
const PRIVATE = [
  /(?:\/home\/|\/Users\/|\/root\/|[A-Z]:\\+Users\\+)[^\s"'`)]*/g,
  /[\w.+-]+@[\w-]+\.[\w.]+/g,
  /\bsk-[\w-]{8,}/g,
];

/** The visible words of the conversation, each once: a compaction repeats earlier ones. */
function visibleMessages(records: readonly TraceRecord[]) {
  const seen = new Set<string>();
  return records.flatMap((r) => {
    const { type, role, sender, text = "" } = r.payload;
    if (r.type !== "model_msg" || type !== "text" || r.origin?.length || !text.trim()) return [];
    if (role !== "assistant" && (role !== "user" || sender === "harness")) return [];
    const key = `${r.timestamp} ${role} ${text}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [
      { from: role === "user" ? ("user" as const) : ("agent" as const), text, time: r.timestamp },
    ];
  });
}

/** What an attribute of a message's `<Evolution>` card says; undefined when it has none. */
function shown(text: string, name: string): unknown {
  const card = /<Evolution\b[^]*?^\/>$/m.exec(text)?.[0] ?? "";
  const value = new RegExp(`^\\s*${name}=(?:\\{(.*)\\}|(".*"))$`, "m").exec(card);
  return value ? JSON.parse(value[1] ?? value[2]!) : undefined;
}

/** The totals a card shows, one for each result. */
const shownTotals = (text: string) =>
  (shown(text, "scores") as { total?: boolean; values: number[] }[] | undefined)?.find(
    (row) => row.total,
  )?.values;

/** The total of the result a card names as the one in use. */
function shownBest(text: string): number {
  const total =
    shownTotals(text)?.[
      (shown(text, "versions") as string[]).indexOf(shown(text, "best") as string)
    ];
  if (total === undefined) throw new Error("the card does not say how the better answer scored");
  return total;
}

/**
 * The totals the run comes to: the first result and each scored round. Where the two judges who
 * confirm a gain have scored a result, theirs count.
 */
function totalsOf({ cases, outcome, at = 0 }: EvolveRun): number[] {
  const {
    base = "base",
    first,
    start_score,
    rounds = [],
    confirmed,
  } = cases[outcome === "kept" ? 0 : at]!;
  const totals: Record<string, number | undefined> = {
    [base]: (confirmed?.scores[base] ?? start_score ?? first?.score)?.total,
  };
  for (const { step, from, same_as, unchanged, score } of rounds.filter((r) => r.scored && !r.lost))
    totals[step] =
      confirmed?.scores[step]?.total ?? (unchanged ? totals[same_as ?? from] : score?.total);
  return Object.values(totals) as number[];
}

const SENTENCE = /.+?(?:[。！？；]+|[.!?]+(?=\s|$)|$)/gu;
const squeezed = (value: string) => value.replace(/\s+/g, "");

/**
 * Where `answer` stands in `text`, blanks aside: the agent copies it from the run's files. With
 * `cut` it may also stand at the beginning of `text` with some of its sentences left out.
 */
export function placeOf(answer: string, text: string, cut = false): [number, number] | undefined {
  const places = [...text.matchAll(/\S/g)].map((m) => m.index);
  const all = squeezed(text);
  const words = squeezed(answer);
  const place = (from: number, length: number): [number, number] | undefined =>
    length > 0 && from >= 0 ? [places[from]!, places[from + length - 1]! + 1] : undefined;
  const whole = place(all.indexOf(words), words.length);
  if (whole || !cut) return whole;
  let end = 0;
  for (const sentence of answer.split("\n").flatMap((line) => line.match(SENTENCE) ?? [])) {
    // Before a sentence that was left out a semicolon has become a full stop.
    const said = [squeezed(sentence), squeezed(sentence).replace(/；$/, "。")];
    if (said.some((s) => all.startsWith(s, end))) end += said[0]!.length;
  }
  return place(0, end);
}

/** Whether a text names this number, and not only a longer one that contains it. */
const names = (text: string, n: number) =>
  new RegExp(`(?<![\\d.])${String(n).replace(".", "\\.")}(?!\\.?\\d)`).test(text);

/**
 * Marks from which message on the person knew what: the first answer's points when they are first
 * told, the later one's with that answer, the version at the end. A later answer whose gain was not
 * confirmed has its own points and no rise. Points of a harder task are not this answer's, so they
 * are left out.
 */
function markStanding(run: EvolveRun, messages: RecordedMessage[], scored: RecordedMessage): void {
  const version = [...new Set([Number(run.agent!.from), Number(run.agent!.to)])];
  const first = run.cases[0]!.first!.score.total;
  const totals = run.outcome === "kept" || (run.at ?? 0) > 0 ? [first] : totalsOf(run);
  const later = run.best !== undefined && run.best !== "base" ? [shownBest(scored.text)] : [];
  const score = later.length > 0 && !run.cases[0]!.gain ? later : [totals[0]!, ...later];
  const at = messages.findIndex((m) => m.answer);
  const told = messages.find((m, i) => i > at && m.from === "agent" && names(m.text, first));
  const stands = (message: RecordedMessage | undefined, standing: Standing) => {
    if (message) message.standing = standing;
  };
  stands(told, { score: [first], version: version.slice(0, 1) });
  if (later.length > 0) stands(scored, { score, version: version.slice(0, 1) });
  stands(messages.at(-1), { score, version });
}

/** What the run came to at each of the five steps of a loop, from its own record. */
export function stepsOf(run: EvolveRun, readyMs: number): RunSteps {
  const harder = run.outcome !== "kept" && (run.at ?? 0) > 0;
  const own = run.cases[harder ? run.at! : 0]!;
  const { base = "base", rounds = [], confirmations = [] } = own;
  const better = rounds.flatMap((r) => (r.helped && r.score ? [r.score.total] : []));
  const last = confirmations.at(-1);
  return {
    readyMs,
    score: (own.start_score ?? own.first!.score).total,
    ...(harder ? { harder: true as const } : {}),
    rounds: rounds.length,
    best: better.length > 0 ? Math.max(...better) : null,
    retest: last
      ? {
          passed: last.passed,
          scores: [last.scores[base]!.total, last.scores[last.step]!.total],
          ...(last.tally
            ? { tests: { of: last.tally.of, won: last.tally.won, lost: last.tally.lost } }
            : {}),
        }
      : null,
    other: run.check ? [run.check.from, run.check.to] : null,
    version: [Number(run.agent!.from), Number(run.agent!.to)],
  };
}

/** `answers` holds the answers the run froze, by step. */
export function toRecording(
  run: EvolveRun,
  records: readonly TraceRecord[],
  id: string,
  answers: Readonly<Record<string, string>>,
  checked: string | null = null,
): Recording {
  if (run.status !== "done") throw new Error(`the run is "${run.status}", not finished`);
  const said = visibleMessages(records);
  // The run's own message is the last one the person sent before the mode opened the run.
  const first = said.findLastIndex(
    (m) => m.from === "user" && m.time <= run.offered_at && run.request.startsWith(m.text.trim()),
  );
  if (first < 0) throw new Error("the message that started the run is not in these Traces");
  const last = said.findLastIndex((m) => m.from === "agent" && m.text.includes("<Evolution"));
  if (last < first) throw new Error("the run's report is not in these Traces");

  const began = Date.parse(said[first]!.time);
  const messages: RecordedMessage[] = said
    .slice(first, last + 1)
    .map(({ from, time, text }) => ({ from, at: Date.parse(time) - began, text }));

  // One report, or two: the better result with its scores, and later what became of the version.
  const report = messages.at(-1)!;
  const cut = PROGRAM_CASES.includes(id);
  const scored = messages.findLast((m) => m.from === "agent" && shownTotals(m.text)) ?? report;
  for (const [what, says, is] of [
    ["scores", shownTotals(scored.text), totalsOf(run)],
    ["outcome", shown(report.text, "outcome"), run.outcome],
    ["agent", shown(report.text, "agent"), run.agent],
  ]) {
    if (JSON.stringify(says) !== JSON.stringify(is)) {
      throw new Error(
        `the report's ${what as string}: it shows ${JSON.stringify(says)}, the run has ${JSON.stringify(is)}`,
      );
    }
  }
  for (const step of new Set(["base", run.best ?? "base"])) {
    // The better answer is the one above the scores, not a copy that may stand somewhere else.
    const message =
      step === "base"
        ? messages.find((m) => m.from === "agent" && placeOf(answers[step]!, m.text, cut))
        : scored;
    const place = message && placeOf(answers[step]!, message.text, cut);
    // Below the better answer the mode's own words begin, in bold or with the card.
    const rest = place && message !== undefined ? message.text.slice(place[1]).trim() : "";
    if (!place || (cut && step !== "base" && !/^(\*\*|<Evolution)/.test(rest)))
      throw new Error(`the conversation does not show the answer "${step}" as it was`);
    message.answer = place;
  }
  markStanding(run, messages, scored);
  const found = messages.flatMap((m) => PRIVATE.flatMap((p) => m.text.match(p) ?? []));
  if (found.length > 0) {
    throw new Error(`the conversation cannot be published as it is: ${found.join(", ")}`);
  }
  return {
    case: id,
    lang: run.language,
    model: records.find((r) => r.type === "session_meta")?.payload.model_id ?? "",
    recordedAt: said[first]!.time,
    durationMs: report.at,
    outcome: run.outcome as Recording["outcome"],
    checked,
    steps: stepsOf(run, messages.find((m) => m.answer)!.at),
    messages,
  };
}

/** Every record of a Session, from all its Trace files under `dir`, in order. */
export function readTraces(dir: string, session: string): TraceRecord[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => basename(file).startsWith(`${session}_`) && file.endsWith(".jsonl"))
    .sort((a, b) => basename(a).localeCompare(basename(b), "en", { numeric: true }))
    .flatMap((file) => readFileSync(join(dir, file), "utf8").split("\n"))
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as TraceRecord);
}

/** Why this recording may not go onto the page, if it may not. */
export function missingCheck(
  id: string,
  checked: string | undefined,
  gain: Gain | undefined,
  { language, request, faults }: Pick<EvolveRun, "language" | "request" | "faults">,
): string | undefined {
  if (faults?.length) return "the mode's own scripts failed in this run: it is no recording";
  const asked = createHash("sha256").update(request.trim()).digest("hex");
  if (asked !== REQUESTS[`${id}.${language}`])
    return `a recording on the page has to be made with the present text of "${id}"`;
  if (!checked) return "a recording on the page needs --checked: compare its final answer first";
  if (!PROGRAM_CASES.includes(id)) return undefined;
  if (!gain)
    return `a "${id}" recording on the page needs --pool and --outputs: run its bots first`;
  return gain.refused.length > 0 ? `no real gain: ${gain.refused.join("; ")}` : undefined;
}

function main(): void {
  const { values } = parseArgs({
    options: {
      run: { type: "string" },
      traces: { type: "string" },
      case: { type: "string" },
      out: { type: "string" },
      checked: { type: "string" },
      pool: { type: "string" },
      outputs: { type: "string" },
    },
  });
  const { run: runFile, traces, case: id, out, checked, pool, outputs } = values;
  if (!runFile || !traces || !id || !out) {
    throw new Error("--run, --traces, --case and --out are required");
  }
  const gain = pool && outputs ? measure({ pool, run: runFile, outputs }) : undefined;
  if (gain && gain.case !== id) throw new Error(`the pool is for "${gain.case}", not for "${id}"`);
  const run = JSON.parse(readFileSync(runFile, "utf8")) as EvolveRun;
  if (resolve(out).includes(`${sep}src${sep}recordings${sep}`)) {
    const missing = missingCheck(id, checked, gain, run);
    if (missing) throw new Error(missing);
  }
  const frozen = join(runFolder(runFile, run.run), "frozen");
  const answers = Object.fromEntries(
    ["base", run.best ?? "base"].map((step) => [
      step,
      readFileSync(join(frozen, step, "answer.md"), "utf8"),
    ]),
  );
  const { messages, ...facts } = toRecording(
    run,
    readTraces(traces, run.session),
    id,
    answers,
    checked ?? null,
  );
  const recording: Recording = {
    ...facts,
    ...(gain ? { acceptance: { passed: gain.hidden.final, total: gain.hidden.total } } : {}),
    messages,
  };
  writeFileSync(out, `${JSON.stringify(recording, null, 2)}\n`);
  const minutes = (recording.durationMs / 60_000).toFixed(1);
  console.log(
    `${out}: ${recording.outcome}, ${recording.messages.length} messages, ${minutes} min`,
  );
  if (recording.outcome !== "improved") console.log("This run did not improve the Agent.");
  if (!checked) console.log("Its final answer has not been checked.");
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(`record-evolution: ${(error as Error).message}`);
    process.exit(1);
  }
}
