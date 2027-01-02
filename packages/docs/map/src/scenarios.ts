/** Checks the ways through the product, and gives each the numbers that were measured. */
import fs from "node:fs";
import path from "node:path";
import type { MapNode, Measure, ScenarioResults, Text, WalkRun } from "./types";

/** In characters: a step is read while the hand is on the mouse. */
const DO_LIMIT = { zh: 100, en: 240 } as const;
const SEE_LIMIT = { zh: 60, en: 140 } as const;
const FEWEST_STEPS = 3;
const MOST_STEPS = 10;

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
    const { route, steps, cleanUp, needs, test } = walk;
    if (route.length === 0) errors.push(`${id}: its \`route\` passes no component`);
    for (const stop of route)
      if (kinds.get(stop) !== "capability")
        errors.push(`${id}: its \`route\` passes ${stop}, which is no component on the map`);
    if (steps.length < FEWEST_STEPS || steps.length > MOST_STEPS)
      errors.push(`${id}: it has ${steps.length} steps, not ${FEWEST_STEPS} to ${MOST_STEPS}`);
    const texts: [what: string, text: Text, limit: Record<keyof Text, number>][] = [
      ...steps.flatMap((step, at): typeof texts => [
        [`step ${at + 1}, \`do\``, step.do, DO_LIMIT],
        [`step ${at + 1}, \`see\``, step.see, SEE_LIMIT],
      ]),
      ["`cleanUp`", cleanUp, DO_LIMIT],
      ...(needs ? [["`needs`", needs, DO_LIMIT] as (typeof texts)[number]] : []),
    ];
    for (const [what, text, limit] of texts)
      for (const language of ["zh", "en"] as const) {
        const { length } = [...text[language].trim()];
        if (length === 0 || length > limit[language])
          errors.push(
            `${id}: ${what} has ${length} characters in ${language}, not 1 to ${limit[language]}`,
          );
      }
    if (!fs.existsSync(path.join(repo, test))) errors.push(`${id}: there is no test ${test}`);
  }
}

/** The middle one; of an even number, the mean of the two in the middle. */
function middle(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length / 2;
  return (sorted[Math.ceil(half) - 1]! + sorted[Math.floor(half)]!) / 2;
}

const isRun = (run: WalkRun, of: number) =>
  Number.isInteger(run.steps) &&
  run.steps >= 0 &&
  run.steps <= of &&
  Number.isFinite(run.usd) &&
  run.usd >= 0 &&
  Number.isFinite(run.seconds) &&
  run.seconds > 0;

/** The nodes with their numbers. A scenario the file does not name was not measured. */
export function withResults(
  nodes: readonly MapNode[],
  results: ScenarioResults | undefined,
  errors: string[],
): MapNode[] {
  if (results === undefined) return [...nodes];
  const { model, versions, scenarios } = results;
  const wrong = (what: string) => errors.push(`${RESULTS_FILE}: ${what}`);
  if (!model) wrong("it does not name the model");
  for (const { name, commit, date } of versions) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) wrong(`${name}: ${date} is no day`);
    if (!/^[0-9a-f]{7,40}$/.test(commit)) wrong(`${name}: ${commit} is no commit`);
  }
  const measured = new Map<string, Measure[]>();
  for (const [name, byVersion] of Object.entries(scenarios)) {
    if (!nodes.some(({ id, walk }) => id === scenarioId(name) && walk))
      wrong(`${name} is no scenario on the map`);
    for (const version of Object.keys(byVersion))
      if (!versions.some((known) => known.name === version))
        wrong(`${name}: ${version} is not among the versions`);
    const points = versions.flatMap(({ name: version, date }): Measure[] => {
      const entry = byVersion[version];
      if (entry === undefined || "skipped" in entry) return [];
      const { of, runs } = entry;
      if (runs.length === 0 || !runs.every((run) => isRun(run, of))) {
        wrong(`the numbers of ${name} in ${version} are not those of any runs`);
        return [];
      }
      const worked = runs.reduce((sum, { steps }) => sum + steps, 0);
      return [
        {
          version,
          date,
          quality: worked / (of * runs.length),
          usd: middle(runs.map(({ usd }) => usd)),
          seconds: middle(runs.map(({ seconds }) => seconds)),
          of,
          runs,
        },
      ];
    });
    if (points.length > 0) measured.set(scenarioId(name), points);
  }
  return nodes.map((node) => {
    const points = measured.get(node.id);
    return node.walk && points ? { ...node, walk: { ...node.walk, measured: points } } : node;
  });
}
