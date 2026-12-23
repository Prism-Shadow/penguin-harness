/**
 * Turns one real run of Self-Evolution Mode into the data the home page replays.
 *
 *   node scripts/record-evolution.ts --run <EVOLVE.json> --traces <dir> --case <id> --out <file>
 *                                    [--checked "<how the final answer was checked>"]
 *                                    [--acceptance <passed>/<total>]
 *
 * `--traces` is the Agent's `traces/` folder or any folder that holds the Session's Trace files.
 *
 * It only leaves things out: tool calls and their output, thinking, the harness's own messages and
 * the time between messages. What is left is word for word what the Trace says. Where the text could
 * not be published as it is (a path of the machine it ran on), or its figures are not the run's,
 * the script stops; it never repairs a recording. A run that did not improve is recorded like any
 * other.
 *
 * A file under `src/recordings/` is on the page, so writing one there needs `--checked`: someone
 * has compared the final answer with the case's known answer. The refund bot has no single right
 * answer; its recording says instead how many of the check conversations the delivered bot passed,
 * and needs `--acceptance`.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import type { RecordedMessage, Recording } from "../src/lib/replay";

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

/** What is read of a run's EVOLVE.json. */
export interface EvolveRun {
  status: string;
  outcome?: string;
  session: string;
  language: "zh" | "en";
  request: string;
  offered_at: string;
  review?: { score: { total: number } };
  points?: { total: number }[];
}

/** Cases whose result is run against prepared checks instead of compared with one answer. */
const ACCEPTANCE_CASES: readonly string[] = ["refund-bot"];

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

/** The totals the report's `<Evolution>` block shows. */
function shownTotals(text: string): number[] | undefined {
  const scores = /<Evolution\b[^]*?^\s*scores=\{(.*)\}$/m.exec(text)?.[1];
  if (scores === undefined) return undefined;
  const rows = JSON.parse(scores) as { total?: boolean; values: number[] }[];
  return rows.find((row) => row.total)?.values;
}

export function toRecording(
  run: EvolveRun,
  records: readonly TraceRecord[],
  id: string,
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

  const report = messages.at(-1)!;
  const expected =
    run.outcome === "kept" ? [run.review?.score.total] : (run.points ?? []).map((p) => p.total);
  const shown = shownTotals(report.text);
  if (JSON.stringify(shown) !== JSON.stringify(expected)) {
    throw new Error(
      `the report shows ${JSON.stringify(shown)}, the run scored ${JSON.stringify(expected)}`,
    );
  }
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

/** `10/12` as numbers. */
export function parseAcceptance(value: string): { passed: number; total: number } {
  const [, passed, total] = (/^(\d+)\/(\d+)$/.exec(value) ?? []).map(Number);
  if (passed === undefined || !total || passed > total) {
    throw new Error(`--acceptance takes "<passed>/<total>", not "${value}"`);
  }
  return { passed, total };
}

/** Why this recording may not go onto the page, if it may not. */
export function missingCheck(
  id: string,
  checked: string | undefined,
  acceptance: string | undefined,
): string | undefined {
  if (!checked) return "a recording on the page needs --checked: compare its final answer first";
  if (ACCEPTANCE_CASES.includes(id) && !acceptance) {
    return `a "${id}" recording on the page needs --acceptance: run the delivered bot first`;
  }
  return undefined;
}

function main(): void {
  const { values } = parseArgs({
    options: {
      run: { type: "string" },
      traces: { type: "string" },
      case: { type: "string" },
      out: { type: "string" },
      checked: { type: "string" },
      acceptance: { type: "string" },
    },
  });
  const { run: runFile, traces, case: id, out, checked, acceptance } = values;
  if (!runFile || !traces || !id || !out) {
    throw new Error("--run, --traces, --case and --out are required");
  }
  if (resolve(out).includes(`${sep}src${sep}recordings${sep}`)) {
    const missing = missingCheck(id, checked, acceptance);
    if (missing) throw new Error(missing);
  }
  const run = JSON.parse(readFileSync(runFile, "utf8")) as EvolveRun;
  const { messages, ...facts } = toRecording(
    run,
    readTraces(traces, run.session),
    id,
    checked ?? null,
  );
  const recording: Recording = {
    ...facts,
    ...(acceptance ? { acceptance: parseAcceptance(acceptance) } : {}),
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
