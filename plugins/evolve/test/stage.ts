/**
 * A stage for the mode's scripts: an Agent directory on disk, the main Agent's Trace, and a cast
 * that plays the background subagents. The scripts run as the harness runs them, as Node
 * subprocesses with JSON on stdin, and what the stop hook answers is played as the harness plays
 * it. Only the many looks of those who wait are asked for directly, since each would cost a process.
 * The main Agent is a model that starts what it is told to and says things in its own words.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { waitForNext } from "../hooks/wait.mjs";

const HOOKS = path.resolve(import.meta.dirname, "../hooks");

/**
 * What must be right, 50 points, then three parts in levels, 50 points. An answer of quality 6
 * passes the first six statements. 4 of them are worth 50 points, 8 are 67, 12 are 83, 16 are 100.
 */
export const criteria = [
  { name: "Amount", points: 30, checks: ["the amount is right", "the fee is right"], judged: true },
  {
    name: "Dates",
    points: 20,
    checks: ["the dates are right", "the limit is right"],
    judged: true,
  },
  { name: "Proof", points: 17, levels: ["shows the sum", "names the rule", "names the paragraph"] },
  { name: "Next step", points: 16, levels: ["says what to do", "says by when", "says what else"] },
  { name: "Risk", points: 17, levels: ["says one", "says how likely", "says how to avoid it"] },
];
/** The same with facts, so that a key conclusion is worked out. */
export const factual = criteria.map(({ judged: _, ...c }: Record<string, unknown>) => c);
/**
 * The same as somebody writes it who wants a program, with his own points. Where nobody can agree on
 * tests for it, judges score it by these.
 */
export const asProgram = (list: Record<string, unknown>[]) =>
  list.map(({ judged, ...c }, i) => ({
    ...c,
    given: true,
    ...(i === 0 ? { run: true } : { judged }),
  }));
const IDS = [
  "1a",
  "1b",
  "2a",
  "2b",
  "3a",
  "3b",
  "3c",
  "3d",
  "4a",
  "4b",
  "4c",
  "4d",
  "5a",
  "5b",
  "5c",
  "5d",
];

export interface Job {
  dir: string;
  kind:
    | "work"
    | "trials"
    | "solve"
    | "key"
    | "agree"
    | "case"
    | "review"
    | "optimize"
    | "lesson"
    | "judge"
    | "count"
    | "read"
    | "inputs"
    | "decide"
    | "look"
    | "mend"
    | "moments"
    | "use"
    | "mark"
    | "second"
    | "veto";
  /** What the subagent was told. */
  brief: string;
  /** The lesson a worker was given; null for the current version. */
  lesson: string | null;
  /** The number of the task it works on: 0 for the user's own. */
  task: number;
}

/** How good the answers are: quality 0 to 16, see `criteria`. */
export interface Script {
  /** The situations an author writes, by his number; plain ones when absent. */
  moments?: (author: number) => Moment[] | null;
  /**
   * Whether a version handles situation number `n`, of those that were open to its author or of those
   * nobody had seen; what its quality says when absent.
   */
  handles?: (n: number, improved: boolean, open: boolean) => boolean;
  /** What a marker says of a sentence; whether it is the right one when absent. */
  marks?: (sentence: string, right: string) => boolean;
  /** What a second look says of a sentence that was called wrong. */
  seconds?: (sentence: string, right: string) => boolean;
  /** What a reader finds behind a situation a good first result does not handle; "missing" when absent. */
  behind?: (n: number, reader: number) => { finding: string; part?: string };
  /** The first result; 8 when absent. */
  first?: number;
  /** What the second reviewer sees in it; the same as the first one when absent. */
  secondReview?: number;
  /** What the third one finds on the facts those two disagree on; as the second when absent. */
  settles?: number;
  /** What each round makes of the best result so far; null hands it back unchanged. */
  rounds?: (number | null)[];
  /** What the optimiser puts behind the answer, and what it says that is good for. */
  adds?: string;
  accounts?: { part: string; without: string }[];
  /** The facts an optimiser says came in, with their sources. */
  sources?: { claim: string; source: string; ref?: string }[];
  /** What the third one says of a line only one judge calls wrong; true when absent. */
  stands?: boolean;
  /** Whether whoever corrects a false line only puts another false one in its place. */
  mendsBadly?: boolean;
  /** What he puts in its place; nothing when absent. */
  mends?: string;
  /** What the two judges who confirm a gain see differently in an improved result. */
  confirms?: number[];
  /** Tries of the current version at the other tasks, by task: 8 when absent. */
  without?: number[];
  /** Tries with the lesson: 12 when absent. */
  with?: number;
  /** Whether the task has no second of its kind. */
  alone?: boolean;
  /** The trials each author writes; the first one's come first. */
  trials?: Trial[][];
  /** What the authors of the set nobody is shown write; without it they write the same as the rest. */
  guard?: Trial[][];
  /** The lines the versions of a program are compared on, by who writes them; plain ones when absent. */
  inputs?: string[][];
  /** What an optimiser says is wrong with trials that fail, by their inputs and his values. */
  objects?: { stdin: string; right: string[] | null }[];
  /** What somebody else works out for an input; null when the words do not decide it. */
  solve?: (stdin: string[], proposed: string[] | undefined) => string | null;
  /** What the two find for the key conclusion, nothing when it is a matter of taste; `null` never comes back. */
  key?: (Finding[] | null)[];
  /** The same for the next task of the kind. */
  checkKey?: (Finding[] | null)[];
  /** What the third one settles on where they differ; null when he cannot. */
  settlesKey?: string | null;
  /** The sentence he writes for the user. */
  says?: string;
  /** What he does to a check of the standard. */
  corrects?: Record<string, { verdict: string; text?: string }>;
  /** What the answers conclude, by who wrote them (`work` or `optimize`) and how many came before. */
  concludes?: (kind: string, nth: number) => string;
  /** Where a reviewer or a judge says it has its facts from. */
  source?: { source: string; ref: string };
  lesson?: { meta: Record<string, unknown>; text: string };
  /** What a fresh reader says he cannot carry out of a lesson, one list for each he is given. */
  cannot?: { step: string; why: string }[][];
  /** Files an answer comes with, by who wrote it (`with`: who had the lesson) and how many came before. */
  files?: (kind: string, nth: number) => Record<string, string>;
  /** Judges who first set the verdict on this check against their own reason; what they are told then. */
  slips?: { check: string; told: string[] };
  /** Runs when a subagent opens its folder, before it has written anything. */
  opens?: (dir: string, kind: Job["kind"]) => void;
  /** Runs before the default behaviour; returning true replaces it. */
  act?: (job: Job, stage: Stage) => boolean | void;
}

