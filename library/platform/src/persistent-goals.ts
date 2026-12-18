/**
 * The host's view of persistent goals (PRFC-0016): which Sessions have a live persistent goal,
 * whether it rests, and the timer that wakes it at its deadline. Everything here is derived from
 * the goal plugin's GOAL.json — the only record of a goal — and is rebuilt from it whenever it is
 * missing: a fresh generation after a hot update, or a server that restarted, starts empty and
 * reads the file the first time a Session needs it. The server keeps no goal record of its own,
 * and goals that are not persistent never enter this view.
 */
import fs from "node:fs/promises";
import path from "node:path";
import {
  parseBackgroundTaskDoneMessage,
  sessionScratchpadDir,
  stripLeadingMarkerBlocks,
} from "@prismshadow/penguin-core";
import type { AmspRecord, BackgroundWorkInfo } from "@prismshadow/penguin-core";

/** A persistent goal's state as the goal file holds it. */
export interface PersistentGoalFile {
  objective: string;
  status: string;
  ended: boolean;
  budget: number;
  round: number;
  tokensUsed: number;
  startedAt: string;
  deadline: string | null;
  awaiting: Array<{ kind: "command" | "subagent"; id: string; label: string }>;
}

const LIVE = new Set(["active", "resting", "wrapping_up"]);

/** Whether the file describes a live persistent goal. */
export function isLive(goal: PersistentGoalFile | null): goal is PersistentGoalFile {
  return goal !== null && !goal.ended && LIVE.has(goal.status);
}

/** Reads a persistent goal file; null when there is none, it does not parse, or the goal is not persistent. The file is agent-writable, so every field is checked. */
export async function readPersistentGoal(file: string): Promise<PersistentGoalFile | null> {
  let g: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(file, "utf8"));
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    g = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  if (g.persistent !== true) return null;
  const num = (v: unknown, d: number): number =>
    typeof v === "number" && Number.isFinite(v) ? v : d;
  const awaiting = Array.isArray(g.awaiting) ? g.awaiting : [];
  return {
    objective: typeof g.objective === "string" ? g.objective : "",
    status: typeof g.status === "string" ? g.status : "blocked",
    ended: g.ended === true,
    budget: num(g.budget, -1),
    round: num(g.round, 0),
    tokensUsed: num(g.tokens_used, 0),
    startedAt: typeof g.started_at === "string" ? g.started_at : "",
    deadline: typeof g.deadline === "string" ? g.deadline : null,
    awaiting: awaiting.flatMap((w: unknown) => {
      if (!w || typeof w !== "object") return [];
      const o = w as Record<string, unknown>;
      if (typeof o.id !== "string") return [];
      return [
        {
          kind: o.kind === "subagent" ? ("subagent" as const) : ("command" as const),
          id: o.id,
          label: typeof o.label === "string" ? o.label : o.id,
        },
      ];
    }),
  };
}

/** The Session's goal file: `<agent dir>/scratchpad/<session id>/GOAL.json`. */
export function goalFileOf(
  root: string,
  projectId: string,
  agentId: string,
  sessionId: string,
): string {
  return path.join(sessionScratchpadDir(root, projectId, agentId, sessionId), "GOAL.json");
}

/** Whether a resting goal can still be woken by a report: some awaited work still reports, or a report is queued. */
export function restCanEnd(
  goal: PersistentGoalFile,
  work: readonly BackgroundWorkInfo[],
  reportsPending: boolean,
): boolean {
  if (reportsPending) return true;
  const live = new Set(work.filter((w) => w.reports).map((w) => `${w.kind}:${w.id}`));
  return goal.awaiting.some((w) => live.has(`${w.kind}:${w.id}`));
}

