/**
 * A stage for the mode's scripts: an Agent directory on disk, the main Agent's Trace, and a cast
 * that plays the background subagents. The scripts run as the harness runs them, as Node
 * subprocesses with JSON on stdin, and what the stop hook answers is played as the harness plays
 * it. The main Agent is a model that does its part and is free to talk beside the point.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HOOKS = path.resolve(import.meta.dirname, "../hooks");

/** Five yes/no checks worth 20 points each; an answer of quality 3 passes the first three. */
export const criteria = [
  { name: "Amount", points: 40, checks: ["the amount is right", "the fee is right"] },
  { name: "Dates", points: 40, checks: ["the dates are right", "the deadline is right"] },
  { name: "Tone", points: 20, checks: ["the tone is friendly"], judged: true },
];
const CHECK_IDS = ["1a", "1b", "2a", "2b", "3a"];

export interface Job {
  dir: string;
  kind: "work" | "trials" | "solve" | "sibling" | "review" | "lesson" | "judge";
  /** What the subagent was told. */
  brief: string;
  /** The lesson a worker was given; null for the current version. */
  lesson: string | null;
  /** Whether a worker or judge has the check task instead of the user's. */
  onSibling: boolean;
}

/** How good the answers are: quality 0 to 5, per version and try. */
export interface Script {
  old: number[];
  /** What the second reviewer sees in the first answer; the same as the first one when absent. */
  secondReview?: number;
  /** What the third one finds in the points those two disagree on; as the second when absent. */
  settles?: number;
  /** The trials each of the two authors writes; the first one's come first. */
  trials?: Trial[][];
  /** What somebody else works out for an input; null when the words do not decide it. */
  solve?: (stdin: string[], proposed: string[] | undefined) => string | null;
  /** Where a reviewer or a judge says it has its facts from. */
  source?: { source: string; ref: string };
  /** Per attempt, the two tries. */
  fresh?: number[][];
  oldCheck?: number;
  freshCheck?: number[];
  /** What the second judge sees differently: added to the quality of an answer with a lesson. */
  secondJudge?: number;
  /** The same on the check task. */
  secondJudgeOnCheck?: number;
  lesson?: (attempt: number) => { meta: Record<string, unknown>; text: string };
  sibling?: Record<string, unknown>;
  /** Files a version's answer comes with. */
  files?: (lesson: string | null) => Record<string, string>;
  /** Runs before the default behaviour; returning true replaces it. */
  act?: (job: Job, stage: Stage) => boolean | void;
}

export interface Trial {
  criterion: number;
  command: string;
  stdin: string[];
  expect?: { what: string; value: string }[];
  statement?: string;
  because: string;
}

const LESSON =
  "First list every date in the message. Then work out the difference with a command, never in your head, and compare each with the limit before you write the answer.";

export const skillLesson = (name = "refund-dates", text = LESSON) => ({
  meta: {
    kind: "skill",
    name,
    description: "Use when a refund or a deadline depends on dates.",
    summary: "Work out dates with a command.",
  },
  text,
});

const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null);

export class Stage {
  readonly root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-evolve-"));
  readonly agentDir = path.join(this.root, "agents", "a1");
  readonly state = path.join(this.agentDir, "agent_state");
  readonly snapshots = path.join(this.agentDir, "snapshots");
  readonly workspace = path.join(this.root, "workspace");
  private counts = { review: 0, work: 0, fresh: 0, judge: 0, authors: 0, sub: 0 };

  constructor() {
    write(path.join(this.state, "system_config.yaml"), "name: tester\nversion: 4\n");
    write(path.join(this.state, "AGENTS.md"), "# Notes\n");
    fs.mkdirSync(this.workspace, { recursive: true });
  }

  dispose() {
    for (const dir of [path.join(this.state, "skills"), this.state]) {
      if (fs.existsSync(dir)) fs.chmodSync(dir, 0o755);
    }
    fs.rmSync(this.root, { recursive: true, force: true });
  }

  session(id = "s1") {
    return new Chat(this, id);
  }