/** A moment in which somebody uses the result, with what is right then. */
export interface Moment {
  has: string;
  file: string;
  situation: string;
  from: string;
  right: string;
}
/** Situations in so few words that no two of them are put alike. */
export const moments = (author: number): Moment[] =>
  Array.from({ length: 20 }, (_, i) => ({
    has: "The clerk",
    file: "reply",
    situation: `Case ${author}-${i + 1}`,
    from: "the message",
    right: `pays sum ${author}-${i + 1}`,
  }));

export interface Finding {
  words: string;
  what: string;
  value: string;
  source?: string;
  ref?: string;
}

export interface Trial {
  criterion: number;
  command: string;
  stdin: string[];
  expect?: { what: string; value: string }[];
  statement?: string;
  hard?: string;
  because: string;
}

const DEADLOCK = "every subagent waits, and nobody will ever call the main Agent";

const LESSON =
  "First list every date in the message. Then work out the difference with a command, never in your head, and compare each with the limit before you write the answer.";

export const skillLesson = (name = "refund-dates", text = LESSON) => ({
  meta: {
    kind: "skill",
    name,
    description: "Use when a refund or a deadline depends on dates.",
    summary: "Work out dates with a command.",
    causes: [1],
    better: [{ what: "The sum", before: "missing", after: "worked out step by step" }],
  },
  text,
});

/** A lesson as its author hands it in: what is better rests on the first line of the better answer. */
export function lessonMeta(dir: string, meta: { better?: object[] }) {
  const [words] = read(path.join(dir, "after/answer.md"))!.trim().split("\n");
  return JSON.stringify({ ...meta, better: meta.better?.map((b) => ({ words, ...b })) });
}

const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null);

/** The step of the run a job folder belongs to. */
export function stepOf(dir: string): string {
  const run = JSON.parse(fs.readFileSync(path.join(dir, "../../../EVOLVE.json"), "utf8"));
  return run.jobs.find((j: { id: string }) => j.id === path.basename(dir))?.step ?? "";
}
/** Which author of the guard set a job folder belongs to, if any. */
const guardAuthor = (dir: string) => Number(/guard-trials-(\d+)$/.exec(stepOf(dir))?.[1] ?? 0);

/** Every sheet of a list that comes in several files, changed in place. */
function fillIn(dir: string, name: string, fill: (row: any, id: string) => void) {
  for (const file of fs.readdirSync(dir).filter((f) => f.startsWith(`${name}-`))) {
    const at = path.join(dir, file);
    const sheet = JSON.parse(fs.readFileSync(at, "utf8"));
    for (const [id, row] of Object.entries(sheet)) fill(row, id);
    fs.writeFileSync(at, JSON.stringify(sheet));
  }
}

export class Stage {
  readonly root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-evolve-"));
  readonly agentDir = path.join(this.root, "agents", "a1");
  readonly state = path.join(this.agentDir, "agent_state");
  readonly snapshots = path.join(this.agentDir, "snapshots");
  readonly workspace = path.join(this.root, "workspace");
  /** How many have reviewed the first result, by task. */
  private reviews: Record<number, number> = {};
  private counts = {
    rounds: 0,
    cases: 0,
    confirms: 0,
    authors: 0,
    inputs: 0,
    key: 0,
    checkKey: 0,
    written: 0,
    sub: 0,
    disputed: 0,
    readers: 0,
    slack: 0,
  };

  /** What a check command said last. */
  lastCheck = "";
  /** The answer of a subagent that did the task: it hands it in as its last message. */
  answer = "";
  /** The order a judge puts the letters in, in place of the one the answers deserve. */
  ranks: string[] | null = null;

