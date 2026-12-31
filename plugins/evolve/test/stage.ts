/**
 * A stage for the mode's scripts: an Agent directory on disk, the main Agent's Trace, and a cast
 * that plays the background subagents. The scripts run as the harness runs them, as Node
 * subprocesses with JSON on stdin; what the stop hook answers is played as the harness plays it.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const HOOKS = path.resolve(import.meta.dirname, "../hooks");
const WINDOWS = process.platform === "win32";

const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null);

/** A task whose result is a program that names the numbers it can double, and one that is a text. */
export const PROGRAM = "Write double.sh: it reads a number and prints it doubled. Keep it short.";
export const LETTER = "Write a letter to the neighbours about the works on Monday.";

/** A program that doubles every number up to `most` and says "?" beyond. */
export const doubles = (most: number) =>
  `read n\nif [ "$n" -le ${most} ]; then echo $((n * 2)); else echo "?"; fi\n`;
/** A letter that answers every question up to `most`. */
export const letter = (most: number) => `Dear neighbours, answered: ${most}.`;

export interface Script {
  /** How many of the 20 checks of each author the first version, the better one and the tries pass. */
  first: number;
  final: number;
  without?: number[];
  having?: number[];
  /** Whether the letter also lies in the Workspace, as letter.md. */
  asFile?: boolean;
  /** How many checks the grader throws out. */
  throwsOut?: number;
  /** How often the main Agent leaves the card and the version out of a message. */
  dropsEnd?: number;
  /** Tries that put their program into a folder of their own, or forget it once. */
  inFolder?: number[];
  forgets?: number[];
  /** Whether the worker leaves no lesson, or does not come back in time. */
  noLesson?: boolean;
  slowWorker?: boolean;
  /** What the one reader of a quick check names, and whether he comes back. */
  mistakes?: { what: string; right: string; proof: string }[];
  slowReader?: boolean;
  /** What a subagent writes where the user may read it, instead of "a question mark". */
  came?: string;
  /** Steps whose subagent hands in nothing, and how often. */
  empty?: Record<string, number>;
}
const N = 20;

interface Job {
  id: string;
  step: string;
  session: string;
  dir: string;
}
interface Answer {
  decision?: string;
  input?: string;
  output?: Record<string, unknown>;
  hold_notices?: { notices: string[] }[];
  subagent_workspace?: string;
  wake_after_s?: number;
}

export class Stage {
  readonly root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-evolve-"));
  readonly agentDir = path.join(this.root, "agents", "a1");
  readonly state = path.join(this.agentDir, "agent_state");
  readonly workspace = path.join(this.root, "workspace");
  readonly scratchpad = path.join(this.agentDir, "scratchpad", "s1");
  private readonly trace = path.join(this.agentDir, "traces", "2026-12-22", "s1_001.jsonl");
  private ahead = 0;
  private calls = 0;
  private command = "";
  private readonly working = new Map<string, Job>();
  private wakeAfter = 0;
  private readonly program: boolean;
  /** What the user got to read, and the host's record of the finished run. */
  readonly said: string[] = [];
  /** What the main Agent was told to pass on, and in which words. */
  readonly news: { order: string; text: string }[] = [];
  /** What he was to be told at the beginning. */
  opening = "";
  event: Record<string, unknown> | null = null;
  /** The subagents started so far by step, and those the main Agent was told to stop. */
  readonly started: string[] = [];
  readonly aborted: string[] = [];
  /** Whether the user forbids the command that carries something out. */
  forbids = false;
  /** Runs just before the main Agent does the user's task. */
  beforeFirst: () => void = () => {};
  /** Whether the model fails every request. */
  down = false;
  /** Runs when a subagent has done its job, before it is reported. */
  after: (step: string, job: Job) => void = () => {};
  /** Runs before a subagent does its job. */
  before: (step: string, job: Job) => void = () => {};

  constructor(
    readonly request: string,
    readonly script: Script,
  ) {
    this.program = request === PROGRAM;
    write(path.join(this.state, "system_config.yaml"), "name: tester\nversion: 4\n");
    write(path.join(this.state, "AGENTS.md"), "# Notes\n");
    write(path.join(this.workspace, "notes.txt"), "the user's own\n");
  }
  dispose() {
    fs.rmSync(this.root, { recursive: true, force: true });
  }