  read(rel: string) {
    return read(path.join(this.state, rel));
  }
  write(rel: string, text: string) {
    write(path.join(this.state, rel), text);
  }
  version() {
    return Number(/^version: (\d+)$/m.exec(this.read("system_config.yaml") ?? "")?.[1]);
  }
  /** Every file of the Agent State with its bytes. */
  bytes() {
    const files: Record<string, string> = {};
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else
          files[path.relative(this.state, full)] = createHash("sha256")
            .update(fs.readFileSync(full))
            .digest("hex");
      }
    };
    walk(this.state);
    return files;
  }
  records(): Record<string, any>[] {
    if (!fs.existsSync(this.snapshots)) return [];
    return fs
      .readdirSync(this.snapshots)
      .filter((n) => /^evolve-.*\.json$/.test(n))
      .sort()
      .map((n) => JSON.parse(fs.readFileSync(path.join(this.snapshots, n), "utf8")));
  }

  /** Plays one subagent: reads its folder, writes its result, runs its own check command. */
  perform(dir: string, script: Script) {
    const brief = fs.readFileSync(path.join(dir, "BRIEF.md"), "utf8");
    const { kind } = JSON.parse(fs.readFileSync(path.join(dir, "job.json"), "utf8"));
    const lesson =
      read(path.join(dir, "skill", "SKILL.md")) ?? read(path.join(dir, "instruction.md"));
    const job: Job = { dir, kind, brief, lesson, onSibling: brief.includes("Another customer") };
    if (kind === "review" || kind === "judge") this.factsFirst(dir, script.source);
    if (script.act?.(job, this) !== true) this.byDefault(job, script);
  }

  /** A reviewer or a judge writes down what is correct before the answers are handed over. */
  private factsFirst(dir: string, source = { source: "task", ref: "" }) {
    const file = path.join(dir, "facts.json");
    const facts = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const row of Object.values<any>(facts)) {
      Object.assign(row, { expected: "known", ...source });
    }
    write(file, JSON.stringify(facts));
    this.check(dir);
  }

  private byDefault({ dir, kind, brief, lesson, onSibling }: Job, script: Script) {
    const quality = (q: number) => `quality ${q}${lesson === null ? "" : " fresh"}`;
    if (kind === "work") {
      let q: number;
      if (onSibling) {
        q =
          lesson === null
            ? (script.oldCheck ?? 3)
            : (script.freshCheck?.[Math.ceil(this.counts.fresh / 2) - 1] ?? 3);
      } else if (lesson === null)
        q = script.old[Math.min(this.counts.work++, script.old.length - 1)]!;
      else {
        const at = this.counts.fresh++;
        q = script.fresh![Math.floor(at / 2)]![at % 2]!;
      }
      write(path.join(dir, "answer.md"), `The answer, ${quality(q)}.\n`);
      for (const [name, text] of Object.entries(script.files?.(lesson) ?? {})) {
        write(path.join(dir, "files", name), text);
      }
    } else if (kind === "trials") {
      const trials = script.trials![this.counts.authors++ % 2]!;
      write(path.join(dir, "trials.json"), JSON.stringify({ trials }));
    } else if (kind === "solve") {
      const file = path.join(dir, "solved.json");
      const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
      for (const row of Object.values<any>(sheet)) {
        if (row.statement) {
          row.holds = true;
          continue;
        }
        const value = script.solve!(row.stdin, row.expect[0].proposed);
        if (value === null) row.undecided = true;
        else row.expect[0].value = value;
      }
      write(file, JSON.stringify(sheet));
    } else if (kind === "sibling") {
      const value = script.sibling ?? {
        title: "Another refund",
        task: "Another customer sends back a chair. What do we refund?",
        answer_key: "40",
        criteria,
      };
      write(path.join(dir, "sibling.json"), JSON.stringify(value));
    } else if (kind === "review") {
      const nth = this.counts.review++;
      const seen = this.qualityOf(path.join(dir, "work"));
      const second = script.secondReview ?? seen;
      const q = [seen, second, script.settles ?? second][nth]!;
      const file = path.join(dir, "review.json");
      const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
      for (const [id, row] of Object.entries<any>(sheet.checks))
        Object.assign(row, { pass: CHECK_IDS.indexOf(id) < q, why: "seen" });
      const missed = JSON.parse(read(path.join(dir, "failed-trials.json")) ?? "[]").length > 0;
      sheet.causes = q < 5 || missed ? ["The dates were worked out in the head."] : [];
      write(file, JSON.stringify(sheet));
    } else if (kind === "lesson") {
      const attempt = brief.includes("did not work") ? 2 : 1;
      const { meta, text } = script.lesson?.(attempt) ?? skillLesson(`refund-dates-${attempt}`);
      write(path.join(dir, "lesson.json"), JSON.stringify(meta));
      write(path.join(dir, "lesson.md"), text);
    } else {
      const second = this.counts.judge++ % 2 === 1;
      const file = path.join(dir, "scores.json");
      const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
      const letters = fs.readdirSync(dir).filter((name) => /^[A-H]$/.test(name));
      for (const letter of letters) {
        const text = read(path.join(dir, letter, "answer.md"))!;
        const other = (onSibling ? script.secondJudgeOnCheck : script.secondJudge) ?? 0;
        const bias = second && text.includes("fresh") ? other : 0;
        const q = this.qualityOf(path.join(dir, letter)) + bias;
        for (const [id, row] of Object.entries<any>(sheet.checks))
          row[letter] = CHECK_IDS.indexOf(id) < q;
      }
      for (const row of Object.values<any>(sheet.checks)) row.why = "compared";
      write(file, JSON.stringify(sheet));
    }
    this.check(dir);
  }

  private qualityOf(dir: string) {
    return Number(/quality (\d)/.exec(read(path.join(dir, "answer.md"))!)![1]);
  }

  /** The command a brief ends with. */
  check(dir: string) {
    const res = spawnSync(path.join(dir, "check"), [], { encoding: "utf8" });
    return { ok: res.status === 0, text: res.stdout };
  }

  /** A new run counts its tries from the start. */
  restart() {
    Object.assign(this.counts, { review: 0, work: 0, fresh: 0, judge: 0, authors: 0 });
  }

  nextId() {
    this.counts.sub += 1;
    return this.counts.sub;
  }
}

