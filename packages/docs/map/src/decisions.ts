/**
 * What the Skill `penguin-harness-dev` says an Agent decides by: the principles, the rule of each
 * component and the scenarios. The map tells people the same in their own words, so it has to have
 * exactly these.
 */
import fs from "node:fs";
import path from "node:path";
import { columns } from "./footprints";
import type { Footprint, MapNode } from "./types";

const REFERENCE = ".agents/skills/penguin-harness-dev/reference";
const PRINCIPLES = `${REFERENCE}/principles.md`;
const SCENARIOS = `${REFERENCE}/scenarios.md`;
/** The group that holds a place for each principle, titled as in the reference. */
export const PRINCIPLE_GROUP = "rules/principles";
/** In columns, a Chinese character taking two: the rule of a component is one line. */
const RULE_LIMIT = { zh: 40, en: 60 } as const;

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
/** The first cell of each row of a table, where it is an id. */
const idsIn = (lines: readonly string[]) =>
  lines.flatMap((line) => /^\| `([a-z0-9-]+)` \|/.exec(line)?.[1] ?? []);

export function checkDecisions(
  repo: string,
  nodes: readonly MapNode[],
  footprints: Readonly<Record<string, Pick<Footprint, "principle">>>,
  errors: string[],
): void {
  /** Reports what only one of the two has. */
  const compare = (file: string, what: string, there: string[], here: string[]) => {
    for (const name of there)
      if (!here.includes(name)) errors.push(`${file}: ${what} "${name}" is not on the map`);
    for (const name of here)
      if (!there.includes(name)) errors.push(`the map: ${what} "${name}" is not in ${file}`);
  };
  const titles = (wanted: (node: MapNode) => boolean) =>
    nodes.filter(wanted).map(({ title }) => title.en);
  const ruled = Object.entries(footprints).filter(([, { principle }]) => principle !== undefined);

  compare(
    PRINCIPLES,
    "the principle",
    titlesIn(sectionOf(repo, PRINCIPLES, "Principles")),
    titles(({ parent }) => parent === PRINCIPLE_GROUP),
  );
  compare(
    PRINCIPLES,
    "the principle of",
    idsIn(sectionOf(repo, PRINCIPLES, "Components")),
    ruled.map(([id]) => id.slice(id.lastIndexOf("/") + 1)),
  );
  compare(
    SCENARIOS,
    "the scenario",
    titlesIn(sectionOf(repo, SCENARIOS, "Scenarios")),
    titles(({ kind }) => kind === "scenario"),
  );
  for (const [id, { principle }] of ruled)
    for (const language of ["zh", "en"] as const) {
      const width = columns(principle![language]);
      if (width === 0 || width > RULE_LIMIT[language])
        errors.push(
          `${id}: its principle takes ${width} columns in ${language}, not 1 to ${RULE_LIMIT[language]}`,
        );
    }
}