  /** `scored`: every task is a program that nobody can agree on tests for, so judges score it. */
  constructor(readonly scored = false) {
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
    this.lastCheck = "";
    this.answer = "";
    this.ranks = null;
    const brief = fs.readFileSync(path.join(jobDir(dir), "BRIEF.md"), "utf8");
    const { kind } = JSON.parse(fs.readFileSync(path.join(jobDir(dir), "job.json"), "utf8"));
    const lesson =
      read(path.join(dir, "skill", "SKILL.md")) ?? read(path.join(dir, "instruction.md"));
    const task = Number(/Another customer, number (\d)/.exec(brief)?.[1] ?? 0);
    const job: Job = { dir, kind, brief, lesson, task };
    script.opens?.(dir, kind);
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

  /** An answer of some quality, with what else the script gives it. */
  private handIn(dir: string, kind: string, quality: number, script: Script, author = kind) {
    const nth = this.counts.written++;
    const conclusion = script.concludes ? ` It is ${script.concludes(kind, nth)}.` : "";
    const by = kind === "optimize" ? " improved" : "";
    const text = `The answer, quality ${quality}${by}.${conclusion}\n${kind === "optimize" ? (script.adds ?? "") : ""}`;
    if (kind === "work") this.answer = text;
    else write(path.join(dir, "answer.md"), text);
    for (const [name, text] of Object.entries(script.files?.(author, nth) ?? {}))
      write(path.join(dir, "files", name), text);
  }

  private byDefault({ dir, kind, lesson, task }: Job, script: Script) {
    if (kind === "work") {
      const without = task === 0 ? script.first : script.without?.[task - 1];
      const quality = lesson === null ? (without ?? 8) : (script.with ?? 12);
      this.handIn(dir, kind, quality, script, lesson === null ? kind : "with");
    } else if (kind === "optimize") {
      const rounds = script.rounds ?? [12];
      const quality = rounds[Math.min(this.counts.rounds++, rounds.length - 1)]!;
      if (quality !== null) this.handIn(dir, kind, quality, script);
      const faults = [{ fault: "the sum was missing", change: "worked it out" }];
      write(
        path.join(dir, "log.json"),
        JSON.stringify({
          faults,
          longer: script.accounts,
          added: script.sources ?? [],
          wrong_trials: (script.objects ?? []).map(({ stdin, right }) => ({
            id: this.trialOn(dir, stdin),
            right,
            words: "What do we refund",
            why: "The task says so.",
          })),
        }),
      );
    } else if (kind === "inputs") {
      const nth = this.counts.inputs++;
      const some = script.inputs?.[nth % script.inputs.length] ?? [];
      // Put so much alike that the script keeps one of them.
      const more = Array.from({ length: 36 }, (_, i) => `tell me what comes out for ${i}`);
      const inputs = [...some, ...more].map((n) => ({ command: "awk -f calc.awk", stdin: [n] }));
      write(path.join(dir, "inputs.json"), JSON.stringify({ inputs }));
    } else if (kind === "decide") {
      const file = path.join(dir, "decided.json");
      const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
      for (const row of Object.values<any>(sheet)) {
        const value = script.solve!(row.stdin, undefined);
        if (value === null) row.undecided = true;
        else if (value === "NaN") row.same = true;
        else Object.assign(row, { expect: [{ what: "the result", value }], because: "the rule" });
      }
      write(file, JSON.stringify(sheet));
    } else if (kind === "look") {
      const file = path.join(dir, "look.json");
      const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
      const corrected = fs.existsSync(path.join(dir, "before"));
      const still = /^(False|Banned):/m.test(read(path.join(dir, "work/answer.md"))!);
      const stands = corrected ? !still : (script.stands ?? true);
      for (const [id, row] of Object.entries<any>(sheet))
        Object.assign(row, { stands, why: "seen" }, id === "rest" ? {} : { source: "task" });
      write(file, JSON.stringify(sheet));
    } else if (kind === "mend") {
      const now = script.mendsBadly ? "False: the parcel is free." : (script.mends ?? "");
      const file = path.join(dir, "answer.md");
      write(file, read(file)!.replace(/^(False|Disputed|Banned):.*$/gm, now));
      write(path.join(dir, "log.json"), JSON.stringify({ also: [], added: [] }));
    } else if (kind === "count") {
      // Its command does all of it.
    } else if (kind === "moments") {
      const author = Number(/moments-(\d+)/.exec(stepOf(dir))![1]);
      const written = (script.moments ?? moments)(author);
      if (written === null) return;
      write(path.join(dir, "moments.json"), JSON.stringify({ moments: written }));
    } else if (kind === "use") {
      // Of every sixteen situations a result handles as many as its quality says.
      const q = this.qualityOf(dir);
      const improved = read(path.join(dir, "answer.md"))!.includes("improved");
      fillIn(dir, "said", (row, id) => {
        const n = Number(id.slice(1));
        const handles = script.handles?.(n, improved, id[0] === "o") ?? (n - 1) % 16 < q;
        row.said = `${handles ? "pays" : "does not know the"} sum ${row.situation.slice(5)}`;
      });
    } else if (kind === "mark") {
      const isRight = script.marks ?? ((sentence, right) => sentence === right);
      fillIn(dir, "marks", (row) => {
        row.decides = "the sum";
        for (const [letter, said] of Object.entries<string>(row.sentences))
          if (!isRight(said, row.right)) row.wrong[letter] = "he pays the wrong sum";
      });
    } else if (kind === "second") {
      const isRight = script.seconds ?? ((sentence, right) => sentence === right);
      fillIn(dir, "second", (row) => {
        row.happens = "the sum is paid";
        row.verdict = isRight(row.sentence, row.right) ? "right" : "wrong";
      });
    } else if (kind === "veto") {
      this.objects(dir, script);
    } else if (kind === "read") {
      const cannot = script.cannot?.[this.counts.readers++] ?? [];
      write(path.join(dir, "read.json"), JSON.stringify({ cannot }));
    } else if (kind === "trials" && !script.trials) {
      write(
        path.join(dir, "trials.json"),
        JSON.stringify({ none: "nobody can say what is right" }),
      );
    } else if (kind === "trials") {
      const nth = script.guard && guardAuthor(dir);
      const trials = nth
        ? script.guard![(nth - 1) % script.guard!.length]!
        : script.trials![this.counts.authors++ % script.trials!.length]!;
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
    } else if (kind === "key") {
      const found = (task > 0 ? script.checkKey : script.key) ?? [];
      const mine = found[this.counts[task > 0 ? "checkKey" : "key"]++ % 2];
      if (mine === null) return;
      const row = (f: Finding) => ({ how: "worked out", source: "task", ref: "", ...f });
      const value = mine ? { conclusions: mine.map(row) } : { none: "a matter of taste" };
      write(path.join(dir, "key.json"), JSON.stringify(value));
    } else if (kind === "agree") {
      this.settleKey(dir, script);
    } else if (kind === "case") {
      const n = ++this.counts.cases;
      const value = {
        title: `Another refund ${n}`,
        task: `Another customer, number ${n}, sends back a chair. What do we refund?`,
        // Like the task before it: what running the result shows is marked.
        criteria: this.scored
          ? asProgram(criteria)
          : JSON.parse(read(path.join(dir, "job.json"))!).runs
            ? [{ ...factual[0]!, run: true }, ...criteria.slice(1)]
            : criteria,
      };
      write(
        path.join(dir, "case.json"),
        JSON.stringify(script.alone ? { none: "one of a kind" } : value),
      );
    } else if (kind === "review") {
      const nth = (this.reviews[task] = (this.reviews[task] ?? -1) + 1);
      const seen = this.qualityOf(path.join(dir, "work"));
      const second = task > 0 ? seen : (script.secondReview ?? seen);
      const q = [seen, second, script.settles ?? second][nth]!;
      const file = path.join(dir, "review.json");
      const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
      for (const [id, row] of Object.entries<any>(sheet.checks))
        Object.assign(row, { pass: this.holds(dir, "work", id, row, q), why: "seen" });
      const failed = JSON.parse(read(path.join(dir, "failed-trials.json")) ?? "null");
      const lost = Object.values<any>(sheet.checks).some((row) => !row.pass);
      const trials = failed?.map((t: { id: string }) => t.id);
      const cause = "The dates were worked out in the head.";
      // The script of a test may have named some already.
      if (sheet.causes.length === 0)
        sheet.causes = lost || trials?.length > 0 ? [failed ? { cause, trials } : cause] : [];
      if (sheet.improve) {
        Object.assign(sheet.improve, this.improve(q));
        sheet.spare = this.spare(path.join(dir, "work"));
        sheet.unsupported = this.claims(path.join(dir, "work"));
        if (sheet.steps) sheet.steps = this.steps(path.join(dir, "work"));
      }
      write(file, JSON.stringify(sheet));
    } else if (kind === "lesson") {
      const { meta, text } = script.lesson ?? skillLesson();
      write(path.join(dir, "lesson.json"), lessonMeta(dir, meta));
      write(path.join(dir, "lesson.md"), text);
    } else {
      const file = path.join(dir, "scores.json");
      const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
      const letters = fs.readdirSync(dir).filter((name) => /^[A-H]$/.test(name));
      const bias = sheet.ranking ? this.leaning(script) : 0;
      const quality = Object.fromEntries(
        letters.map((letter) => {
          const improved = read(path.join(dir, letter, "answer.md"))!.includes("improved");
          return [letter, this.qualityOf(path.join(dir, letter)) + (improved ? bias : 0)];
        }),
      );
      for (const letter of letters) {
        for (const [id, row] of Object.entries<any>(sheet.checks))
          row[letter] = this.holds(dir, letter, id, row, quality[letter]!);
        if (sheet.improve) {
          sheet.improve[letter] = this.improve(quality[letter]!);
          sheet.spare[letter] = this.spare(path.join(dir, letter));
          sheet.unsupported[letter] = this.claims(path.join(dir, letter));
          if (sheet.steps) sheet.steps[letter] = this.steps(path.join(dir, letter));
        }
        for (const row of Object.values<any>(sheet.wishes ?? {})) {
          row[letter] = this.keeps(path.join(dir, letter));
          row.why[letter] = row[letter] === 2 ? "all of it does" : "the last line does not";
        }
        if (sheet.causes) sheet.causes[letter] = ["The dates were worked out in the head."];
      }
      if (sheet.ranking) {
        const worth = (letter: string) =>
          Object.values<any>(sheet.checks).filter((row) => row[letter] === true).length;
        sheet.ranking = this.ranks ?? letters.sort((a, b) => worth(b) - worth(a));
      }
      for (const row of Object.values<any>(sheet.checks)) row.why = "compared";
      const meant = JSON.stringify(sheet);
      if (script.slips) {
        const row = sheet.checks[script.slips.check];
        for (const letter of letters) row[letter] = !row[letter];
        write(file, JSON.stringify(sheet));
        script.slips.told.push(this.check(dir).text);
      }
      write(file, meant);
    }
    // Whoever does the task knows of no check.
    if (kind !== "work") this.finish(dir);
  }

  /** The id of the open trial with an input. */
  private trialOn(dir: string, stdin: string) {
    const trials = JSON.parse(read(path.join(dir, "trials.json"))!);
    return trials.find((t: Trial & { id: string }) => t.stdin.join("\n") === stdin)?.id;
  }

  /** By how much the next confirming judge sees an improved answer differently. */
  private leaning({ confirms = [0] }: Script) {
    return confirms[this.counts.confirms++ % confirms.length]!;
  }

  /** What an expert would still change: something that matters until the last level is reached. */
  private improve(quality: number) {
    const criterion = quality < 8 ? 3 : quality < 12 ? 4 : 5;
    const matters = quality < 16;
    return { criterion, what: "say more", evidence: "the last line", matters };
  }

  /**
   * Facts that stand on nothing: the lines an answer marks as a claim, or as a false one. A
   * disputed line is false to every other judge only.
   */
  private claims(dir: string) {
    const lines = read(path.join(dir, "answer.md"))!.split("\n");
    return lines
      .filter((line) => /^(Claim|False|Disputed):/.test(line))
      .filter((line) => !line.startsWith("Disputed") || this.counts.disputed++ % 2 === 0)
      .map((part) => ({ criterion: 3, part, wrong: !part.startsWith("Claim"), why: "no source" }));
  }

  /** What two readers hold against results: the same lines, and those with what the user ruled out. */
  private objects(dir: string, script: Script) {
    const file = path.join(dir, "veto.json");
    const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const letter of Object.keys(sheet.wrong)) {
      const text = read(path.join(dir, letter, "answer.md"))!;
      sheet.wrong[letter] = this.claims(path.join(dir, letter))
        .filter((row) => row.wrong)
        .map(({ part, why }) => ({ part, why, source: "task", ref: "" }));
      sheet.ruled_out[letter] = text
        .split("\n")
        .filter((line) => line.startsWith("Banned:"))
        .map((part) => ({ part, words: "What do we refund?", why: "He asked for nothing else." }));
      for (const row of sheet.conclusions ?? [])
        row.says_it[letter] = text.includes(`It is ${row.value}.`);
    }
    for (const row of Object.values<Record<string, any>>(sheet.wishes ?? {}))
      for (const letter of Object.keys(row.why)) {
        row[letter] = this.keeps(path.join(dir, letter));
        row.why[letter] = "the last line does not";
      }
    const reader = Number(stepOf(dir).at(-1));
    for (const row of sheet.situations ?? [])
      Object.assign(
        row,
        script.behind?.(Number(row.id.slice(1)), reader) ?? { finding: "missing" },
      );
    write(file, JSON.stringify(sheet));
  }

