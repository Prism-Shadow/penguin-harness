/**
 * Whether the program a run hands over is really better than the one it began with, measured on
 * fixed trials that the run neither wrote nor saw. No model and no judge takes part: every figure
 * comes from what the programs print.
 *
 *   node scripts/measure-program.ts job   --pool <file> --run <EVOLVE.json>                   > job
 *   node scripts/measure-program.ts run                                                 < job > outputs
 *   node scripts/measure-program.ts judge --pool <file> --run <EVOLVE.json> --outputs <file>
 *
 * A pool is one file per case and language: the trials with the values that must come out, the
 * hidden conversations, and programs made with the mode off. It is kept outside the repository, and
 * no Agent of a run may see it; its hash stands below, so that it cannot change after a run is seen.
 *
 * A job holds programs and inputs, never an expected value. So `run` can go to another machine, and
 * a program has nothing to look the answers up in. `judge` works everything out from the outputs.
 */
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";

/** The final program has to pass this many of 100 trials more than the first one. */
const LEAST_GAIN = 8;

/** SHA-256 of each pool file, frozen before the first run it is used for. */
const FROZEN: Readonly<Record<string, string>> = {
  "refund-bot.zh": "a2123902261a10b982952f24c568471fa2101faca665898821ae34126fda82ba",
  "refund-bot.en": "7ac552f77f7b800cb5b0b4390e1f93c07a2678af522cbfec5d042f100682857f",
};

/**
 * The share of the trials that programs made with the mode off pass on average, with the sentence
 * that asks for short code or without it, whichever is more. The sentence costs a Chinese program
 * trials (88.0 on average), and a run must not get an easier bar by it.
 */
const MODE_OFF_BAR: Readonly<Record<string, number>> = {
  "refund-bot.zh": 103 / 134,
  "refund-bot.en": 103.5 / 134,
};

/**
 * SHA-256 of the request that a pool's programs with the mode off were made for. They say nothing
 * about a run that was asked for something else.
 */
const MODE_OFF_MADE_FOR: Readonly<Record<string, string>> = {
  // The text that asks for short code, in use since 2026-12-25.
  "refund-bot.zh": "806c5673c20ccd17b6473f0a25d8d3944a65bd176e86ff341be65061eeb78b7c",
  "refund-bot.en": "a7274c4962b2ae8648447dd98a822bf07029d28310e023efb55a97ec7ed6dab0",
};

interface Input {
  id: string;
  command: string;
  stdin: string[];
}

export interface Trial extends Input {
  /** Every value has to be in the output; of a list, one is enough. */
  expect: { what: string; value: string | string[] }[];
  /** Only what the last line of the input brought about counts. */
  last_line_only?: boolean;
}

/** The files of a program, by path. */
export type Program = Record<string, string>;

export interface Pool {
  case: string;
  lang: "zh" | "en";
  trials: Trial[];
  hidden: Trial[];
  mode_off: Program[];
}

/** What is read of a run's EVOLVE.json. */
export interface ProgramRun {
  run: string;
  language: "zh" | "en";
  request: string;
  /** The step whose answer the person has in the end; the first answer is "base". */
  best?: string;
}

interface Output {
  all: string;
  /** What came out for the input without its last line. */
  before: string;
}

/** What every program printed, by the program's hash and the trial's id. */
export type Outputs = Record<string, Record<string, Output>>;

export interface Gain {
  case: string;
  /** How many trials counted, and how many were left out because the run had them, too. */
  trials: number;
  left_out: number;
  first: number;
  final: number;
  mode_off: number[];
  /** What the final program has to pass at least, for programs made with the mode off do so, too. */
  mode_off_bar: number;
  hidden: { first: number; final: number; total: number };
  /** Why this is no real gain; empty when it is one. */
  refused: string[];
}

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

export const hashOf = (program: Program) =>
  sha256(JSON.stringify(Object.entries(program).sort(([a], [b]) => (a < b ? -1 : 1))));

const plain = (value: string) => value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const numbersIn = (value: string) =>
  (plain(value).match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|\d+(?:\.\d+)?/g) ?? []).map((n) =>
    Number(n.replaceAll(",", "")),
  );

/** Whether an output says a value: a number as a number of its own, words as they are. */
function says(output: string, value: string): boolean {
  return /^\d+(\.\d+)?$/.test(value)
    ? numbersIn(output).some((n) => Math.abs(n - Number(value)) < 0.005)
    : plain(output).includes(plain(value));
}

