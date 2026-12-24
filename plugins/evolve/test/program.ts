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
  command: "node calc.mjs",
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
export const program = (small: string) => ({
  "calc.mjs": `import fs from "node:fs";
const n = Number(fs.readFileSync(0, "utf8"));
console.log("It is " + n * (${small} ? 3 : 4) + ".");
`,
});
export const RUNS: Script = {
  first: 16,
  rounds: [16],
  with: 16,
  alone: true,
  trials: authors(),
  guard: authors(300),
  solve: ([line]) => right(Number(line)),
  // The first result knows nothing of the limit: every number from ten on comes out wrong.
  files: (kind) => program(kind === "work" ? "true" : "n < 10"),
};
export const evolve = (script: Partial<Script> = {}) => {
  const chat = stage.session();
  return { chat, report: chat.evolve(TASK, { ...RUNS, ...script }, standard) };
};
export const json = (dir: string, name: string) =>
  JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));

/** The same task with the number in a sentence. */
export const inWords: Partial<Script> = {
  files: (kind) => ({
    "calc.mjs": program(kind === "work" ? "true" : "n < 10")["calc.mjs"].replace(
      'fs.readFileSync(0, "utf8")',
      'fs.readFileSync(0, "utf8").match(/[\\d.]+/)[0]',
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
  fs.writeFileSync(path.join(dir, "answer.md"), "quality 16 improved. It is in calc.mjs.");
  fs.writeFileSync(path.join(dir, "log.json"), JSON.stringify({ faults: [], added: [], ...log }));
  if (small) fs.writeFileSync(path.join(dir, "files", "calc.mjs"), program(small)["calc.mjs"]);
};
export const own = (chat: Chat) => chat.current().cases[0];

export const chat0 = () => {
  const [id] = fs.readdirSync(path.join(stage.agentDir, "scratchpad"));
  return json(path.join(stage.agentDir, "scratchpad", id!), "EVOLVE.json");
};
