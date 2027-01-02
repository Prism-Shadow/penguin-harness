/**
 * Persistent goals (PRFC-0032) on the host: what the session manager does for a goal that
 * outlives the run that started it.
 *
 * The goal plugin owns the goal. Its scripts keep the goal's record, write every message the
 * model gets from the goal and decide every ending. This class knows when to ask them (a Task is
 * about to start on a resting goal, a limit is reached or the context compacted while a Task
 * runs, the user stops a rest) and carries out the answer. What it holds of a goal is what the
 * record said last, on the RuntimeEntry every generation shares (PRFC-0015); only the deadline
 * timers are a generation's own. A Session without a persistent goal costs one look for a file
 * that is not there.
 */
import fs from "node:fs/promises";
import path from "node:path";
import {
  hookEvent,
  isServerShutdownAbort,
  parseBackgroundTaskDoneMessage,
  parseUserSteeringText,
  stripLeadingMarkerBlocks,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord, PreToolUseFn, ToolCallPayload } from "@prismshadow/penguin-core";
import type { GoalStateView } from "@prismshadow/penguin-library-session/contract";
import type {
  PersistentGoalState,
  QueuedFollowUp,
  RuntimeEntry,
} from "@prismshadow/penguin-library-session";
import {
  GOAL_HOOK_NAME,
  goalProgressOf,
} from "@prismshadow/penguin-library-session/runtime/goal-events";

/** The goal plugin's record of a persistent goal, in the Session's scratchpad beside GOAL.json (plugins/goal/hooks/record.mjs). */
const RECORD_FILE = "GOAL.record.json";

/** How many more model requests a Task may make once its goal has reached a limit: enough to wrap up, and an end for a model that goes on. */
const WRAP_UP_REQUESTS = 10;

/** A deadline's timer looks at the clock again after this long at most: a timer stands still while the computer sleeps, and holds no more than about 24.8 days. */
const CLOCK_CHECK_MS = 60_000;

/** How a persistent goal ends (see the plugin's persistent.mjs). */
const ENDINGS = [
  "complete",
  "blocked",
  "budget_limited",
  "time_limited",
  "cancelled",
  "aborted",
] as const;

/** Why a Task is about to start on a resting goal: a report arrived, the awaited work is gone without one, the user wrote, the deadline passed. */
export type WakeCause = "report" | "lost" | "user" | "deadline";

/** What a re-entry adds to the Task that is about to start. */
export interface Reentry {
  /** Rides behind the Task's input: the goal's message, or the word that the goal is over. */
  messages: AmspRecord[];
  /** How many of the reports queued on the Session go before it, all when absent. One that came while the plugin was asked is not in what its message says, and follows it into the running Task. */
  reports?: number;
}

/** What persistent goals need of the session manager. */
export interface GoalHost {
  /** The Session's scratchpad directory; null when there is none to look in. */
  scratchpadOf(sessionId: string): string | null;
  /** The Session's loaded runtime. */
  entryOf(sessionId: string): RuntimeEntry | undefined;
  /** Publishes the goal's state on the Session's channel. */
  publish(entry: RuntimeEntry, goal: GoalStateView): void;
  /** Hands a waiting message to the running Task as steering; false when core takes none now. */
  steer(entry: RuntimeEntry, message: QueuedFollowUp): boolean;
  /** Looks again whether the idle Session has a Task to start by itself (see `due`). */
  recheck(sessionId: string): void;
  log(line: string): void;
}

/** Writes an ending into the record, for a goal the plugin cannot be asked to end (see PersistentGoals.end). */
async function writeEnding(scratchpadDir: string, goal: PersistentGoalState): Promise<void> {
  const file = path.join(scratchpadDir, RECORD_FILE);
  const record = JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>;
  const { status, tokensUsed, endedAt } = goal;
  const ending = { status, tokens_used: tokensUsed, ended: true, ended_at: endedAt };
  const text = JSON.stringify({ ...record, ...ending }, null, 2);
  await fs.writeFile(`${file}.tmp`, text);
  await fs.rename(`${file}.tmp`, file);
}

const instant = (v: unknown): string | null =>
  typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null;

/** Stretches of time in the record, as epoch ms; one that is still open lasts `until` then. */
function timesOf(value: unknown, until = Infinity): Array<{ from: number; to: number }> {
  return (Array.isArray(value) ? value : []).flatMap((span: unknown) => {
    const { from, to } = (span ?? {}) as Record<string, unknown>;
    const [began, ended] = [instant(from), instant(to)];
    return began === null
      ? []
      : [{ from: Date.parse(began), to: ended === null ? until : Date.parse(ended) }];
  });
}