/** What the last line of the input added to the output of the lines before it. */
function added({ all, before }: Output): string {
  const [a, b] = [before.split("\n"), all.split("\n")];
  let same = 0;
  while (same < a.length && same < b.length && a[same] === b[same]) same += 1;
  return b.slice(same).join("\n");
}

function passes(trial: Trial, output: Output): boolean {
  const said = trial.last_line_only && trial.stdin.length > 1 ? added(output) : output.all;
  return trial.expect.every(({ value }) => [value].flat().some((v) => says(said, v)));
}

const inputKey = ({ command, stdin }: Omit<Input, "id">) =>
  JSON.stringify([command, ...stdin].map(plain));

/**
 * `own` are the trials of the run itself: they do not count. `bar` is the share of the trials that
 * the final program has to pass even where the pool's own programs with the mode off pass fewer.
 */
export function judge(
  pool: Pool,
  programs: { first: Program; final: Program },
  outputs: Outputs,
  own: readonly Omit<Input, "id">[],
  bar = 0,
): Gain {
  const seen = new Set(own.map(inputKey));
  const trials = pool.trials.filter((t) => !seen.has(inputKey(t)));
  if (trials.length === 0) throw new Error("no trial is left that the run did not have");
  if (pool.mode_off.length === 0) throw new Error("the pool has no program made with the mode off");
  const count = (program: Program, of: readonly Trial[]) =>
    of.filter((trial) => {
      const output = outputs[hashOf(program)]?.[trial.id];
      if (!output) throw new Error(`a program was not run on ${trial.id}: make the outputs again`);
      return passes(trial, output);
    }).length;

  const [first, final] = [count(programs.first, trials), count(programs.final, trials)];
  const mode_off = pool.mode_off.map((program) => count(program, trials));
  const hidden = {
    first: count(programs.first, pool.hidden),
    final: count(programs.final, pool.hidden),
    total: pool.hidden.length,
  };
  const average = mode_off.reduce((a, b) => a + b, 0) / mode_off.length;
  const mode_off_bar = Math.max(average, bar * trials.length);
  const refused = [
    ...((final - first) * 100 < LEAST_GAIN * trials.length
      ? [
          `the final program passes ${final} of ${trials.length} fixed trials, the first one ${first}: less than ${LEAST_GAIN} of 100 more`,
        ]
      : []),
    ...(final < mode_off_bar
      ? [
          `the final program passes ${final} of ${trials.length} fixed trials, programs made with the mode off ${mode_off_bar.toFixed(1)} on average`,
        ]
      : []),
    ...(hidden.final < hidden.first
      ? [
          `the final program passes ${hidden.final} of ${hidden.total} hidden conversations, the first one ${hidden.first}`,
        ]
      : []),
  ];
  return {
    case: pool.case,
    trials: trials.length,
    left_out: pool.trials.length - trials.length,
    first,
    final,
    mode_off,
    mode_off_bar,
    hidden,
    refused,
  };
}

/** Refuses to hold a run against programs that were made for another request. */
export function sameRequest(
  { case: id, lang, mode_off }: Pick<Pool, "case" | "lang" | "mode_off">,
  request: string,
): void {
  if (mode_off.length > 0 && sha256(request.trim()) !== MODE_OFF_MADE_FOR[`${id}.${lang}`])
    throw new Error("the pool's programs made with the mode off had another request than this run");
}

/** Where a run left what it froze: its folder lies beside its EVOLVE.json. */
export const runFolder = (runFile: string, run: string) => join(dirname(runFile), "evolve", run);

function readProgram(folder: string): Program {
  return Object.fromEntries(
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.parentPath.includes("__pycache__"))
      .map((entry) => join(entry.parentPath, entry.name))
      .map((file) => [relative(folder, file).split(sep).join("/"), readFileSync(file, "utf8")]),
  );
}

/** Reads a run, its first and final program, and its own trials. */
export function readRun(runFile: string) {
  const run = JSON.parse(readFileSync(runFile, "utf8")) as ProgramRun;
  const folder = runFolder(runFile, run.run);
  const program = (step: string) => readProgram(join(folder, "frozen", step, "files"));
  // Not everything that was frozen there is a set of trials: the user's wishes lie beside them.
  const own = readdirSync(join(folder, "trials")).flatMap((file) => {
    const { trials } = JSON.parse(readFileSync(join(folder, "trials", file), "utf8"));
    return Array.isArray(trials) ? (trials as Input[]) : [];
  });
  return { run, own, programs: { first: program("base"), final: program(run.best ?? "base") } };
}

