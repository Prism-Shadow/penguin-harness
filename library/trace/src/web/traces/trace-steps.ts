/**
 * A round's records as the steps a reader follows (pure, unit-tested in test/trace-steps.test.ts).
 * A Trace writes one thing that happened as several records: a tool call, the decision on it and
 * its output; a model request's begin, its usage and its end; the two ends of a compaction or of
 * an MCP connect. Each of those is one step here, standing where its first record stands. Every
 * other record is a step of its own, and so is a record whose partner is not in this round.
 */
import type { AmspRecord } from "@prismshadow/amsp";

export type StepKind = "record" | "tool" | "request" | "compaction" | "mcp";

export interface TraceStep {
  kind: StepKind;
  /** The step's records in file order; never empty. */
  records: AmspRecord[];
}

type Payload = Record<string, unknown> & { type?: string };

export const payloadOf = (msg: AmspRecord): Payload => msg.payload as Payload;

/** A record's own name in the file: its payload's type, or the record's where the payload has none. */
export const typeOf = (msg: AmspRecord): string => payloadOf(msg).type ?? msg.type;

/** The step's first record of this type. */
export const partOf = (step: TraceStep, type: string): AmspRecord | undefined =>
  step.records.find((r) => typeOf(r) === type);

/** The step's time: its first record's. */
export const beginOf = (step: TraceStep): string => step.records[0]!.timestamp;

/** The pairs that open and close something other than a request. */
const BEGIN: Readonly<Record<string, StepKind>> = {
  compaction_begin: "compaction",
  mcp_connect_begin: "mcp",
};
const END: Readonly<Record<string, StepKind>> = {
  compaction_end: "compaction",
  mcp_connect_end: "mcp",
};

export function traceSteps(rows: readonly AmspRecord[]): TraceStep[] {
  const steps: TraceStep[] = [];
  /** The latest call with each id: an id used again starts a new step. */
  const calls = new Map<string, TraceStep>();
  /** What has begun and not ended, by kind. */
  const open = new Map<StepKind, TraceStep>();
  let request: TraceStep | undefined;

  const add = (kind: StepKind, msg: AmspRecord): TraceStep => {
    const step: TraceStep = { kind, records: [msg] };
    steps.push(step);
    return step;
  };

  for (const msg of rows) {
    const type = typeOf(msg);
    const id = payloadOf(msg)["tool_call_id"];
    if (type === "tool_call") {
      const step = add("tool", msg);
      if (typeof id === "string") calls.set(id, step);
    } else if (type === "approval_decision" || type === "tool_call_output") {
      const step = typeof id === "string" ? calls.get(id) : undefined;
      if (step !== undefined && partOf(step, type) === undefined) step.records.push(msg);
      else add("record", msg);
    } else if (type === "request_begin") {
      request = add("request", msg);
    } else if (type === "token_usage" || type === "request_end") {
      if (request !== undefined && partOf(request, type) === undefined) request.records.push(msg);
      else add("record", msg);
    } else if (BEGIN[type] !== undefined) {
      open.set(BEGIN[type], add(BEGIN[type], msg));
    } else if (END[type] !== undefined) {
      const begun = open.get(END[type]);
      if (begun !== undefined) begun.records.push(msg);
      else add(END[type], msg);
      open.delete(END[type]);
    } else {
      add("record", msg);
    }
  }
  return steps;
}

/** How long a step of several records took; undefined for one that is a moment, or has not ended. */
export function stepDurationMs(step: TraceStep): number | undefined {
  const end =
    step.kind === "tool"
      ? partOf(step, "tool_call_output")
      : step.kind === "request"
        ? partOf(step, "request_end")
        : step.records.length > 1
          ? step.records.at(-1)
          : undefined;
  if (end === undefined || step.records.length < 2) return undefined;
  // A call's time is its run: the wait for a decision is the reader's, not the tool's.
  const from = (step.kind === "tool" && partOf(step, "approval_decision")) || step.records[0]!;
  const ms = Date.parse(end.timestamp) - Date.parse(from.timestamp);
  return Number.isFinite(ms) ? Math.max(0, ms) : undefined;
}

/** How a step that did not simply complete stands; `open` is one whose end is not in the file. */
export type StepState =
  "failed" | "stopped" | "refused" | "forbidden" | "waiting" | "running" | "open";

/**
 * What the reader must know of a step before opening it; undefined for one that is done, or that
 * has no end to reach. `live`: the conversation runs and this is its newest round, so what has
 * not ended is still going; elsewhere its end was never written down.
 */
export function stepState(step: TraceStep, live: boolean): StepState | undefined {
  const decided = partOf(step, "approval_decision");
  const decision = decided && payloadOf(decided)["decision"];
  if (decision === "deny") return "refused";
  if (decision === "forbidden") return "forbidden";
  const status = step.records.map((r) => payloadOf(r)["status"]).find((s) => s !== undefined);
  if (status === "completed") return undefined;
  if (status !== undefined) return status === "aborted" ? "stopped" : "failed";
  if (typeOf(step.records[0]!) === "abort") return "stopped";
  const END_OF: Readonly<Record<StepKind, string | undefined>> = {
    record: undefined,
    tool: "tool_call_output",
    request: "request_end",
    compaction: "compaction_end",
    mcp: "mcp_connect_end",
  };
  const end = END_OF[step.kind];
  if (end === undefined || partOf(step, end) !== undefined) return undefined;
  if (!live) return "open";
  return step.kind === "tool" && decided === undefined ? "waiting" : "running";
}

/**
 * The step a moment on the timeline belongs to. A request's end and the call it asked for carry
 * the same time, and a bar stands for what the model wrote or a tool did: those steps are looked
 * through first, the requests and the rest after them.
 */
export function stepIndexAt(steps: readonly TraceStep[], ts: string): number {
  const has = (step: TraceStep): boolean => step.records.some((r) => r.timestamp === ts);
  const written = steps.findIndex((s) => s.records[0]!.type === "model_msg" && has(s));
  return written >= 0 ? written : steps.findIndex(has);
}