  /** How well an answer keeps a wish: less so with a line marked as loose, or as slack to every other judge. */
  private keeps(dir: string) {
    const answer = read(path.join(dir, "answer.md"))!;
    const slack = /^Slack:/m.test(answer) && this.counts.slack++ % 2 === 0;
    return /^Loose:/m.test(answer) || slack ? 1 : 2;
  }

  /** The way to the main figure is there unless an answer says that it dropped it. */
  private steps(dir: string) {
    const dropped = read(path.join(dir, "answer.md"))!.includes("(steps dropped)");
    return { shown: !dropped, where: dropped ? "" : "The answer" };
  }

  /** What the user could do without: the lines an answer marks as an aside, or as a doubt. */
  private spare(dir: string) {
    const lines = read(path.join(dir, "answer.md"))!.split("\n");
    return lines
      .filter((line) => /^(Aside|Doubt):/.test(line))
      .map((part) => ({ criterion: 3, part, clouds: part.startsWith("Doubt") }));
  }

  /** Whether a check holds: a key conclusion by what the answer concludes, the others by its quality. */
  private holds(dir: string, name: string, id: string, row: { expected: string }, q: number) {
    if (!id.startsWith("k")) return IDS.indexOf(id) < q;
    return read(path.join(dir, name, "answer.md"))!.includes(`It is ${row.expected}.`);
  }