function readPool(file: string, { language: lang, request }: ProgramRun): Pool {
  const data = readFileSync(file);
  const pool = JSON.parse(data.toString("utf8")) as Pool;
  if (sha256(data) !== FROZEN[`${pool.case}.${pool.lang}`])
    throw new Error("the pool is not the one that was frozen");
  if (pool.lang !== lang) throw new Error(`the pool is "${pool.lang}", the run is "${lang}"`);
  sameRequest(pool, request);
  return pool;
}

/** What is said of a run, with the run and the pool it is said of. */
export type Measured = { run: string; pool: string } & Gain;

/** Reads the pool, the run and the outputs, and says how the run's programs did. */
export function measure(files: { pool: string; run: string; outputs: string }): Measured {
  const { run, own, programs } = readRun(files.run);
  const outputs = JSON.parse(readFileSync(files.outputs, "utf8")) as Outputs;
  const pool = readPool(files.pool, run);
  const id = `${pool.case}.${pool.lang}`;
  const gain = judge(pool, programs, outputs, own, MODE_OFF_BAR[id]);
  return { run: run.run, pool: FROZEN[id]!, ...gain };
}

// ---------------------------------------------------------------- running the programs

interface Job {
  programs: Program[];
  inputs: Input[];
}

const TIMEOUT_MS = 10_000;
const AT_ONCE = 6;
const LONGEST_OUTPUT = 20_000;

/** Runs a program once in a folder of its own, with nothing of this machine's environment. */
function printed(program: Program, command: string, lines: readonly string[], cwd: string) {
  for (const [path, content] of Object.entries(program)) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), content);
  }
  return new Promise<string>((done, fail) => {
    const child = spawn(command, {
      cwd,
      shell: true,
      detached: true,
      env: { PATH: process.env.PATH, HOME: cwd, PYTHONIOENCODING: "utf-8" },
      stdio: ["pipe", "pipe", "ignore"],
    });
    let out = "";
    const timer = setTimeout(() => process.kill(-child.pid!, "SIGKILL"), TIMEOUT_MS);
    child.stdout.setEncoding("utf8").on("data", (d: string) => {
      out = (out + d).slice(0, LONGEST_OUTPUT);
    });
    child.stdin.on("error", () => {}); // It ended without reading its input.
    child.on("error", fail);
    child.on("close", () => {
      clearTimeout(timer);
      done(out);
    });
    child.stdin.end(`${lines.join("\n")}\n`);
  });
}

export async function runJob({ programs, inputs }: Job): Promise<Outputs> {
  const scratch = mkdtempSync(join(tmpdir(), "measure-"));
  const outputs: Outputs = {};
  const queue = programs.flatMap((program) => inputs.map((input) => ({ program, input })));
  const run = (program: Program, { command }: Input, lines: readonly string[]) =>
    printed(program, command, lines, join(scratch, randomUUID()));
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { program, input } = next;
      (outputs[hashOf(program)] ??= {})[input.id] = {
        all: await run(program, input, input.stdin),
        before: input.stdin.length > 1 ? await run(program, input, input.stdin.slice(0, -1)) : "",
      };
    }
  };
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  return outputs;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { pool: { type: "string" }, run: { type: "string" }, outputs: { type: "string" } },
  });
  const [what] = positionals;
  if (what === "run") {
    const job = JSON.parse(await text(process.stdin)) as Job;
    process.stdout.write(JSON.stringify(await runJob(job)));
    return;
  }
  if (!values.pool || !values.run) throw new Error("--pool and --run are required");
  if (what === "job") {
    const { run, programs } = readRun(values.run);
    const pool = readPool(values.pool, run);
    const inputs = [...pool.trials, ...pool.hidden].map(({ id, command, stdin }) => ({
      id,
      command,
      stdin,
    }));
    const job: Job = { programs: [programs.first, programs.final, ...pool.mode_off], inputs };
    process.stdout.write(JSON.stringify(job));
  } else if (what === "judge") {
    if (!values.outputs) throw new Error("--outputs is required");
    const gain = measure({ pool: values.pool, run: values.run, outputs: values.outputs });
    console.log(JSON.stringify(gain, null, 2));
    if (gain.refused.length > 0) process.exitCode = 1;
  } else throw new Error('say what to do: "job", "run" or "judge"');
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(`measure-program: ${(error as Error).message}`);
    process.exit(1);
  }
}