/** The user's own words in a Task input: plain user texts the harness did not write, marker blocks stripped. */
export function userWordsOf(input: readonly AmspRecord[]): string {
  const texts: string[] = [];
  for (const msg of input) {
    if (msg.type !== "model_msg" || (msg.origin && msg.origin.length > 0)) continue;
    const p = msg.payload as { type?: string; role?: string; text?: string; sender?: string };
    if (p.type !== "text" || p.role !== "user" || typeof p.text !== "string") continue;
    if (p.sender !== undefined && p.sender !== "user") continue;
    const text = stripLeadingMarkerBlocks(p.text).trim();
    if (text) texts.push(text);
  }
  return texts.join("\n");
}

/** The background reports a Task input carries, as `kind:id`. */
export function reportIdsOf(input: readonly AmspRecord[]): string[] {
  const ids: string[] = [];
  for (const msg of input) {
    const p = msg.payload as { type?: string; text?: string };
    if (msg.type !== "model_msg" || p.type !== "text" || typeof p.text !== "string") continue;
    const done = parseBackgroundTaskDoneMessage(p.text)?.done;
    if (done) ids.push(`${done.kind}:${done.id}`);
  }
  return ids;
}

/**
 * Per-generation memory of live persistent goals, keyed by Session id: the last state read from
 * the goal file or the goal hook's records, and the deadline timer of a resting goal. `null`
 * caches "no live persistent goal", so an ordinary Session pays one file read per generation.
 */
export class PersistentGoals {
  private readonly known = new Map<string, PersistentGoalFile | null>();
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly fileOf: (sessionId: string) => string | null,
    private readonly onDeadline: (sessionId: string) => void,
  ) {}

  /** The Session's live persistent goal, read from its file once and then from memory. */
  async live(sessionId: string): Promise<PersistentGoalFile | null> {
    if (this.known.has(sessionId)) return this.known.get(sessionId) ?? null;
    return this.refresh(sessionId);
  }

  /** What memory holds for the Session, without reading the file: undefined = never read. */
  cached(sessionId: string): PersistentGoalFile | null | undefined {
    return this.known.get(sessionId);
  }

  /** The goal hook has just recorded a rest: memory follows at once, ahead of the file re-read that arms the deadline. */
  markResting(sessionId: string): void {
    const goal = this.known.get(sessionId);
    if (goal) goal.status = "resting";
  }

  /** Re-reads the Session's goal file (after the plugin wrote it); returns the live goal, or null. The deadline timer follows. */
  async refresh(sessionId: string): Promise<PersistentGoalFile | null> {
    const file = this.fileOf(sessionId);
    const goal = file ? await readPersistentGoal(file) : null;
    const live = isLive(goal) ? goal : null;
    this.known.set(sessionId, live);
    this.arm(sessionId, live);
    return live;
  }

  /** The file as it is, live or ended (for the ending a re-entry or a stop wrote). */
  async read(sessionId: string): Promise<PersistentGoalFile | null> {
    const file = this.fileOf(sessionId);
    return file ? readPersistentGoal(file) : null;
  }

  /** Forgets the Session (deleted, or its goal ended): no timer stays behind. */
  forget(sessionId: string): void {
    this.known.set(sessionId, null);
    this.disarm(sessionId);
  }

  /** Drops what this generation knows: the next one rebuilds it from the files. */
  dispose(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.known.clear();
  }

  /** A resting goal with a deadline wakes at it; any other state has no timer. */
  private arm(sessionId: string, goal: PersistentGoalFile | null): void {
    this.disarm(sessionId);
    if (!goal || goal.status !== "resting" || goal.deadline === null) return;
    const at = Date.parse(goal.deadline);
    if (!Number.isFinite(at)) return;
    // setTimeout holds at most ~24.8 days; a later deadline re-arms when this one fires.
    const delay = Math.min(Math.max(0, at - Date.now()), 2 ** 31 - 1);
    const timer = setTimeout(() => {
      this.timers.delete(sessionId);
      if (Date.now() >= at) this.onDeadline(sessionId);
      else this.arm(sessionId, goal);
    }, delay);
    timer.unref?.();
    this.timers.set(sessionId, timer);
  }

  private disarm(sessionId: string): void {
    const timer = this.timers.get(sessionId);
    if (timer) clearTimeout(timer);
    this.timers.delete(sessionId);
  }
}
