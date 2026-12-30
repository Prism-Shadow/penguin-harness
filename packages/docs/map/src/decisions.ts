/**
 * What the Skills say an Agent decides by: the principles, and what success is for each scenario and
 * each component. The map tells people the same in their own words, so it has to have exactly these.
 */
import fs from "node:fs";
import path from "node:path";
import { columns } from "./footprints";
import type { FootprintSummary, MapNode } from "./types";

const PRINCIPLES = ".agents/skills/design-principles/SKILL.md";
const GOALS = ".agents/skills/project-goals/SKILL.md";
/** The group that holds a place for each principle, titled as in the Skill. */
export const PRINCIPLE_GROUP = "rules/principles";
/** A step of a scenario, in columns; a Chinese character takes two. */
const STEP_LIMIT = 24;

/** The lines below `## <heading>`, up to the next heading of that level. */
function sectionOf(repo: string, file: string, heading: string): string[] {
  const full = path.join(repo, file);
  const lines = fs.existsSync(full) ? fs.readFileSync(full, "utf8").split("\n") : [];
  const start = lines.indexOf(`## ${heading}`);
  if (start < 0) return [];
  const end = lines.findIndex((line, at) => at > start && line.startsWith("## "));
  return lines.slice(start + 1, end < 0 ? undefined : end);
}

const titlesIn = (lines: readonly string[]) =>
  lines.flatMap((line) => /^### (.+)$/.exec(line)?.[1] ?? []);

export const readPrinciples = (repo: string): string[] =>
  titlesIn(sectionOf(repo, PRINCIPLES, "Principles"));

/** The titles of the scenarios that are the product's long-term goals. */
export const readScenarios = (repo: string): string[] =>
  titlesIn(sectionOf(repo, GOALS, "Scenarios"));

/** The ids of the components that have a row in the table of goals. */
export const readGoals = (repo: string): string[] =>
  sectionOf(repo, GOALS, "Components").flatMap(
    (line) => /^\| `([a-z0-9-]+)` \|/.exec(line)?.[1] ?? [],
  );

/** Reports what only one of the two has. */
function compare(
  skill: string,
  what: string,
  there: readonly string[],
  here: readonly string[],
  errors: string[],
): void {
  for (const name of there)
    if (!here.includes(name)) errors.push(`${skill}: ${what} "${name}" is not on the map`);
  for (const name of here)
    if (!there.includes(name)) errors.push(`the map: ${what} "${name}" is not in ${skill}`);
}

export function checkDecisions(
  repo: string,
  nodes: readonly MapNode[],
  footprints: Readonly<Record<string, Pick<FootprintSummary, "goal">>>,
  errors: string[],
): void {
  for (const { id, kind, walk } of nodes) {
    if (kind !== "scenario") continue;
    if (walk === undefined) {
      errors.push(`${id}: \`walk\` is missing`);
      continue;
    }
    for (const { node, do: phrase } of walk.steps) {
      if (!nodes.some((place) => place.id === node))
        errors.push(`${id}: a step happens at ${node}, which is not on the map`);
      for (const language of ["zh", "en"] as const)
        if (columns(phrase[language]) > STEP_LIMIT)
          errors.push(
            `${id}: "${phrase[language]}" takes ${columns(phrase[language])} columns, not up to ${STEP_LIMIT}`,
          );
    }
    if (walk.test !== undefined && !fs.existsSync(path.join(repo, walk.test)))
      errors.push(`${id}: there is no test ${walk.test}`);
    if ((walk.test !== undefined) !== walk.steps.some(({ tested }) => tested))
      errors.push(`${id}: name the test and mark the steps it walks, or neither`);
    if (walk.steps.some(({ missing, tested }) => missing !== undefined && tested))
      errors.push(`${id}: a step cannot be missing and tested`);
    if (walk.steps.every(({ missing, tested }) => missing === undefined && !tested))
      errors.push(`${id}: every step works, and no test shows it`);
  }
  const placed = nodes.filter(({ parent }) => parent === PRINCIPLE_GROUP);
  compare(
    PRINCIPLES,
    "the principle",
    readPrinciples(repo),
    placed.map(({ title }) => title.en),
    errors,
  );
  compare(
    GOALS,
    "the scenario",
    readScenarios(repo),
    nodes.filter(({ kind }) => kind === "scenario").map(({ title }) => title.en),
    errors,
  );
  const aimed = Object.entries(footprints).filter(([, { goal }]) => goal !== undefined);
  compare(
    GOALS,
    "the goal of",
    readGoals(repo),
    aimed.map(([id]) => id.slice(id.lastIndexOf("/") + 1)),
    errors,
  );
}