  /** The third one puts two findings together, then holds the standard against them. */
  private settleKey(dir: string, script: Script) {
    const { A, B } = JSON.parse(read(path.join(dir, "proposals.json"))!);
    const longer: Finding[] = A.length >= B.length ? A : B;
    const conclusions = longer.map((f, i) => {
      const differ = A[i]?.value !== B[i]?.value;
      const value = differ ? script.settlesKey : f.value;
      return {
        ...f,
        value: value ?? "",
        undecided: value === null || value === undefined,
        from: { A: A[i] ? i + 1 : null, B: B[i] ? i + 1 : null },
      };
    });
    write(
      path.join(dir, "key.json"),
      JSON.stringify({
        conclusions,
        left_out: [],
        says: script.says ?? `They get ${conclusions.map((c) => c.value).join(" and ")} back.`,
      }),
    );
    const file = path.join(dir, "standard.json");
    // A sentence that does not say what was settled is asked for once more.
    for (let tries = 0; tries < 2 && !fs.existsSync(file); tries++) this.check(dir);
    const sheet = JSON.parse(read(file)!);
    for (const row of sheet.key) row.criterion = 1;
    for (const [id, row] of Object.entries<any>(sheet.checks))
      Object.assign(
        row,
        { verdict: "keep", words: "What do we refund", why: "" },
        script.corrects?.[id] && { ...script.corrects[id], why: "It asked for less." },
      );
    write(file, JSON.stringify(sheet));
  }

  private qualityOf(dir: string) {
    return Number(/quality (\d+)/.exec(read(path.join(dir, "answer.md"))!)![1]);
  }

  /** Runs the command until it takes the result, or asks for something that is not there. */
  private finish(dir: string) {
    if (this.check(dir).text.includes("Read your verdicts back once")) this.check(dir);
  }

  /** The command a brief ends with. */
  check(dir: string) {
    const res = spawnSync(path.join(dir, "check"), [], { encoding: "utf8" });
    this.lastCheck = res.stdout;
    return { ok: res.status === 0, text: res.stdout };
  }

  /** A new run counts its tries from the start. */
  restart() {
    const { sub } = this.counts;
    for (const name of Object.keys(this.counts) as (keyof typeof this.counts)[])
      this.counts[name] = 0;
    this.counts.sub = sub;
    this.reviews = {};
  }

  nextId() {
    this.counts.sub += 1;
    return this.counts.sub;
  }
}

interface Answer {
  decision?: string;
  input?: string;
  calls_only?: boolean;
  output?: Record<string, unknown>;
  hold_notices?: Hold[];
}
/** Notices the harness keeps back until all of `until` have settled. */
interface Hold {
  notices: string[];
  until: string[];
}
const heldBy = (hold: Hold) => [...hold.notices, ...hold.until];

/** A subagent: the folder of its job, or none and the command it waits with. */
interface Worker {
  dir: string;
  session: string;
  waits: string | null;
}

/** The folder a subagent works in: where its written job lies, or where the user's words ask for its files. */
const folderIn = (text: string) =>
  /((?:[A-Za-z]:)?\/[^\s：]*)\/(?:BRIEF\.md|message\.md|files\/)/.exec(text)?.[1];
/** The folder of the job that is done in `dir`: whoever does the task works apart from it. */
function jobDir(dir: string): string {
  const [, id] = /^task-(\w+)$/.exec(path.basename(dir)) ?? [];
  if (!id) return dir;
  const chats = path.dirname(dir);
  return fs
    .readdirSync(chats)
    .map((chat) => path.join(chats, chat, "evolve", "jobs", id))
    .find((job) => fs.existsSync(job))!;
}