interface Answer {
  decision?: string;
  input?: string;
  output?: Record<string, unknown>;
  reply?: { calls?: { name: string; arguments: Record<string, unknown> }[]; text?: string };
  hold_notices?: string[];
  until?: string[];
}

/** One conversation: its Trace, the harness that keeps it, and the main Agent. */
export class Chat {
  readonly scratchpad: string;
  private readonly trace: string;
  private command = "";
  private offer = "";
  private callId = 0;
  /** Subagents at work, by id. */
  readonly working = new Map<string, { dir: string; session: string }>();
  /** What the user got to read, one entry per message. */
  readonly said: string[] = [];
  /** The host's record of the finished run. */
  event: Record<string, unknown> | null = null;
  /** Runs for every subagent started, with its Session. */
  onStart: ((session: string) => void) | null = null;
  /** How often the main Agent was asked for a message. */
  asked = 0;
  /** What it says when it is asked. */
  words: (chat: Chat) => string = () => "Still at work.";
  /** Which of the subagents at work ends next; the one that started first by default. */
  next: (ids: string[]) => number = () => 0;
  /** Whether all the subagents at work end at once, their notices in the same turn. */
  burst = false;
  /** What the harness answers instead of starting a subagent. */
  refusal = "";
  /** Whether the user stops the next reply of the script before its text. */
  cut = false;
  /** What the stop hook asked the harness to keep back, and the subagents whose notices wait. */
  private hold: { hold_notices: string[]; until: string[] } | null = null;
  private readonly settled: string[] = [];

  constructor(
    readonly stage: Stage,
    readonly id: string,
  ) {
    this.scratchpad = path.join(stage.agentDir, "scratchpad", id);
    this.trace = path.join(stage.agentDir, "traces", "2026-12-22", `${id}_001.jsonl`);
    this.record(this.trace, {
      type: "session_meta",
      payload: { session_id: id, agent_state: stage.state, workspace: stage.workspace },
    });
  }

  private record(file: string, ...records: object[]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const timestamp = new Date().toISOString();
    for (const r of records) fs.appendFileSync(file, `${JSON.stringify({ timestamp, ...r })}\n`);
  }
  private event_(payload: object) {
    this.record(this.trace, { type: "event_msg", payload });
  }
  private message(payload: object) {
    this.record(this.trace, { type: "model_msg", payload });
  }

  private hook(script: string, input: object) {
    const res = spawnSync(process.execPath, [path.join(HOOKS, script)], {
      input: JSON.stringify({ session_id: this.id, trace_path: this.trace, ...input }),
      encoding: "utf8",
    });
    if (res.status !== 0) throw new Error(`${script}: ${res.stderr}`);
    return res.stdout.trim() ? JSON.parse(res.stdout) : null;
  }

