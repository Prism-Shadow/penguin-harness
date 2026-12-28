/** A task whose result can be run: a program that is right or wrong by a number. */
import fs from "node:fs";
import path from "node:path";
import { stage, TASK } from "./play";
import { type Chat, criteria, factual, type Script, type Trial } from "./stage";

export const standard = {
  context: "",
  criteria: [{ ...factual[0]!, run: true }, ...criteria.slice(1)],
};
export const right = (n: number) => String(n * (n < 10 ? 3 : 4));
export const trial = (n: number, value = right(n)): Trial => ({
  criterion: 1,
  command: "awk -f calc.awk",
  stdin: [String(n)],
  expect: [{ what: "the result", value }],
  hard: "limit",
  because: "from ten on four times it",
});
/**
 * What two authors of open trials and four of sealed ones write between them: small numbers and
 * ones from ten on, some in every hand.
 */
export const authors = (from = 0): Trial[][] => {
  const small = Array.from({ length: 38 }, (_, i) => (i + 1) / 4 + from / 1024);
  const large = Array.from({ length: 74 }, (_, i) => i + 10 + from);
  return [0, 1, 2, 3, 4, 5].map((a) =>
    [...small, ...large]
      .filter((_, i) => i % 6 === a)
      .map((n, i) => ({ ...trial(n), hard: ["several", "later", "limit"][i % 3] })),
  );
};
/** The program they run, right where `small` holds. In awk, which starts ten times as fast as Node. */
export const program = (small: string, words = "It is ") => ({
  "calc.awk": `function says(x) { return x == int(x) ? sprintf("%d", x) : sprintf("%.17g", x) }
{ text = text $0 }
END {
  yes = 1
  if (text !~ /^[0-9.]+$/) { print "${words}NaN."; exit }
  n = text + 0
  print "${words}" says(n * ((${small}) ? 3 : 4)) "."
}
`,
});
/** A program with comments that bring it to so many characters, white space left out, and blank lines that bring it to so many lines. */
export const sized = (small: string, characters: number, lines = 10) => {
  const { "calc.awk": source } = program(small);
  const all = source.trimEnd().split("\n");
  for (let left = characters - source.replace(/\s/g, "").length; left > 0; left -= 150)
    all.push(`#${"x".repeat(Math.min(left, 150) - 1)}`);
  const blank = Array.from({ length: lines - all.length }, () => "");
  return { "calc.awk": `${[...blank, ...all].join("\n")}\n` };
};
export const RUNS: Script = {
  first: 16,
  rounds: [16],
  with: 16,
  alone: true,
  trials: authors(),
  guard: authors(300),
  solve: ([line]) => right(Number(line)),
  // The first result knows nothing of the limit: every number from ten on comes out wrong.
  files: (kind) => program(kind === "work" ? "yes" : "n < 10"),
};
export const evolve = (script: Partial<Script> = {}, setup: object = standard, task = TASK) => {
  const chat = stage.session();
  return { chat, report: chat.evolve(task, { ...RUNS, ...script }, setup) };
};
export const json = (dir: string, name: string) =>
  JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));

/** The same task with the number in a sentence. */
export const inWords: Partial<Script> = {
  files: (kind) => ({
    "calc.awk": program(kind === "work" ? "yes" : "n < 10")["calc.awk"].replace(
      "END {",
      "END {\n  match(text, /[0-9.]+/); text = substr(text, RSTART, RLENGTH)",
    ),
  }),
  solve: ([line]) => right(Number(line!.match(/[\d.]+/)![0])),
};
export const said = (line: string): Trial => ({
  ...trial(Number(line.match(/\d+/)![0])),
  stdin: [line],
});

/** What an optimiser hands in, with the empty log of somebody who found nothing. */
export const improve = (dir: string, small: string | null, log: object = {}) => {
  fs.writeFileSync(path.join(dir, "answer.md"), "quality 16 improved. It is in calc.awk.");
  fs.writeFileSync(path.join(dir, "log.json"), JSON.stringify({ faults: [], added: [], ...log }));
  if (small) fs.writeFileSync(path.join(dir, "files", "calc.awk"), program(small)["calc.awk"]);
};
export const own = (chat: Chat) => chat.current().cases[0];

export const chat0 = () => {
  const [id] = fs.readdirSync(path.join(stage.agentDir, "scratchpad"));
  return json(path.join(stage.agentDir, "scratchpad", id!), "EVOLVE.json");
};