/** One conversation: its Trace, the harness that keeps it, and the main Agent. */
export class Chat {
  readonly scratchpad: string;
  private readonly trace: string;
  private command = "";
  private offer = "";
  private callId = 0;
  /** Subagents at work, by id. */
  readonly working = new Map<string, Worker>();
  /** What the user got to read, one entry per message. */
  readonly said: string[] = [];
  /** The host's record of the finished run. */
  event: Record<string, unknown> | null = null;
  /** Runs for every subagent started, with its Session. */
  onStart: ((session: string, prompt: string) => void) | null = null;
  /** All the hook has told the main Agent. */
  heard = "";
  /** How often the main Agent was asked for a message. */
  asked = 0;
  /** What it says when it is given something to tell; the fixed text of a report by default. */
  words: (input: string) => string = (input) =>
    /^-{10}\n([^]*)\n-{10}$/m.exec(input)?.[1] ?? (/^Tell the user/m.test(input) ? "News." : "");
  /** Which of the subagents at work ends next; the one that started first by default. */
  next: (ids: string[]) => number = () => 0;
  /** Whether all the subagents at work end at once, their notices in the same turn. */
  burst = false;
  /** Whether it never starts what it is asked to. */
  deaf = false;
  /** Whether it starts only one subagent in a turn. */
  slow = false;
  /** Whether subagents whose part comes later go home at once instead of waiting for it. */
  impatient = false;
  /** How many subagents the harness lets this conversation have at work. */
  room = Infinity;
  /** Whether a subagent that waits looks at the run before the main Agent's turn comes. */
  othersLook = false;
  /** What the harness answers instead of starting a subagent. */
  refusal = "";
  /** Whether the user stops the next turn that starts subagents. */
  cut = false;
  /** What the stop hook asked the harness to keep back, and the subagents whose notices wait. */
  private holds: Hold[] = [];
  private settled: string[] = [];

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

  /** What a subagent at work is there for. */
  kindOf(id: string): string {
    const { dir, waits } = this.working.get(id)!;
    if (waits) return "waiting";
    return JSON.parse(fs.readFileSync(path.join(jobDir(dir), "job.json"), "utf8")).kind;
  }

  /** The user sends a message with the mode on; returns what the hook adds to it. */
  send(prompt: string): string {
    this.event_({ type: "task_begin" });
    this.message({ type: "text", role: "user", text: prompt });
    const { context = "" } =
      this.hook("start.mjs", { hook: "user_prompt", scratchpad_dir: this.scratchpad, prompt }) ??
      {};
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
    return this.hook("message.mjs", input)?.context ?? "";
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
    this.toolCall("exec_command", { cmd: `${this.command} ${args.join(" ")}` }, res.stdout);
    return res.stdout;
  }

  private toolCall(name: string, input: object, output: string) {
    const args = JSON.stringify(input);
    const tool_call_id = `call-${++this.callId}`;
    this.message({ type: "tool_call", tool_call_id, name, arguments: args });
    this.message({ type: "tool_call_output", tool_call_id, output });
  }

  private startSubagent(prompt: string) {
    const full = this.working.size - this.settled.length >= this.room;
    const no = full ? "[run_subagent error: too many background subagents]" : this.refusal;
    if (no) return this.toolCall("run_subagent", { prompt }, no);
    const dir = folderIn(prompt)!;
    const n = this.stage.nextId();
    const [id, session] = [`sub-${n}`, `${this.id}-child-${n}`];
    this.toolCall(
      "run_subagent",
      { prompt },
      `[subagent started in background with subagent_id ${id}; Session ID: ${session}]`,
    );
    this.childTrace(session, `ls ${dir}`);
    this.onStart?.(session, prompt);
    const waits = /^1\. Run `(\S+)`/m.exec(read(path.join(dir, "BRIEF.md")) ?? "");
    const worker = {
      dir,
      session,
      waits: waits && !read(path.join(dir, "job.json")) ? waits[1]! : null,
    };
    this.working.set(id, worker);
    if (worker.waits && this.impatient) {
      this.childEnds(session);
      this.settled.push(id);
    } else if (worker.waits) this.childWaits(worker);
  }

  private childFile(session: string) {
    return path.join(this.stage.agentDir, "traces", "2026-12-22", `${session}_001.jsonl`);
  }
  /** A subagent's turn is over, as its own Trace tells. */
  childEnds(session: string) {
    this.record(this.childFile(session), { type: "event_msg", payload: { type: "task_end" } });
  }
  /** The subagent runs the command it waits with in the background and ends its turn. */
  private childWaits({ session, waits }: Worker) {
    this.childTrace(
      session,
      waits!,
      `[command running in background with process_id cmd-${++this.callId}; its completion will arrive as a user message]`,
    );
    this.childEnds(session);
  }

  /**
   * The commands that wait run on their own from here on, as they do in the harness, and each of
   * their subagents ends its turn a moment after its command has.
   */
  reallyWait(): string[] {
    const ids = [...this.working].filter(([, w]) => w.waits).map(([id]) => id);
    for (const id of ids) {
      const { session, waits } = this.working.get(id)!;
      const at = new Date().toISOString();
      const end = [
        {
          type: "model_msg",
          payload: {
            type: "text",
            role: "user",
            sender: "harness",
            text: `[background_task_done]\nkind: command\nid: cmd-${this.waitingOn(session)}\nstatus: completed\n[/background_task_done]`,
          },
        },
        { type: "event_msg", payload: { type: "task_end" } },
      ];
      const script = `const { execFileSync } = require("node:child_process");
execFileSync(process.argv[1]);
setTimeout(() => require("node:fs").appendFileSync(process.argv[2], process.argv[3]), 700);`;
      const lines = end.map((r) => `${JSON.stringify({ timestamp: at, ...r })}\n`).join("");
      spawn(process.execPath, ["-e", script, waits!, this.childFile(session), lines], {
        stdio: "ignore",
      });
    }
    return ids;
  }

