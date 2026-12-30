/** Checks the ways through the product, and gives each the numbers that were measured. */
import fs from "node:fs";
import path from "node:path";
import { columns } from "./footprints";
import type { MapNode, Measure, ScenarioResults } from "./types";

/** In characters: one sentence, a clause a step. */
const PATH_LIMIT = { zh: 110, en: 200 } as const;
/** In columns, a Chinese character taking two: what does not work yet. */
const MISSING_LIMIT = { zh: 40, en: 60 } as const;

export const RESULTS_FILE = "scenario-results.json";

const scenarioId = (name: string) => `scenarios/${name}`;

/** What is wrong with the scenarios as they are written. */
export function checkScenarios(repo: string, nodes: readonly MapNode[], errors: string[]): void {
  const kinds = new Map(nodes.map(({ id, kind }) => [id, kind]));
  for (const { id, kind, walk } of nodes) {
    if (kind !== "scenario") continue;
    if (walk === undefined) {
      errors.push(`${id}: \`walk\` is missing`);
      continue;
    }
    if (walk.route.length === 0) errors.push(`${id}: its \`route\` passes no component`);
    for (const stop of walk.route)
      if (kinds.get(stop) !== "capability")
        errors.push(`${id}: its \`route\` passes ${stop}, which is no component on the map`);
    for (const language of ["zh", "en"] as const) {
      const length = [...walk.path[language]].length;
      if (length === 0 || length > PATH_LIMIT[language])
        errors.push(
          `${id}: the ${language} path has ${length} characters, not 1 to ${PATH_LIMIT[language]}`,
        );
      if (walk.prompt[language].trim() === "")
        errors.push(`${id}: the ${language} prompt is empty`);
      const width = walk.missing && columns(walk.missing[language]);
      if (width !== undefined && (width === 0 || width > MISSING_LIMIT[language]))
        errors.push(
          `${id}: what is missing takes ${width} columns in ${language}, not 1 to ${MISSING_LIMIT[language]}`,
        );
    }
    if (walk.test !== undefined && !fs.existsSync(path.join(repo, walk.test)))
      errors.push(`${id}: there is no test ${walk.test}`);
    if (walk.test === undefined && walk.missing === undefined)
      errors.push(`${id}: it says that all of it works, and no test shows it`);
  }
}

const isMeasure = (value: Partial<Measure> | undefined): value is Measure =>
  value !== undefined &&
  Number.isInteger(value.runs) &&
  Number.isInteger(value.right) &&
  value.runs! > 0 &&
  value.right! >= 0 &&
  value.right! <= value.runs! &&
  Number.isFinite(value.usd) &&
  value.usd! >= 0 &&
  Number.isFinite(value.seconds) &&
  value.seconds! > 0;

/** The nodes with their numbers. A scenario the file does not name was not measured. */
export function withResults(
  nodes: readonly MapNode[],
  results: ScenarioResults | undefined,
  errors: string[],
): MapNode[] {
  if (results === undefined) return [...nodes];
  const { date, model, now, before, scenarios } = results;
  const wrong = (what: string) => errors.push(`${RESULTS_FILE}: ${what}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) wrong(`${date} is no day`);
  if (!model) wrong("it does not name the model");
  for (const commit of [now, before])
    if (!/^[0-9a-f]{7,40}$/.test(commit)) wrong(`${commit} is no commit`);
  for (const [name, measured] of Object.entries(scenarios)) {
    if (!nodes.some(({ id, walk }) => id === scenarioId(name) && walk))
      wrong(`${name} is no scenario on the map`);
    if (!isMeasure(measured.now) || (measured.before && !isMeasure(measured.before)))
      wrong(`the numbers of ${name} are not those of any runs`);
  }
  return nodes.map((node) => {
    const measured = Object.entries(scenarios).find(([name]) => scenarioId(name) === node.id)?.[1];
    return node.walk && measured ? { ...node, walk: { ...node.walk, measured } } : node;
  });
}