  file(name: string) {
    return read(path.join(this.workspace, name));
  }
  run() {
    return JSON.parse(read(path.join(this.scratchpad, "EVOLVE.json"))!);
  }
  version() {
    return Number(/^version: (\d+)$/m.exec(read(path.join(this.state, "system_config.yaml"))!)![1]);
  }
  skills() {
    const dir = path.join(this.state, "skills");
    return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  }
  /** Every file below a folder with its hash. */
  bytes(dir = this.state) {
    return Object.fromEntries(
      fs
        .readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => path.join(e.parentPath, e.name))
        .sort()
        .map((f) => [
          path.relative(dir, f),
          createHash("sha256").update(fs.readFileSync(f)).digest("hex"),
        ]),
    );
  }

  private record(file: string, ...records: object[]) {
    const at = new Date(Date.now() + this.ahead);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    for (const r of records)
      fs.appendFileSync(file, `${JSON.stringify({ timestamp: at.toISOString(), ...r })}\n`);
    fs.utimesSync(file, at, at);
  }
  private text(file: string, role: string, text: string, sender?: string) {
    const payload = { type: "text", role, text, ...(sender ? { sender } : {}) };
    this.record(file, { type: "model_msg", payload });
  }
  private event_(payload: object, file = this.trace) {
    this.record(file, { type: "event_msg", payload });
  }
  private exec(command: string, args: string[], input?: string) {
    const clock = pathToFileURL(path.join(import.meta.dirname, "clock.mjs")).href;
    const cmd = command.endsWith(".cmd");
    const res = spawnSync(cmd ? `"${command}"` : command, args, {
      encoding: "utf8",
      input: input ?? "",
      cwd: this.workspace,
      shell: cmd,
      env: {
        ...process.env,
        NODE_OPTIONS: `--import ${clock}`,
        PLAY_AHEAD_MS: String(this.ahead),
      },
    });
    if (res.stderr) throw new Error(res.stderr);
    return res.stdout;
  }
  private hook(script: string, input: object) {
    const out = this.exec(
      process.execPath,
      [path.join(HOOKS, script)],
      JSON.stringify({ session_id: "s1", trace_path: this.trace, ...input }),
    );
    return out.trim() ? JSON.parse(out) : null;
  }
  /** A subagent reads a file. */
  opens({ session }: Job, file: string) {
    this.call("read_file", { file_path: file }, "…", this.childFile(session));
  }
  private call(name: string, args: object, output: string, trace = this.trace) {
    const tool_call_id = `call-${(this.calls += 1)}`;
    this.record(
      trace,
      {
        type: "model_msg",
        payload: { type: "tool_call", tool_call_id, name, arguments: JSON.stringify(args) },
      },
      { type: "model_msg", payload: { type: "tool_call_output", tool_call_id, output } },
    );
  }

  // -------------------------------------------------------------- the main Agent

  /** The user's message, and what the hooks add to it. */
  send(prompt: string, { mode = true } = {}): string {
    const input = { hook: "user_prompt", scratchpad_dir: this.scratchpad, prompt };
    const context = [mode && this.hook("start.mjs", input), this.hook("message.mjs", input)]
      .map((a) => a?.context ?? "")
      .join("\n");
    // As in the harness: before the first answer to it, a conversation has no Trace.
    if (!fs.existsSync(this.trace))
      this.record(this.trace, {
        type: "session_meta",
        payload: { session_id: "s1", agent_state: this.state, workspace: this.workspace },
      });
    this.event_({ type: "task_begin" });
    this.text(this.trace, "user", prompt);
    this.command = /`"?([^`"]*\/evolve\/evolve(?:\.cmd)?)"? /.exec(context)?.[1] ?? this.command;
    return context;
  }
  /** Runs the mode's command as the main Agent's tool call. */
  tool(...args: string[]) {
    const out = this.exec(this.command, args);
    this.call("exec_command", { cmd: `${this.command} ${args.join(" ")}` }, out);
    return out;
  }
  /** Its turn ends with these words, and the harness asks the stop hook. */
  endTurn(words: string, end: object = { type: "request_end", status: "completed" }) {
    if (words) this.say(words);
    this.event_(end);
    this.goOn(this.hook("stop.mjs", { hook: "stop" }));
  }
  /** The first version: what the main Agent does with the user's message. */
  firstVersion() {
    this.send(this.request);
    this.opening = /<message>\n(.*)\n<\/message>/s.exec(this.tool("begin"))![1];
    this.endTurn("");
  }
  /** The same for work that only gets one quick check: the main Agent does it in the same turn. */
  onlyChecked() {
    this.send(this.request);
    this.tool("check");
    this.endTurn(this.doTask());
    this.play();
  }
  doTask() {
    this.beforeFirst();
    if (this.program) write(path.join(this.workspace, "double.sh"), doubles(this.script.first));
    else if (this.script.asFile)
      write(path.join(this.workspace, "letter.md"), letter(this.script.first));
    return this.program ? "Here is double.sh." : letter(this.script.first);
  }

  private goOn(from: Answer | null) {
    let answer = from;
    for (let turn = 0; turn < 60; turn += 1) {
      this.wakeAfter = answer?.wake_after_s ?? 0;
      if (answer?.output) this.event = answer.output;
      if (answer?.decision !== "continue") return;
      this.event_({ type: "task_begin" });
      this.text(this.trace, "user", answer.input!, "harness");
      if (!this.down) this.obey(answer);
      this.event_({ type: "request_end", status: this.down ? "failed" : "completed" });
      answer = this.hook("stop.mjs", { hook: "stop" });
    }
    throw new Error("the stop hook never let go");
  }
  private obey({ input = "", subagent_workspace }: Answer) {
    const start = /^\{"description".*\}$/m.exec(input);
    if (start) return this.start(JSON.parse(start[0]).prompt, subagent_workspace!);
    if (input.includes("now do what the user asked")) return this.say(this.doTask());
    const abort = /write nothing: ([\w, -]+)\./.exec(input);
    if (abort)
      for (const id of abort[1]!.split(", ")) {
        this.call("input_subagent", { subagent_id: id, abort: true }, "[subagent aborted]");
        this.aborted.push(this.working.get(id)?.step ?? id);
        this.working.delete(id);
      }
    else if (input.includes("for mistakes and names those below")) {
      this.news.push({ order: input, text: input });
      this.say("Somebody else checked it; one thing is put right.");
    } else if (/evolve(?:\.cmd)?"? take`/.test(input)) {
      if (this.forbids)
        return this.call("exec_command", { cmd: "take" }, "Tool call denied by user");
      this.hear(input, this.tool("take").trim());
    } else {
      const at = input.indexOf("\n\n");
      this.hear(input.slice(0, at), input.slice(at + 2));
    }
  }
  private hear(order: string, text: string) {
    this.news.push({ order, text });
    this.pass_on(text);
  }
  /** A message to the user, whole or without its end. */
  private pass_on(text: string) {
    const drops = (this.script.dropsEnd ?? 0) > 0;
    if (drops) this.script.dropsEnd! -= 1;
    const end = /^(<|The Agent stays|\*\*The Agent is now)/;
    const parts = text.split("\n\n").filter((part) => !drops || !end.test(part));
    this.say(parts.join("\n\n") || "Done.");
  }
  private say(words: string) {
    this.said.push(words);
    this.text(this.trace, "assistant", words);
  }
  private start(prompt: string, workspace: string) {
    const n = (this.calls += 1);
    const [id, session] = [`sub${n}`, `s1-child-${n}`];
    const dir = path.dirname(workspace);
    this.call(
      "run_subagent",
      { prompt },
      `[subagent started in background with subagent_id ${id}; Session ID: ${session}]`,
    );
    const { step } = this.run().jobs.find((j: Job) => j.id === path.basename(dir));
    this.text(this.childFile(session), "user", prompt);
    this.started.push(step);
    this.working.set(id, { id, step, session, dir });
  }
  private childFile(session: string) {
    return path.join(this.agentDir, "traces", "2026-12-22", `${session}_001.jsonl`);
  }

  // -------------------------------------------------------------- time and the subagents

  /** Time passes in which nobody gives a sign of life. */
  timePasses(seconds: number) {
    this.ahead += 1000 * seconds;
  }
  /** Time passes without anything else, and the hook is asked if it wanted to be. */
  pass(seconds: number) {
    this.timePasses(seconds);
    // Whoever is at work gives a sign of life now and then.
    for (const { session } of this.working.values())
      this.event_({ type: "request_end", status: "completed" }, this.childFile(session));
    if (this.wakeAfter > 0) this.goOn(this.hook("stop.mjs", { hook: "stop", wake: true }));
  }
  /** One subagent does its job and is reported; false when nobody is at work. */
  step(): boolean {
    const free = [...this.working.values()].find(
      (j) =>
        !(this.script.slowWorker && j.step === "work") &&
        !(this.script.slowReader && j.step === "check"),
    );
    if (!free) {
      if (this.working.size === 0 && !(this.wakeAfter > 0 && this.run().status === "running"))
        return false;
      this.pass(150);
      return true;
    }
    this.before(free.step, free);
    const failed = this.down;
    if (!failed) this.perform(free);
    this.after(free.step, free);
    this.working.delete(free.id);
    this.over(free.id, failed ? "failed" : "completed");
    return true;
  }
  over(id: string, status = "completed") {
    this.event_({ type: "task_begin" });
    const text = `[background_task_done]\nkind: subagent\nid: ${id}\nstatus: ${status}\n[/background_task_done]`;
    this.text(this.trace, "user", text, "harness");
    this.goOn(this.hook("stop.mjs", { hook: "stop", notices: true }));
  }
  atWork() {
    return [...this.working.values()];
  }
  /** Plays the run to its end. */
  play() {
    for (let i = 0; i < 80; i += 1) if (!this.step()) return;
    throw new Error("the run never ends");
  }
  evolve() {
    this.firstVersion();
    this.play();
  }

  /** The command a subagent was given. */
  exam(dir: string, ...command: string[]) {
    const args = command.length > 0 ? command : ["exam"];
    return this.exec(path.join(dir, `evolve${WINDOWS ? ".cmd" : ""}`), args);
  }

  /** Check `n` asks for the number n, or for an answer to question n; `secret` marks the hidden ones. */
  private checks(secret: string) {
    return Array.from({ length: N }, (_, i) => ({
      tried: `Asks for ${i + 1}${secret}.`,
      right: this.program ? String(2 * (i + 1)) : `answers question ${i + 1}`,
      words: "doubled",
      ...(this.program ? { run: "sh double.sh", stdin: String(i + 1) } : {}),
      ...(i === 0 ? { wish: true } : {}),
    }));
  }
  /** How good a version is: read from its program or its words. */
  private quality(folder: string, words: string) {
    const program = ["double.sh", "out/double.sh"].map((f) => read(path.join(folder, f)));
    const text = program.find((f) => f !== null) ?? read(words) ?? "";
    return Number(/-le (\d+)/.exec(text)?.[1] ?? /answered: (\d+)/.exec(text)?.[1] ?? 0);
  }
  private mark(file: string, quality: (label: string) => number) {
    const rows = JSON.parse(read(file)!);
    for (const row of rows)
      for (const label of Object.keys(row.right)) {
        row.right[label] = Number(/\d+/.exec(row.tried)![0]) <= quality(label);
        if (!row.right[label]) row.came[label] = this.script.came ?? "a question mark";
      }
    write(file, JSON.stringify(rows));
  }
  private throwOut(file: string, count = 0) {
    const rows = JSON.parse(read(file)!);
    for (const row of rows.slice(0, count)) row.void = "The task says otherwise.";
    write(file, JSON.stringify(rows));
  }
  private makes(dir: string, quality: number, session: string) {
    if (this.program) write(path.join(dir, "double.sh"), doubles(quality));
    this.text(this.childFile(session), "assistant", this.program ? "Done." : letter(quality));
  }

  private perform({ step, dir, session }: Job) {
    const work = path.join(dir, "work");
    const { script } = this;
    const file = (name: string) => path.join(work, name);
    if ((script.empty?.[step] ?? 0) > 0) return void (script.empty![step]! -= 1);
    const kind = step.replace(/-\d+$/, "");
    const nth = Number(/-(\d+)$/.exec(step)?.[1] ?? 1);
    if (kind === "open" || kind === "sealed" || kind === "sibling") {
      write(file("checks.json"), JSON.stringify(this.checks(kind === "open" ? "" : " in secret")));
      if (kind === "sibling") write(file("task.md"), "Triple trouble\nWrite double.sh for others.");
    } else if (kind === "apart" && !this.program) {
      write(file(nth > 2 ? "none.md" : "figures.md"), "Monday");
    } else if (kind === "apart") {
      // Together they bring 1 to 120 in turn; the second author does not say what is right.
      const inputs = Array.from({ length: 30 }, (_, i) => 4 * i + nth);
      const right = (n: number) => (nth === 2 ? {} : { right: `${2 * n}` });
      write(
        file("inputs.json"),
        JSON.stringify(inputs.map((n) => ({ stdin: `${n}`, ...right(n) }))),
      );
    } else if (kind === "work") {
      if (this.program) write(file("result/double.sh"), doubles(script.final));
      else write(file("answer.md"), letter(script.final));
      if (script.asFile) write(file("result/letter.md"), letter(script.final));
      if (script.noLesson) return;
      write(file("faults.md"), "- Large numbers get a question mark.");
      write(
        file("lesson/SKILL.md"),
        "---\nname: small-doublers\ndescription: Use for small programs that double.\n---\nMind the limit. Ask jo@firm.com.\n",
      );
    } else if (kind === "grade" || kind === "judge") {
      this.mark(file("marks.json"), (l) => this.quality(file(l), file(`${l}.md`)));
      if (kind === "grade") this.throwOut(file("marks.json"), script.throwsOut);
    } else if (kind === "check") {
      write(file("mistakes.json"), JSON.stringify(script.mistakes ?? []));
    } else if (kind === "try") {
      const without = script.without ?? [8, 8, 9, 9];
      const having = script.having ?? [16, 16, 17, 17];
      const all = [...without, ...having];
      const forgot = script.forgets?.indexOf(nth) ?? -1;
      if (forgot >= 0) {
        script.forgets!.splice(forgot, 1);
        return this.text(this.childFile(session), "assistant", "Done.");
      }
      this.makes(script.inFolder?.includes(nth) ? file("out") : work, all[nth - 1]!, session);
    }
    if (!["work", "try"].includes(kind))
      if (!this.exam(dir).startsWith("OK")) throw new Error(`${step}: ${this.exam(dir)}`);
  }
}