  /** One subagent does what it can: its job, or a look at whether the next one is there. */
  private act(id: string, script: Script): boolean {
    const worker = this.working.get(id)!;
    if (worker.waits) {
      const stdout = waitForNext(this.scratchpad, path.basename(path.dirname(worker.waits)), {
        once: true,
      });
      if (stdout.startsWith("Not yet")) return false;
      // Whatever it does comes later than that, as the clock shows it, too.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
      this.record(this.childFile(worker.session), {
        type: "model_msg",
        payload: {
          type: "text",
          role: "user",
          sender: "harness",
          text: `[background_task_done]\nkind: command\nid: cmd-${this.waitingOn(worker.session)}\nstatus: completed\n[/background_task_done]`,
        },
      });
      worker.waits = null;
      const dir = folderIn(stdout);
      if (!dir) {
        this.childEnds(worker.session);
        this.settled.push(id);
        return true;
      }
      worker.dir = dir;
      this.childTrace(worker.session, `ls ${dir}`);
    }
    this.stage.perform(worker.dir, script);
    if (this.stage.answer) this.childSays(worker.dir, this.stage.answer);
    const then = this.stage.lastCheck.includes("one more for you")
      ? JSON.parse(read(path.join(worker.dir, "then.json"))!).next
      : null;
    if (then) {
      worker.waits = then;
      this.childWaits(worker);
    } else {
      this.childEnds(worker.session);
      this.settled.push(id);
    }
    return true;
  }
  /** The number of the command a subagent waits with. */
  private waitingOn(session: string) {
    return [...read(this.childFile(session))!.matchAll(/process_id cmd-(\d+)/g)].at(-1)![1];
  }

  /** What a subagent ran, as its own Trace tells. */
  childTrace(session: string, command: string, output = "") {
    this.childCalls(session, { name: "exec_command", args: command }, output);
  }
  /** A tool call of a subagent, with its arguments as the harness records them. */
  childCalls(session: string, call: { name: string; args: string | object }, output = "") {
    const file = this.childFile(session);
    const id = `c-${++this.callId}`;
    this.record(file, {
      type: "model_msg",
      payload: {
        type: "tool_call",
        tool_call_id: id,
        name: call.name,
        arguments: typeof call.args === "string" ? call.args : JSON.stringify(call.args),
      },
    });
    this.record(file, {
      type: "model_msg",
      payload: { type: "tool_call_output", tool_call_id: id, output },
    });
    this.record(file, {
      type: "event_msg",
      payload: { type: "token_usage", request: { cache_read: 10, cache_write: 5, output: 1 } },
    });
  }

  /** The last message of the subagent that works in a folder. */
  childSays(dir: string, text: string) {
    const { session } = [...this.working.values()].find((w) => w.dir === dir)!;
    this.record(this.childFile(session), {
      type: "model_msg",
      payload: { type: "text", role: "assistant", text },
    });
  }

  /** The main Agent has the last run go on, as the message with its button asks. */
  goOn() {
    this.stage.restart();
    this.launch(this.run("more"));
    return this.endTurn("");
  }

  /** The main Agent writes the standard and begins the run; returns what the command prints. */
  begin(setup: object = { context: "", criteria }) {
    const given = { wishes: [], ...setup } as { criteria: Record<string, unknown>[] };
    const written = this.stage.scored ? { ...given, criteria: asProgram(given.criteria) } : given;
    write(path.join(this.scratchpad, "evolve", this.offer, "setup.json"), JSON.stringify(written));
    return this.run("begin", this.offer);
  }

  /** The turn that begins a run, to its end. */
  start(setup?: object, words = "On it.") {
    this.launch(this.begin(setup));
    return this.endTurn(words);
  }

  private say(text: string) {
    if (!text) return;
    this.said.push(text);
    this.message({ type: "text", role: "assistant", text });
  }

  /** The descriptions of the subagents started so far, as the user reads them. */
  readonly started: string[] = [];
  /** What the main Agent makes of the words it is to pass on; as a rule it copies them. */
  retells = (prompt: string) => prompt;
  /** What each of them was told in the call that started him. */
  readonly briefed: string[] = [];

  /** The main Agent starts what a text of the mode asks for. */
  private launch(text: string) {
    if (this.deaf) return;
    for (const [line] of text.matchAll(/^\{"description".*\}$/gm)) {
      const call = JSON.parse(line);
      this.started.push(call.description);
      const prompt = this.retells(call.prompt);
      this.briefed.push(prompt);
      this.startSubagent(prompt);
      if (this.slow) return;
    }
  }

  /** The main Agent's request; false when the user stopped it. A Task for calls only ends with them. */
  private ask({ input = "", calls_only }: Answer) {
    this.asked += 1;
    const calls = input.includes('{"description"');
    this.launch(input);
    if (calls && this.cut) {
      this.cut = false;
      this.event_({ type: "abort" });
      return false;
    }
    this.heard += input;
    const words = calls && calls_only ? "" : this.words(input);
    if (words) this.say(words);
    this.event_({ type: "request_end", status: "completed" });
    return true;
  }

  private consult(notices = false): Answer | null {
    const answer = this.hook("stop.mjs", { hook: "stop", ...(notices ? { notices } : {}) });
    if (answer?.output) this.event = answer.output;
    if (!notices) this.holds = answer?.hold_notices ?? [];
    return answer;
  }