  /** The user sends a message with the mode on; returns what the hook adds to it. */
  send(prompt: string): string {
    this.event_({ type: "task_begin" });
    this.message({ type: "text", role: "user", text: prompt });
    const { context } = this.hook("start.mjs", {
      hook: "user_prompt",
      scratchpad_dir: this.scratchpad,
      prompt,
    });
    this.command = /`(\S+\/evolve\/evolve) /.exec(context)?.[1] ?? this.command;
    this.offer = / begin ([\w-]+)`/.exec(context)?.[1] ?? "";
    return `${context}\n${this.onPrompt(prompt)}`;
  }

  /** The user sends a message with the mode off; returns what the hook adds to it. */
  sendPlain(prompt: string): string {
    this.event_({ type: "task_begin" });
    this.message({ type: "text", role: "user", text: prompt });
    return this.onPrompt(prompt);
  }

  /** The hook that hears every message. */
  private onPrompt(prompt: string): string {
    const input = { hook: "user_prompt", scratchpad_dir: this.scratchpad, prompt };
    return this.hook("undo.mjs", input)?.context ?? "";
  }

  /** Sends what a report's button puts in the composer and runs the command the hook names. */
  press(button: string, { mode = false } = {}): string {
    const context = mode ? this.send(button) : this.sendPlain(button);
    const [, command, args] = /`(\S+\/evolve\/evolve) (undo[^`]*)`/.exec(context)!;
    this.command = command!;
    return this.run(...args!.split(" "));
  }

  /** Runs the mode's command as the main Agent's tool call. */
  run(...args: string[]): string {
    const res = spawnSync(this.command, args, { encoding: "utf8", cwd: this.stage.workspace });
    if (res.stderr) throw new Error(res.stderr);
    this.toolCall("exec_command", `${this.command} ${args.join(" ")}`, res.stdout);
    return res.stdout;
  }

  private toolCall(name: string, args: string, output: string) {
    const tool_call_id = `call-${++this.callId}`;
    this.message({ type: "tool_call", tool_call_id, name, arguments: JSON.stringify({ args }) });
    this.message({ type: "tool_call_output", tool_call_id, output });
  }

  private startSubagent(prompt: string) {
    if (this.refusal) return this.toolCall("run_subagent", prompt, this.refusal);
    const dir = /Read (\S+)\/BRIEF\.md/.exec(prompt)![1]!;
    const n = this.stage.nextId();
    const [id, session] = [`sub-${n}`, `${this.id}-child-${n}`];
    this.toolCall(
      "run_subagent",
      prompt,
      `[subagent started in background with subagent_id ${id}; Session ID: ${session}]`,
    );
    this.childTrace(session, `cat ${dir}/BRIEF.md`);
    this.onStart?.(session);
    this.working.set(id, { dir, session });
  }

  /** What a subagent ran, as its own Trace tells. */
  childTrace(session: string, command: string, output = "") {
    const file = path.join(this.stage.agentDir, "traces", "2026-12-22", `${session}_001.jsonl`);
    this.record(file, {
      type: "model_msg",
      payload: {
        type: "tool_call",
        tool_call_id: `c-${this.callId}`,
        name: "exec_command",
        arguments: command,
      },
    });
    this.record(file, {
      type: "model_msg",
      payload: { type: "tool_call_output", tool_call_id: `c-${this.callId}`, output },
    });
    this.record(file, {
      type: "event_msg",
      payload: { type: "token_usage", request: { cache_read: 10, cache_write: 5, output: 1 } },
    });
  }

  /** The main Agent writes the standard and begins the run; returns what the command prints. */
  begin(setup: object = { context: "", criteria }) {
    write(path.join(this.scratchpad, "evolve", this.offer, "setup.json"), JSON.stringify(setup));
    return this.run("begin", this.offer);
  }

  /** The turn that begins a run, to its end. */
  start(setup?: object, words = "On it.") {
    this.begin(setup);
    return this.endTurn(words);
  }

  private say(text: string) {
    this.said.push(text);
    this.message({ type: "text", role: "assistant", text });
  }

  /** The main Agent's request: it says what it likes. */
  private ask() {
    this.asked += 1;
    this.say(this.words(this));
    this.event_({ type: "request_end", status: "completed" });
  }

  private consult(notices = false): Answer | null {
    const answer = this.hook("stop.mjs", { hook: "stop", ...(notices ? { notices } : {}) });
    if (answer?.output) this.event = answer.output;
    if (!notices) this.hold = answer?.until ? answer : null;
    return answer;
  }

  /** Plays a reply of the script as the assistant's; false when the user stopped it. */
  private playReply({ calls = [], text }: NonNullable<Answer["reply"]>) {
    for (const call of calls) this.startSubagent(String(call.arguments.prompt));
    if (this.cut) {
      this.cut = false;
      this.event_({ type: "abort" });
      return false;
    }
    if (text) this.say(text);
    this.event_({ type: "request_end", status: "completed" });
    return true;
  }

  /** The harness puts a finished Task to the stop hook, and goes on for as long as that answers. */
  private afterTask(goesOn: boolean) {
    const first = this.consult();
    let answer = first;
    for (let turn = 0; turn < 6; turn += 1) {
      if (!goesOn || (!answer?.reply && answer?.decision !== "continue")) return first;
      if (answer.reply) goesOn = this.playReply(answer.reply);
      else {
        this.event_({ type: "task_begin" });
        this.message({ type: "text", role: "user", sender: "harness", text: answer.input });
        this.ask();
      }
      answer = this.consult();
    }
    throw new Error("the stop hook never let go");
  }

  /** The main Agent says something and its turn ends; returns what the stop hook answers. */
  endTurn(text: string, end: "completed" | "abort" = "completed") {
    this.say(text);
    this.event_(end === "abort" ? { type: "abort" } : { type: "request_end", status: end });
    return this.afterTask(end === "completed");
  }

  /** The harness forgets what it kept in memory: which notices wait for one another. */
  restartHarness() {
    this.hold = null;
  }

  /**
   * Reports subagents as over, in a turn of its own. The stop hook answers it when it had asked to
   * wait for them, else the main Agent does.
   */
  deliver(ids: string[], status = "completed") {
    const kept = ids.every((id) =>
      [...(this.hold?.hold_notices ?? []), ...(this.hold?.until ?? [])].includes(id),
    );
    this.event_({ type: "task_begin" });
    for (const id of ids) {
      this.working.delete(id);
      this.message({
        type: "text",
        role: "user",
        sender: "harness",
        text: `[background_task_done]\nkind: subagent\nid: ${id}\nstatus: ${status}\n[/background_task_done]`,
      });
    }
    const answer = kept ? this.consult(true) : null;
    let goesOn = true;
    if (answer?.reply) goesOn = this.playReply(answer.reply);
    else {
      if (answer?.decision === "continue")
        this.message({ type: "text", role: "user", sender: "harness", text: answer.input });
      this.ask();
    }
    return this.afterTask(goesOn);
  }

  /** One subagent ends. The harness keeps its notice back for as long as the stop hook asked. */
  step(script: Script): boolean {
    const ended = [...this.working.keys()].filter((id) => !this.settled.includes(id));
    if (ended.length === 0) return false;
    for (const id of this.burst ? ended : [ended[this.next(ended) % ended.length]!]) {
      this.stage.perform(this.working.get(id)!.dir, script);
      this.settled.push(id);
    }
    const waits = this.hold?.until.some((id) => !this.settled.includes(id));
    const held = waits ? [...this.hold!.hold_notices, ...this.hold!.until] : [];
    const due = this.settled.filter((id) => !held.includes(id));
    if (due.length === 0) return true;
    for (const id of due) this.settled.splice(this.settled.indexOf(id), 1);
    this.deliver(due);
    return true;
  }

  /** Plays the run to its end. */
  play(script: Script) {
    for (let i = 0; i < 80; i += 1) if (!this.step(script)) return;
    throw new Error("the run never ended");
  }

  /** A task from the user's message to the end of the run. */
  evolve(prompt: string, script: Script, setup?: object) {
    this.stage.restart();
    this.send(prompt);
    this.start(setup);
    this.play(script);
    return this.said.at(-1)!;
  }

  current(): Record<string, any> {
    return JSON.parse(fs.readFileSync(path.join(this.scratchpad, "EVOLVE.json"), "utf8"));
  }
}
