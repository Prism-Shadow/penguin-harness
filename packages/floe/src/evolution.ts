/** The arithmetic of an `Evolution`, shared by the card, its table and the text fallback. */
import type { FloeEvolutionProps, FloeEvolutionView } from "./types.js";

function percent(value: number, max: number): number {
  return Math.min(100, Math.max(0, (value / max) * 100));
}

/** A difference without floating-point dust. */
function difference(from: number, to: number): number {
  return Number((to - from).toPrecision(12));
}

export function evolutionView(props: FloeEvolutionProps): FloeEvolutionView {
  const { versions, scores, phase, outcome } = props;
  const scored = scores.reduce((most, row) => Math.max(most, row.values.length), 0);
  const count = Math.max(versions.length, scored);
  const names = Array.from({ length: count }, (_, i) => versions[i] ?? `V${i + 1}`);
  const hasScore = (i: number) => scores.some((row) => typeof row.values[i] === "number");
  const role = (i: number): FloeEvolutionView["points"][number]["role"] => {
    if (i === 0) return "baseline";
    if (phase === "done" && outcome === "improved" && i === count - 1) return "adopted";
    // While a run goes on, the last version may still be accepted.
    return hasScore(i) && (phase === "done" || i < count - 1) ? "rejected" : "pending";
  };
  const rows = [...scores]
    .sort((a, b) => Number(b.total) - Number(a.total))
    .map((row) => {
      const values = names.map((_, i) => row.values[i] ?? null);
      const given = values.filter((value): value is number => value !== null);
      return {
        name: row.name,
        total: row.total,
        max: row.max,
        values,
        percents: values.map((value) => (value === null ? null : percent(value, row.max))),
        ...(given.length < 2 ? {} : { change: difference(given[0]!, given.at(-1)!) }),
      };
    });
  const { check } = props;
  return {
    points: names.map((name, i) => ({ name, role: role(i) })),
    rows,
    ...(check === undefined
      ? {}
      : {
          check: {
            ...check,
            percents: { from: percent(check.from, check.max), to: percent(check.to, check.max) },
            change: difference(check.from, check.to),
            held: check.to >= check.from,
          },
        }),
  };
}