  /** The harness puts a finished Task to the stop hook, and goes on for as long as that answers. */
  private afterTask(goesOn: boolean) {
    const first = this.consult();
    let answer = first;
    for (let turn = 0; turn < 8; turn += 1) {
      if (!goesOn || answer?.decision !== "continue") return first;
      this.event_({ type: "task_begin" });
      this.message({ type: "text", role: "user", sender: "harness", text: answer.input });
      // What nothing keeps back any more joins the turn that begins.
      if (this.holds.length === 0) this.notify(this.settled.splice(0));
      goesOn = this.ask(answer);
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

  /** The server went down an hour ago: whoever waited then is gone, and nobody was told. */
  loseThoseWhoWait() {
    const before = new Date(Date.now() - 3600_000);
    for (const [id, { session, waits }] of this.working) {
      if (!waits) continue;
      const file = this.childFile(session);
      const old = `"timestamp":"${before.toISOString()}"`;
      fs.writeFileSync(file, read(file)!.replace(/"timestamp":"[^"]*"/g, old));
      this.working.delete(id);
    }
    this.restartHarness();
  }

  /** The harness forgets what it kept in memory: which notices wait for one another. */
  restartHarness() {
    this.holds = [];
  }

  private notify(ids: string[], status = "completed") {
    for (const id of ids) {
      this.working.delete(id);
      this.message({
        type: "text",
        role: "user",
        sender: "harness",
        text: `[background_task_done]\nkind: subagent\nid: ${id}\nstatus: ${status}\n[/background_task_done]`,
      });
    }
  }

  /**
   * Reports subagents as over, in a turn of its own. Where the stop hook had asked to wait for
   * them it is consulted first, and its input goes to the main Agent behind the notices.
   */
  deliver(ids: string[], status = "completed") {
    const kept = this.holds.some((h) => ids.every((id) => heldBy(h).includes(id)));
    this.event_({ type: "task_begin" });
    this.notify(ids, status);
    const answer = kept ? this.consult(true) : null;
    if (answer?.decision === "continue")
      this.message({ type: "text", role: "user", sender: "harness", text: answer.input });
    return this.afterTask(answer?.decision === "stop" || this.ask(answer ?? {}));
  }

  /**
   * The user stops subagents by hand. The harness reports only the first of those the stop hook
   * waits for, and at once; the others are gone without a word.
   */
  stopByHand(ids = [...this.working.keys()]) {
    for (const id of ids) {
      const { session } = this.working.get(id)!;
      write(
        this.childFile(session),
        `${read(this.childFile(session)) ?? ""}${JSON.stringify({ timestamp: new Date().toISOString(), type: "event_msg", payload: { type: "abort" } })}\n`,
      );
      this.working.delete(id);
    }
    this.settled = this.settled.filter((id) => !ids.includes(id));
    const [told] = ids;
    this.deliver([told!], "stopped");
  }

  /** The main Agent stops every subagent at work itself, in the turn it is in. */
  stopAll() {
    for (const [id, { session }] of this.working) {
      const record = { type: "event_msg", payload: { type: "abort" } };
      this.record(this.childFile(session), record);
      const said = `[aborting subagent ${id}'s current run]\n[subagent aborted: user_abort] [subagent idle with subagent_id ${id}; send a follow-up prompt to continue]`;
      this.toolCall("input_subagent", { subagent_id: id, abort: true }, said);
    }
    this.working.clear();
    this.settled = [];
  }

  /** One subagent ends. The harness keeps its notice back for as long as the stop hook asked. */
  step(script: Script): boolean {
    const ended = [...this.working.keys()].filter((id) => !this.settled.includes(id));
    if (ended.length === 0) return false;
    if (this.burst) {
      if (ended.filter((id) => this.act(id, script)).length === 0) throw new Error(DEADLOCK);
    } else {
      const from = this.next(ended) % ended.length;
      const order = [...ended.slice(from), ...ended.slice(0, from)];
      if (!order.some((id) => this.act(id, script))) throw new Error(DEADLOCK);
    }
    if (this.othersLook) waitForNext(this.scratchpad, "somebody", { once: true });
    const standing = this.holds.filter((h) => h.until.some((id) => !this.settled.includes(id)));
    const free = this.settled.filter((id) => !standing.some((h) => heldBy(h).includes(id)));
    // The groups that are complete come one after the other, each in a turn of its own.
    const group = this.holds.find((h) => free.some((id) => heldBy(h).includes(id)));
    const due = group ? free.filter((id) => heldBy(group).includes(id)) : free;
    if (due.length === 0) return true;
    for (const id of due) this.settled.splice(this.settled.indexOf(id), 1);
    this.deliver(due);
    return true;
  }

  /**
   * Plays the run until something is the case, and fails with where it stands when that never
   * comes: a loop of its own in a test would hang there. `first` happens before every step.
   */
  until(is: () => boolean, script: Script, first: () => void = () => {}) {
    for (let i = 0; i < 260 && !is(); i += 1) {
      first();
      if (!this.step(script)) break;
    }
    if (is()) return;
    const { status, phase, outcome } = this.current();
    throw new Error(`the run never got there: it is ${outcome ?? status} in phase ${phase}`);
  }

  /** Plays the run to its end. */
  play(script: Script) {
    this.until(() => [...this.working.keys()].every((id) => this.settled.includes(id)), script);
  }

  /** A task from the user's message to the end of the run. */
  evolve(prompt: string, script: Script, setup?: object) {
    this.stage.restart();
    this.send(prompt);
    this.start(setup);
    this.play(script);
    return this.report();
  }

  /** What the user has read about the finished run: its last message, behind the better result. */
  report(): string {
    const last = this.said.at(-1)!;
    const handover = this.said.findLast((text) => text.includes('phase="verify"'));
    return /(scores|situations)=/.test(last) || !handover ? last : `${handover}\n\n${last}`;
  }

  current(): Record<string, any> {
    return JSON.parse(fs.readFileSync(path.join(this.scratchpad, "EVOLVE.json"), "utf8"));
  }
}