/** What the goal plugin's record file holds; null when there is none that parses. */
async function readRecordFile(scratchpadDir: string): Promise<Record<string, unknown> | null> {
  try {
    const raw = await fs.readFile(path.join(scratchpadDir, RECORD_FILE), "utf8");
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Reads the record of a Session's persistent goal, live or ended; null when it has none that parses. Agents can write in that directory, so every field is checked. */
export async function readPersistentGoal(
  scratchpadDir: string,
): Promise<PersistentGoalState | null> {
  const r = await readRecordFile(scratchpadDir);
  if (r?.persistent !== true) return null;
  const num = (v: unknown, d: number): number =>
    typeof v === "number" && Number.isFinite(v) ? v : d;
  const startedAt = instant(r.started_at) ?? "";
  const endedAt = instant(r.ended_at);
  const own = timesOf(r.own, endedAt === null ? Infinity : Date.parse(endedAt));
  return {
    objective: typeof r.objective === "string" ? r.objective : "",
    status: typeof r.status === "string" ? r.status : "",
    ended: r.ended === true,
    budget: num(r.budget, -1),
    round: num(r.round, 0),
    tokensUsed: num(r.tokens_used, 0),
    startedAt,
    deadline: instant(r.deadline),
    endedAt,
    own: own.length > 0 ? own : [{ from: Date.parse(startedAt) || 0, to: Infinity }],
    unheard: r.ended === true && r.told !== true && r.status !== "complete",
    wrapUp: r.wrap_up === "time" || r.wrap_up === "budget" ? r.wrap_up : null,
    awaiting: (Array.isArray(r.awaiting) ? r.awaiting : []).flatMap((w: unknown) => {
      if (w === null || typeof w !== "object") return [];
      const { kind, id, label } = w as Record<string, unknown>;
      if (typeof id !== "string") return [];
      return [
        {
          kind: kind === "subagent" ? ("subagent" as const) : ("command" as const),
          id,
          label: typeof label === "string" ? label : id,
        },
      ];
    }),
  };
}

/** The user's message in a Task's input, as the goal keeps it: their own texts with marker blocks stripped (one that is nothing else stays as it is), and a word for each image and clip, which only the conversation holds. */
function userWordsOf(input: readonly AmspRecord[]): string {
  const words: string[] = [];
  for (const msg of input) {
    if (msg.type !== "model_msg" || msg.origin?.length) continue;
    const p = msg.payload as { type?: string; role?: string; text?: string; sender?: string };
    if (p.type === "image_url") words.push("[attached image]");
    else if (p.type === "inline_data") words.push("[attached audio]");
    else if (p.type === "text" && p.role === "user" && (p.sender ?? "user") === "user") {
      const text = p.text ?? "";
      words.push(stripLeadingMarkerBlocks(text).trim() || text.trim());
    }
  }
  return words.filter(Boolean).join("\n");
}

/** Whether a report has been owed since one of these stretches of time: a goal's own work is told by when it was started. */
const owedIn =
  (times: PersistentGoalState["own"]) =>
  (owedSince: number): boolean =>
    times.some(({ from, to }) => owedSince >= from && owedSince <= to);

const deadlinePassed = (goal: PersistentGoalState): boolean =>
  goal.deadline !== null && Date.now() >= Date.parse(goal.deadline);

/** What the goal has used by now, its Task in progress included: the record counts a Task when it ends. */
const usedBy = (goal: PersistentGoalState, entry: RuntimeEntry | undefined): number =>
  goal.tokensUsed + (entry?.goalRun?.used ?? 0);

/** Whether the Task that is about to run answers a message at rest that is not the user's, such as a schedule's prompt: the work it starts is not the goal's, as the record says. */
const answersOthers = (goal: PersistentGoalState | null | undefined): boolean =>
  goal?.status === "resting" && goal.own.at(-1)!.to !== Infinity;

/** Whether a text that reaches such a Task has it work for the goal as well: a report the goal waits for, or what the user writes into it (see the plugin's turnedToGoal). */
function turnsToGoal(
  goal: PersistentGoalState | null | undefined,
  { role, sender, text = "" }: { role?: string; sender?: string; text?: string },
): boolean {
  if (sender !== "harness") {
    return role === "user" && (sender ?? "user") === "user" && parseUserSteeringText(text) !== null;
  }
  const done = parseBackgroundTaskDoneMessage(text)?.done;
  return Boolean(done && goal?.awaiting.some((w) => w.kind === done.kind && w.id === done.id));
}

/** The limit the goal has reached by now. */
function limitOf(entry: RuntimeEntry): "time" | "budget" | null {
  const { goal } = entry;
  if (!goal) return null;
  if (deadlinePassed(goal)) return "time";
  return goal.budget > 0 && usedBy(goal, entry) >= goal.budget ? "budget" : null;
}

/**
 * Whether a tool call may start work. One that only reads or writes files starts none, and
 * neither does a look at a command or a subagent that runs already, or its stop. Anything else
 * may: the text of a command does not tell a look at the last result from the next attempt.
 */
function mayStartWork(call: ToolCallPayload, permission: "r" | "rw" | undefined): boolean {
  let args: Record<string, unknown>;
  try {
    args = (JSON.parse(call.arguments) ?? {}) as Record<string, unknown>;
  } catch {
    args = {}; // The tool cannot read them either.
  }
  const { chars, prompt } = args;
  switch (call.name) {
    case "write_file":
    case "edit_file":
      return false;
    case "input_command": // Ctrl-C alone, like `kill`, stops the command.
      return args.kill !== true && typeof chars === "string" && !["", "\u0003"].includes(chars);
    case "input_subagent":
      return typeof prompt === "string" && prompt.trim() !== "";
    case "exec_command": // An Agent's settings can call any tool read-only.
    case "run_subagent":
      return true;
    default:
      return permission !== "r";
  }
}

/** Whether a report can still reach the Session by itself: one is queued, or work that reports runs. */
const owesReport = (entry: RuntimeEntry): boolean =>
  entry.session.hasOutstandingBackgroundWork?.() ?? false;

/** Whether some of the work a resting goal waits for is gone, with no report queued that could be its: the user stopped the subagent, for example. */
function hasLostWork(entry: RuntimeEntry): boolean {
  if (!owesReport(entry)) return true;
  if (entry.session.hasPendingBackgroundNotices?.()) return false;
  const work = entry.session.listBackgroundWork?.();
  return (
    work !== undefined &&
    (entry.goal?.awaiting ?? []).some(
      ({ kind, id }) => !work.some((w) => w.kind === kind && w.id === id && w.reports),
    )
  );
}

/** The Session's live background work as the plugin's scripts take it: their extras are scalars. */
const workOf = (entry: RuntimeEntry): string =>
  JSON.stringify(entry.session.listBackgroundWork?.() ?? []);

const now = (): string => new Date().toISOString();

/** What the host follows of the Task a persistent goal is running in, from the main Session's records. */
interface TaskWatch {
  /** Another request follows whatever the goal's state: the last reply called tools, or the request failed and is made again. */
  goesOn: boolean;
  /** How many of those calls have not returned. */
  open: number;
  /** Inside a compaction, whose requests and Tokens are not the reply's. */
  compacting: boolean;
  /** A compaction took the goal, and what the user wrote, out of the context, and the model has not been told again. */
  forgotten: boolean;
  /** The limit reached during the Task, or before a wrap-up round began. */
  limit: "time" | "budget" | null;
  /** The model was told of the limit. */
  told: boolean;
  /** Requests made since. */
  requests: number;
  /** A message of the goal's that waits in core's steering queue. */
  queued: AmspRecord[] | null;
}

const newTask = (goal: PersistentGoalState | null | undefined): TaskWatch => ({
  goesOn: false,
  open: 0,
  compacting: false,
  forgotten: false,
  limit: goal?.wrapUp ?? null,
  told: goal?.wrapUp != null,
  requests: 0,
  queued: null,
});

export class PersistentGoals {
  /** The deadline timer of each live goal that has one. */
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private disposed = false;

  constructor(private readonly host: GoalHost) {}

  /** Takes over the goals an earlier generation left live: their deadline timers were its own, and one may have run out since. */
  adopt(entries: Iterable<RuntimeEntry>): void {
    for (const entry of entries) this.arm(entry, true);
  }

  /** Stops this generation's timers; what it knew of the goals stays on the entries. */
  dispose(): void {
    this.disposed = true;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  // -- Between Tasks ----------------------------------------------------------

  /**
   * Reads the record again: the plugin has just written it, or this process has not looked yet.
   * The entry keeps a live goal and drops an ended one; the goal is returned either way. A live
   * goal whose record is gone has lost its objective with it, and has ended as `blocked`: the
   * stop hook decides the same.
   */
  async read(entry: RuntimeEntry): Promise<PersistentGoalState | null> {
    const known = entry.goal;
    const dir = this.host.scratchpadOf(entry.sessionId);
    let goal = dir === null ? null : await readPersistentGoal(dir);
    if (goal === null && known) goal = { ...known, status: "blocked", ended: true, endedAt: now() };
    this.hold(entry, goal === null || goal.ended ? null : goal);
    entry.goalUnheard = goal?.unheard ?? false;
    return goal;
  }

  /**
   * What the entry holds of its live goal, null for none, and what goes with it: the deadline's
   * timer, and that nothing in the background ends without a word, for there is nobody else to
   * tell the goal.
   */
  private hold(entry: RuntimeEntry, goal: PersistentGoalState | null): void {
    entry.goal = goal;
    entry.session.reportAllBackgroundWork?.(goal !== null);
    this.arm(entry);
  }

  /** The live goal by its record, read again; null when there is none. One this process knew that turns out to be over is let go of here. */
  async current(entry: RuntimeEntry): Promise<PersistentGoalState | null> {
    const known = entry.goal;
    if (known === null) return null;
    const goal = await this.read(entry);
    if (known && goal?.ended) this.settle(entry, goal);
    return entry.goal ?? null;
  }

  /**
   * Before a Task starts on an idle Session: when a persistent goal rests there, the plugin is
   * told why and answers with the goal's message, which rides behind the input that caused the
   * wake: `input`, or the reports queued on the Session when there is none. A goal that cannot
   * go on ends here, and the Task runs as an ordinary one: a rest nothing can end any more (the
   * server restarted), or a round whose run is gone (it crashed). So does one whose deadline or lost
   * work should have woken it when the plugin cannot be asked: nothing else would. Caller holds the
   * Session's lock.
   */
  async reenter(
    entry: RuntimeEntry,
    cause: WakeCause,
    input: readonly AmspRecord[] = [],
  ): Promise<Reentry> {
    const known = Boolean(entry.goal);
    const goal = await this.current(entry);
    if (goal === null) return this.withEnding(entry, input);
    if (goal.status !== "resting") {
      await this.end(entry, "abandon");
      return this.withEnding(entry, input);
    }
    const reports = entry.session.pendingBackgroundNotices?.();
    const message = await this.ask(
      entry,
      "wake",
      {
        // The user can be quicker than the wake that the loss of the awaited work is about to cause.
        cause: cause === "user" && known && hasLostWork(entry) ? "lost" : cause,
        background_work: workOf(entry),
        reports_pending: entry.session.hasPendingBackgroundNotices?.() ?? false,
      },
      userWordsOf(input),
    );
    const after = await this.read(entry);
    if (after?.ended) this.settle(entry, after);
    else if (message === null && (cause === "deadline" || cause === "lost")) {
      await this.finish(entry, cause === "deadline" ? "time_limited" : "aborted");
    }
    if (!message) return this.withEnding(entry, input);
    return {
      messages: [userText(message, "harness")],
      ...(reports === undefined ? {} : { reports }),
    };
  }

  /**
   * Before an unfinished turn is sent again: a goal whose run is gone, or whose rest nothing can
   * end any more, ends here and does not come back with it. Returns what rides behind the turn,
   * which may be a round of the goal's that takes it for live. Caller holds the Session's lock.
   */
  async retried(entry: RuntimeEntry): Promise<AmspRecord[]> {
    const goal = await this.current(entry);
    if (goal && !(goal.status === "resting" && owesReport(entry))) await this.end(entry, "abandon");
    return (await this.withEnding(entry, [], true)).messages;
  }

  /**
   * What rides behind the input of an ordinary Task: once, that a goal which is not complete has
   * ended. The Task may be a report from before the goal, with nobody there to say so, or the
   * goal's own unfinished turn that the user sends again (`retried`).
   */
  private async withEnding(
    entry: RuntimeEntry,
    input: readonly AmspRecord[],
    retried = false,
  ): Promise<Reentry> {
    const starts =
      retried || input.length > 0 || (entry.session.hasPendingBackgroundNotices?.() ?? false);
    if (!starts || !(entry.goalUnheard || (await this.holdsEnding(entry)))) return { messages: [] };
    const message = await this.ask(entry, "ended", {
      background_work: workOf(entry),
      ...(retried ? { retried } : {}),
    });
    entry.goalUnheard = false;
    return { messages: message ? [userText(message, "harness")] : [] };
  }

  /**
   * Whether the model may have heard that a goal is over only in a turn that broke off and is to go
   * out again. Whether anything is missing there by now, the plugin knows.
   */
  private async holdsEnding(entry: RuntimeEntry): Promise<boolean> {
    if (!entry.session.hasPendingInput?.()) return false;
    const dir = this.host.scratchpadOf(entry.sessionId);
    const goal = dir === null ? null : await readPersistentGoal(dir);
    return goal !== null && goal.ended && goal.status !== "complete";
  }

  /**
   * What a goal at rest on an idle Session calls for with no report queued and nobody writing: a
   * wake when its deadline has passed, or when some of the work it waits for is gone (the user
   * stopped the subagent). Null = nothing; its deadline is armed then.
   */
  due(entry: RuntimeEntry): "deadline" | "lost" | null {
    if (entry.goal?.status !== "resting") return null;
    if (deadlinePassed(entry.goal)) return "deadline";
    if (hasLostWork(entry)) return "lost";
    this.arm(entry);
    return null;
  }

  /** Whether the Session has to stay on the runtime it is on: a goal rests on work that runs there. */
  restsOn(entry: RuntimeEntry): boolean {
    return entry.goal?.status === "resting" && owesReport(entry);
  }

  /**
   * Ends the goal that is live between runs, without a model request: the user's stop of a rest.
   * False when no goal rests there. Caller holds the Session's lock.
   */
  async cancel(entry: RuntimeEntry): Promise<boolean> {
    const known = Boolean(entry.goal);
    const goal = await this.current(entry);
    if (goal === null) return known;
    const resting = goal.status === "resting";
    await this.end(entry, resting ? "cancel" : "abandon");
    return resting;
  }

  /**
   * Another goal has started in place of the one that was live here, whose record it has taken
   * over: that one has ended, as `cancel` would have ended it.
   */
  replaced(entry: RuntimeEntry, goal: PersistentGoalState): void {
    const status = goal.status === "resting" ? "cancelled" : "aborted";
    this.hold(entry, null);
    this.settle(entry, { ...goal, status, ended: true, endedAt: now() });
  }

  /** Ends the live goal a copy of a Session was made with, as `aborted`: the goal goes on in the Session it was started in, and there alone. */
  async endCopy(sessionId: string): Promise<void> {
    const dir = this.host.scratchpadOf(sessionId);
    const goal = dir === null ? null : await readPersistentGoal(dir);
    if (dir === null || goal === null || goal.ended) return;
    await writeEnding(dir, { ...goal, status: "aborted", endedAt: now() });
  }

  /** The Session's most recent persistent goal as a page shows it; null when it never had one. */
  async view(sessionId: string): Promise<GoalStateView | null> {
    const entry = this.host.entryOf(sessionId);
    if (entry?.goal) return viewOf(entry.goal, entry);
    const dir = this.host.scratchpadOf(sessionId);
    const goal = dir === null ? null : await readPersistentGoal(dir);
    return goal && viewOf(goal, entry);
  }

  /**
   * Since when a subagent's report that a restarted server rebuilds from Traces has been owed: the
   * first time the model was promised it that still stands. An ended goal, the last one or one
   * before it, has taken back those made for its own work (see settle), which the Trace does not
   * say. The goal that rests on such a subagent now has been owed its report since it began. Null
   * when nobody is.
   */
  async promises(
    sessionId: string,
  ): Promise<(child: { handle: string; promisedAt: readonly string[] }) => number | null> {
    const dir = this.host.scratchpadOf(sessionId);
    const goal = dir === null ? null : await readPersistentGoal(dir);
    const record = dir === null ? null : await readRecordFile(dir);
    const silent = owedIn([...timesOf(record?.silent), ...(goal?.ended ? goal.own : [])]);
    const awaiting = goal === null || goal.ended ? [] : goal.awaiting;
    return ({ handle, promisedAt }) =>
      promisedAt.map((at) => Date.parse(at)).find((at) => !silent(at)) ??
      (awaiting.some((w) => w.kind === "subagent" && w.id === handle) ? goal!.own[0]!.from : null);
  }

  // -- While a run carries the goal -------------------------------------------

  /**
   * Follows a run that carries the goal, record by record: tells its Task of a limit it reached
   * and of the goal again after a compaction, hands it the messages that arrived between two
   * Tasks, and publishes the goal's state as the plugin's stop hook moves it. A run that ends
   * without that hook having rested or ended the goal closes it, and so does the user's stop that
   * came too late to interrupt the Task: the goal was just coming to rest.
   */
  async *follow(entry: RuntimeEntry, run: AsyncGenerator<AmspRecord>): AsyncGenerator<AmspRecord> {
    entry.goalRun = { used: 0, other: answersOthers(entry.goal) };
    this.publish(entry);
    let task = newTask(entry.goal);
    try {
      for await (const msg of run) {
        if (!msg.origin?.length) {
          const progress = goalProgressOf(msg);
          if (progress) {
            // The stop hook decided: the run goes on with another Task, or the goal is at rest or over.
            await this.follows(entry, progress.decision === "continue" ? { used: 0 } : null);
            this.keepSteering(entry);
            task = newTask(entry.goal);
          } else if (entry.goalRun) await this.observe(entry, task, msg);
        }
        yield msg;
      }
    } finally {
      const signal = entry.abort?.signal;
      const stopped = signal?.aborted === true && !isServerShutdownAbort(signal.reason);
      if (entry.goalRun || (stopped && entry.goal)) {
        delete entry.goalRun;
        // (A Task that broke off as it answered a message at rest leaves the rest as it was.)
        if (!stopped && entry.goal?.status === "resting") this.publish(entry);
        else await this.end(entry, stopped ? "cancel" : "abandon");
      }
    }
  }

  /** What a Task took as steering and never delivered, for it was giving up its context by then, is the goal's next to take, or the resting goal's. */
  private keepSteering(entry: RuntimeEntry): void {
    if (!entry.goal) return;
    const left = entry.pendingSteering.splice(0);
    entry.followUps.unshift(
      ...left.map(({ info, input, recall }) => ({ id: info.id, input, recall, steer: input })),
    );
  }

  /** Whether a message for the run in progress is a persistent goal's to take, now or when its next Task runs. */
  takesMessages(entry: RuntimeEntry): boolean {
    return entry.goalRun !== undefined && entry.goal != null;
  }

  /** The limit that the goal whose Task runs has reached by now. Null for a Task that is none of its own: that one runs to its end, and the goal wraps up after it. */
  private pastLimit(entry: RuntimeEntry): "time" | "budget" | null {
    if (entry.goalRun === undefined || entry.goalRun.other) return null;
    return entry.goal?.wrapUp ?? limitOf(entry);
  }

  /** Whether nobody is asked for approvals of the Task's own calls any more: the goal has reached a limit, and a call that waits for an answer would outlast it. */
  refusesApprovals(entry: RuntimeEntry): boolean {
    return this.pastLimit(entry) !== null;
  }

  /**
   * The host's check of each tool call in a run that carries the goal, made before any approval
   * and whatever the approval mode: once a limit is reached, the model told of it yet or not, a
   * call that may start work is refused. What runs already goes on, a subagent with all it was
   * asked for before.
   */
  guard(entry: RuntimeEntry): PreToolUseFn {
    return async ({ payload }) => {
      const limit = this.pastLimit(entry);
      if (limit === null) return null;
      if (!mayStartWork(payload, entry.session.toolPermission(payload.name))) return null;
      const reason =
        `the goal has reached its ${limit === "time" ? "deadline" : "token budget"}, and nothing ` +
        "new starts after that. You can still read and write files, and wait for or stop what is " +
        "already running";
      const answer = { name: GOAL_HOOK_NAME, decision: "deny" as const, reason };
      return { ...answer, events: [hookEvent({ hook: "pre_tool_use", ...answer })] };
    };
  }

  private async observe(entry: RuntimeEntry, task: TaskWatch, msg: AmspRecord): Promise<void> {
    const waiting = entry.followUps.find((f) => f.steer !== undefined && !f.interrupt);
    if (waiting && this.host.steer(entry, waiting)) {
      entry.followUps.splice(entry.followUps.indexOf(waiting), 1);
    }
    // The first record of the context a compaction opened: the Task goes on there, and what is
    // queued by now goes out with its next request.
    if (msg.type === "session_meta") {
      if (task.forgotten) await this.tell(entry, task);
      return;
    }
    const p = msg.payload as {
      type?: string;
      status?: string;
      role?: string;
      sender?: string;
      text?: string;
      request?: { total?: number; cache_read?: number };
    };
    switch (p.type) {
      case "text":
        if (p.sender === "harness") task.queued = null;
        if (turnsToGoal(entry.goal, p)) entry.goalRun!.other = false;
        return;
      case "compaction_begin":
        task.compacting = true;
        return;
      case "compaction_end":
        task.compacting = false;
        if (p.status === "completed") task.forgotten = true;
        return;
      case "request_begin":
        if (task.compacting) return;
        task.goesOn = false;
        task.open = 0;
        // One more than it may make: a Task that goes on without calling tools, for the messages
        // it is sent, is stopped here.
        if (task.limit !== null && ++task.requests > WRAP_UP_REQUESTS) {
          await this.cutOff(entry, task);
        }
        return;
      case "request_end":
        if (!task.compacting && p.status === "retryable") task.goesOn = true;
        return;
      case "tool_call":
        if (task.compacting) return;
        task.goesOn = true;
        task.open += 1;
        return;
      case "token_usage":
        // As the plugin counts it: uncached input plus output (lib.mjs, uncachedTokens).
        if (!entry.goalRun!.other) {
          const { total = 0, cache_read = 0 } = p.request ?? {};
          entry.goalRun!.used += Math.max(0, total - cache_read);
          this.publish(entry);
        }
        if (!task.compacting && this.requestsAgain(entry, task)) await this.tell(entry, task);
        return;
      case "tool_call_output":
        task.open -= 1;
        // The last call of the last request it may make has returned: the next one is not sent.
        if (task.requests >= WRAP_UP_REQUESTS && task.open <= 0) await this.cutOff(entry, task);
        else if (this.requestsAgain(entry, task)) await this.tell(entry, task);
        return;
    }
  }

  /** Whether the Task makes another request. One that does not is told nothing: the stop hook at its end decides. */
  private requestsAgain(entry: RuntimeEntry, task: TaskWatch): boolean {
    return (
      task.goesOn ||
      entry.pendingSteering.length > 0 ||
      (entry.session.hasPendingBackgroundNotices?.() ?? false)
    );
  }

  /**
   * Tells the Task what it must know before its next request, if there is anything: that a limit
   * was reached, so the rest of it is the wrap-up, and the goal again when a compaction took it
   * out of the context. One message says both. It takes the place of one that still waits to be
   * delivered, for that was written for the context before.
   */
  private async tell(entry: RuntimeEntry, task: TaskWatch): Promise<void> {
    const { goal } = entry;
    if (!goal) return;
    task.limit ??= this.pastLimit(entry);
    const limit = task.told ? null : task.limit;
    if (limit === null && !task.forgotten) return;
    const extras = { background_work: workOf(entry), tokens_used: usedBy(goal, entry) };
    const message =
      limit === null
        ? await this.ask(entry, "restate", extras)
        : await this.ask(entry, "limit", { limit, ...extras });
    // Not told: asked again before the next request. Past a limit it is cut off after as many as ever.
    if (message === null) return;
    if (limit !== null) await this.follows(entry);
    if (message) {
      const input = [userText(message, "harness")];
      if (task.queued) entry.session.unsteer?.(task.queued);
      if (!entry.session.steer(input)) return;
      task.queued = input;
    }
    task.forgotten = false;
    task.told ||= limit !== null;
  }

  /** Stops a Task that goes on past its wrap-up. The record learns first that it was the limit, not the user: from the plugin, or as the ending when it cannot be asked. */
  private async cutOff(entry: RuntimeEntry, { limit }: TaskWatch): Promise<void> {
    const told = await this.ask(entry, "cut_off", limit === null ? {} : { limit });
    if (told === null) {
      await this.finish(entry, limit === "budget" ? "budget_limited" : "time_limited");
    }
    entry.approvals.denyMain();
    entry.abort?.abort();
  }

  // -- What the plugin decided ------------------------------------------------

  /**
   * The plugin has written the record while a run carries the goal: the entry and the channel
   * follow it. `run` is what carries the goal from here on, null for nothing. It changes in the
   * same tick as the state, so that a stop finds either a run to interrupt or a goal at rest.
   */
  private async follows(entry: RuntimeEntry, run = entry.goalRun ?? null): Promise<void> {
    const goal = await this.read(entry);
    if (run && !goal?.ended) entry.goalRun = run;
    else delete entry.goalRun;
    if (goal === null) return;
    if (goal.ended) return this.settle(entry, goal);
    this.publish(entry);
  }

  /**
   * A goal that has ended leaves nothing of its own behind that could start a Task: the work
   * started since it began, and the commands that only reported because of it, keep running but
   * no longer report, and reports already queued from them are dropped. What was to report before
   * the goal began, or was started for somebody else's message meanwhile, is not the goal's and
   * still does. (A record without a start silences everything.)
   */
  private settle(entry: RuntimeEntry, goal: PersistentGoalState): void {
    entry.session.silenceBackgroundWork?.(owedIn(goal.own));
    this.host.publish(entry, viewOf(goal, entry));
  }

  /**
   * Ends the goal outside the stop hook: `cancel` is the user's stop, `abandon` a run that is
   * gone. The plugin writes the ending. When it cannot be asked (it was removed, its script
   * fails) the host does, because a stop has to hold.
   */
  private async end(entry: RuntimeEntry, action: "cancel" | "abandon"): Promise<void> {
    await this.ask(entry, action);
    const goal = await this.read(entry);
    if (goal?.ended) this.settle(entry, goal);
    else if (goal) await this.finish(entry, action === "cancel" ? "cancelled" : "aborted");
  }

  private async finish(entry: RuntimeEntry, status: string): Promise<void> {
    if (!entry.goal) return;
    const tokensUsed = usedBy(entry.goal, entry);
    const goal = { ...entry.goal, status, tokensUsed, ended: true, endedAt: now() };
    const dir = this.host.scratchpadOf(entry.sessionId);
    if (dir !== null) await writeEnding(dir, goal).catch((err) => this.failed(status, err));
    this.hold(entry, null);
    delete entry.goalRun;
    this.settle(entry, goal);
  }

  private publish(entry: RuntimeEntry): void {
    if (entry.goal) this.host.publish(entry, viewOf(entry.goal, entry));
  }

  // -- The plugin and the clock -----------------------------------------------

  /**
   * Asks the plugin through the host-triggered flow that starts a goal (its start.mjs). Answers
   * with its message for the model, "" when it has none, and null when it could not be asked: its
   * script failed, or the package is gone. A question that failed has changed nothing.
   */
  private async ask(
    entry: RuntimeEntry,
    action: string,
    extras: Record<string, string | number | boolean> = {},
    prompt = "",
  ): Promise<string | null> {
    try {
      const answer = await entry.session.runUserPromptHook?.(GOAL_HOOK_NAME, prompt, {
        action,
        ...extras,
      });
      if (!answer) throw new Error("the goal plugin is not installed");
      return answer.context ?? "";
    } catch (err) {
      this.failed(action, err);
      return null;
    }
  }

  private failed(action: string, err: unknown): void {
    this.host.log(`[goal] ${action} failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  /** Arms the timer of the goal's deadline, in place of any earlier one; none without a deadline ahead, unless one that has passed is still to be met. */
  private arm({ sessionId, goal }: RuntimeEntry, overdue = false): void {
    clearTimeout(this.timers.get(sessionId));
    this.timers.delete(sessionId);
    if (this.disposed || !goal?.deadline || (deadlinePassed(goal) && !overdue)) return;
    const left = Math.max(0, Date.parse(goal.deadline) - Date.now());
    const timer = setTimeout(() => this.onDeadline(sessionId), Math.min(left, CLOCK_CHECK_MS));
    timer.unref?.();
    this.timers.set(sessionId, timer);
  }

  private onDeadline(sessionId: string): void {
    this.timers.delete(sessionId);
    const entry = this.host.entryOf(sessionId);
    if (!entry?.goal) return;
    if (!deadlinePassed(entry.goal)) this.arm(entry);
    else if (!entry.goalRun) this.host.recheck(sessionId);
    // At work, the Task's next record meets the deadline, unless the Task waits for an answer
    // that may never come. A subagent's question stays: its work goes on past the limit.
    else if (this.pastLimit(entry) !== null) entry.approvals.denyMain();
  }
}

/** The goal as GET /goal and the `goal_state` event give it. A live goal that neither a run carries nor a report can wake was left behind by a crash or a restart, and reads as `aborted`: the ending its next re-entry writes. */
function viewOf(goal: PersistentGoalState, entry: RuntimeEntry | undefined): GoalStateView {
  const work = entry?.goalRun;
  const status = goal.ended
    ? (ENDINGS.find((ending) => ending === goal.status) ?? "aborted")
    : work
      ? "active"
      : goal.status === "resting" && canWake(goal, entry)
        ? "resting"
        : "aborted";
  return {
    objective: goal.objective,
    status,
    budget: goal.budget,
    used: usedBy(goal, entry),
    rounds: goal.round,
    persistent: {
      startedAt: goal.startedAt,
      deadline: goal.deadline,
      endedAt: goal.endedAt,
      wrapUp: goal.wrapUp,
      awaiting: status === "resting" ? goal.awaiting.map((w) => w.label) : [],
    },
  };
}

/**
 * Whether a rest can still end by itself. One this process follows does: a report ends it, or the
 * loss of the work it waits for (see `due`). One it has only found on disk belongs to a server
 * that is gone, its commands with it; an awaited subagent's outcome is recovered from the Traces
 * when the Session next loads.
 */
function canWake(goal: PersistentGoalState, entry: RuntimeEntry | undefined): boolean {
  if (!entry) return goal.awaiting.some((w) => w.kind === "subagent");
  return entry.goal?.status === "resting" || owesReport(entry);
}
