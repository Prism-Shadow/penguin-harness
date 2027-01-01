/** What is counted of a project. Nothing here is read from what an Agent has written down. */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { countTokens, ENCODING } from "../../../docs/map/src/tokens";
import { FOLDER, plain } from "./input";
import type { CliInput, MapInput } from "./input";
import { countLines, trackedFiles } from "./lines";

export const MEASUREMENTS = `${FOLDER}/measurements.json`;

/** A command that prints its help takes no longer. */
const PATIENCE_MS = 30_000;

export interface Measured {
  /** Of the commit the project is at; null before the first one. */
  commit: string | null;
  date: string;
  /** What git tracks. */
  files: string[];
  lines: Map<string, number>;
  leftOut: Map<string, string[]>;
  /** Bytes of each file in the data folder, a name that is an id written `<id>`. */
  data: { bytes: Map<string, number>; date: string } | null;
  /** A command with the name of its CLI -> tokens of what its help prints. */
  commands: Map<string, number>;
  /** Those that answer with the help of the command above them, and count 0. */
  withoutHelp: string[];
  /** Path -> tokens: of a Skill without its head, of any other file all of it. */
  texts: Map<string, number>;
  /** Tokens of the name and description of every Skill: read before one is chosen. */
  descriptions: number;
  problems: string[];
}

/** Deeper folders of the data folder are counted in the one above them. */
const DATA_DEPTH = 4;

/** A name that differs from one installation to the next. */
const ID =
  /^(?:[0-9a-f]{8}-[0-9a-f-]{27,}|[0-9a-f]{12,}|\d{4}[-_]?\d{2}[-_]?\d{2}.*|\d{6,}|[0-9A-Z]{20,})(?=\.[a-z]+$|$)/i;
const withoutIds = (file: string) =>
  file
    .split("/")
    .slice(0, DATA_DEPTH)
    .map((name) => name.replace(ID, "<id>"))
    .join("/");

export const homeDir = (folder: string, root: string) =>
  path.resolve(root, folder.replace(/^~(?=$|[/\\])/, os.homedir()));

function bytesIn(folder: string): Map<string, number> {
  const bytes = new Map<string, number>();
  const walk = (at: string, below: string) => {
    for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
      const [whole, name] = [path.join(at, entry.name), `${below}${entry.name}`];
      if (entry.isDirectory()) walk(whole, `${name}/`);
      else if (entry.isFile()) {
        const shown = withoutIds(name);
        bytes.set(shown, (bytes.get(shown) ?? 0) + fs.statSync(whole).size);
      }
    }
  };
  walk(folder, "");
  return bytes;
}

/** The head of a Skill and what follows it. */
export function skillParts(text: string): { name: string; description: string; body: string } {
  const head = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  const field = (name: string) => {
    const found = new RegExp(`^${name}:[ \\t]*(.*(?:\\r?\\n[ \\t]+.*)*)`, "m").exec(
      head?.[1] ?? "",
    );
    return (found?.[1] ?? "")
      .replace(/^[>|][+-]?/, "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^(["'])(.*)\1$/, "$2");
  };
  return {
    name: field("name"),
    description: field("description"),
    body: text.slice(head?.[0].length ?? 0),
  };
}

const isSkill = (file: string) => path.posix.basename(file) === "SKILL.md";

/** What the help of a command prints, without colours, or why there is none. */
function helpOf(root: string, { run, help = ["--help"] }: CliInput, words: string[]) {
  const [program, ...first] = run;
  const { status, error, stdout, stderr } = spawnSync(program!, [...first, ...words, ...help], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", COLUMNS: "100", PAGER: "cat" },
    maxBuffer: 16 * 1024 * 1024,
    shell: false,
    stdio: ["ignore", "pipe", "pipe"],
    timeout: PATIENCE_MS,
  });
  const { code } = (error ?? {}) as { code?: string };
  if (code === "ENOENT") return { why: "the program is not there" };
  if (code === "ETIMEDOUT") return { why: `it did not end within ${PATIENCE_MS / 1000} seconds` };
  if (status !== 0) {
    const lines = stderr.trim().split("\n");
    const said = lines.find((line) => /\berror\b/i.test(line)) ?? lines[0];
    return { why: `it ended with ${status ?? code}: ${said}` };
  }
  // Some programs print their help where others print errors.
  const text = (stdout.trim() || stderr.trim()).replace(/\u001b\[[0-9;]*m/g, "");
  return text === "" ? { why: "it prints nothing" } : { text };
}

/** The command as it is typed, its CLI's name first. */
export const typed = (name: string, command: string): string =>
  command === "" || command === name || command.startsWith(`${name} `)
    ? command || name
    : `${name} ${command}`;

function measureCommands(root: string, clis: readonly CliInput[], problems: string[]) {
  const commands = new Map<string, number>();
  const withoutHelp: string[] = [];
  for (const cli of clis) {
    const texts = new Map<string, string>();
    const all = new Set([cli.name, ...cli.commands.map((command) => typed(cli.name, command))]);
    for (const command of [...all].sort()) {
      const words = command.split(" ").slice(cli.name.split(" ").length);
      const line = [...cli.run, ...words, ...(cli.help ?? ["--help"])].join(" ");
      const { text, why } = helpOf(root, cli, words);
      if (text === undefined) {
        problems.push(
          `\`${line}\` does not work: ${why}. Correct \`run\`, \`help\` or the command.`,
        );
        continue;
      }
      // Many programs answer with the help of the command above: this one has none, or is none.
      const isOwn =
        words.length === 0 || text !== texts.get(command.slice(0, command.lastIndexOf(" ")));
      if (!isOwn) withoutHelp.push(command);
      texts.set(command, text);
      commands.set(command, isOwn ? countTokens(text) : 0);
    }
  }
  return { commands, withoutHelp };
}

function measureTexts(root: string, files: readonly string[], problems: string[]) {
  const texts = new Map<string, number>();
  const seen = new Map<string, string>();
  const heads: string[] = [];
  for (const file of files.map(plain)) {
    const whole = path.join(root, file);
    if (!fs.statSync(whole, { throwIfNoEntry: false })?.isFile()) {
      problems.push(`${file} does not exist. Correct the path in \`skills\` or \`always\`.`);
      continue;
    }
    // CLAUDE.md is often a link to AGENTS.md: an Agent reads one of them.
    const real = fs.realpathSync(whole);
    if (seen.has(real)) continue;
    seen.set(real, file);
    const text = fs.readFileSync(whole, "utf8");
    if (!isSkill(file)) {
      texts.set(file, countTokens(text));
      continue;
    }
    const { name, description, body } = skillParts(text);
    heads.push(`- ${name || path.posix.basename(path.posix.dirname(file))}: ${description}`);
    texts.set(file, countTokens(body));
  }
  return { texts, descriptions: heads.length > 0 ? countTokens(heads.join("\n")) : 0 };
}

const today = () => {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
};

function commitOf(root: string): string | null {
  try {
    return execFileSync("git", ["-C", root, "rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

/** The data folder of the last measurement, where this machine has none. */
function dataBefore(root: string): Measured["data"] {
  try {
    const { data } = JSON.parse(fs.readFileSync(path.join(root, MEASUREMENTS), "utf8"));
    return data && { bytes: new Map(Object.entries(data.bytes)), date: data.date };
  } catch {
    return null;
  }
}

export function measure(root: string, input: Partial<MapInput>): Measured {
  const problems: string[] = [];
  const files = trackedFiles(root);
  const { lines, leftOut } = countLines(root, files, input);
  let data: Measured["data"] = null;
  if (input.data?.folder) {
    const folder = homeDir(input.data.folder, root);
    if (fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory())
      data = { bytes: bytesIn(folder), date: today() };
    else data = dataBefore(root);
    if (data === null)
      problems.push(
        `The data folder ${input.data.folder} does not exist. Use the project once, or set \`data\` to null if it keeps none.`,
      );
  }
  return {
    commit: commitOf(root),
    date: today(),
    files,
    lines,
    leftOut,
    data,
    ...measureCommands(root, input.cli ?? [], problems),
    ...measureTexts(root, [...(input.always ?? []), ...(input.skills ?? [])], problems),
    problems,
  };
}

const sum = (sizes: Iterable<number>) => [...sizes].reduce((all, size) => all + size, 0);
const bySize = (sizes: ReadonlyMap<string, number>) =>
  Object.fromEntries([...sizes].sort((a, b) => b[1] - a[1]));

/** The folder a file is listed under: two levels deep. */
export function byFolder(lines: ReadonlyMap<string, number>): Map<string, number> {
  const folders = new Map<string, number>();
  for (const [file, size] of lines) {
    const parts = file.split("/").slice(0, -1);
    const folder = parts.length === 0 ? "./" : `${parts.slice(0, 2).join("/")}/`;
    folders.set(folder, (folders.get(folder) ?? 0) + size);
  }
  return new Map([...folders].sort((a, b) => b[1] - a[1]));
}

export function writeMeasurements(root: string, measured: Measured): void {
  const { commit, date, lines, leftOut, data, commands, texts, descriptions } = measured;
  const file = {
    about: "Written by map-kit.mjs. Do not edit: run `measure` again.",
    commit,
    date,
    tokens: ENCODING,
    lines: {
      total: sum(lines.values()),
      files: lines.size,
      folders: Object.fromEntries(byFolder(lines)),
      leftOut: Object.fromEntries([...leftOut].map(([why, files]) => [why, files.length])),
    },
    data: data && { date: data.date, total: sum(data.bytes.values()), bytes: bySize(data.bytes) },
    commands: { total: sum(commands.values()), help: bySize(commands) },
    texts: { total: sum(texts.values()) + descriptions, descriptions, files: bySize(texts) },
  };
  fs.writeFileSync(path.join(root, MEASUREMENTS), `${JSON.stringify(file, null, 2)}\n`);
}

/** What was measured, for the one who reads the terminal. */
export function reportOf({
  lines,
  leftOut,
  data,
  commands,
  texts,
  descriptions,
}: Measured): string {
  const n = (value: number) => value.toLocaleString("en-US");
  const list = (sizes: ReadonlyMap<string, number>, unit: string, most = 15) => {
    const all = [...sizes].sort((a, b) => b[1] - a[1]);
    return (
      [
        ...all.slice(0, most).map(([name, size]) => `  ${n(size).padStart(9)}  ${name}`),
        ...(all.length > most ? [`  and ${all.length - most} more`] : []),
      ].join("\n") + (all.length === 0 ? `  no ${unit}` : "")
    );
  };
  const files = [...leftOut.values()].reduce((all, { length }) => all + length, 0);
  return [
    `Lines of code: ${n(sum(lines.values()))} in ${n(lines.size)} files`,
    list(byFolder(lines), "code"),
    `Left out: ${n(files)} files`,
    ...[...leftOut].map(
      ([why, names]) => `  ${why}: ${n(names.length)}, such as ${names.slice(0, 3).join(", ")}`,
    ),
    ...(files > 0 ? ["  If code of the project itself is among them, name it in `count`."] : []),
    ...(data
      ? [`Data folder: ${n(sum(data.bytes.values()))} bytes, measured on ${data.date}`]
      : []),
    ...(commands.size > 0
      ? [`Tokens the CLI prints as help: ${n(sum(commands.values()))}`, list(commands, "commands")]
      : []),
    ...(texts.size > 0
      ? [
          `Tokens of Skills and of what is always read: ${n(sum(texts.values()) + descriptions)}`,
          list(
            new Map([...texts, ["(names and descriptions of the Skills)", descriptions]]),
            "texts",
          ),
        ]
      : []),
  ].join("\n");
}
