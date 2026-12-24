/**
 * Rebuild the Router Lab post's test readout from the published first attempts.
 * node scripts/router-lab-replay.mjs /path/to/penguin-harness-llm-dev/router-lab
 * Source revision: router-lab-manual-v1.3.2. No model calls or threshold tuning.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { format } from "prettier";
import sweep from "../src/blog-widgets/router-lab-sweep.json" with { type: "json" };

const root = process.argv[2];
if (!root) throw new Error("Pass the path to router-lab/ in the experiment repository");
function rows(file) {
  return readFileSync(join(root, file), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}

const scores = new Map(
  rows("results/predictions/s-lora16/s-lora16.jsonl")
    .filter((row) => row.split === "test")
    .map(({ id, score }) => [id, score]),
);
const questions = rows("data/outcomes_test.jsonl");
if (
  scores.size !== 300 ||
  new Set(questions.map((row) => row.id)).size !== 300 ||
  questions.length !== 300
) {
  throw new Error("Expected the 300-question test split");
}
const results = sweep.map(({ threshold }) => {
  let hy4 = 0,
    correct = 0,
    cost = 0;
  for (const row of questions) {
    const score = scores.get(row.id);
    if (!Number.isFinite(score)) throw new Error(`Missing test score for ${row.id}`);
    const useHy4 = score > threshold;
    const outcome = useHy4 ? row.strong : row.cheap;
    hy4 += Number(useHy4);
    correct += Number(outcome.correct);
    cost += outcome.cost_cny;
  }
  return { threshold, hy4, correct, cost: Number(cost.toFixed(6)) };
});
const target = new URL("../src/blog-widgets/router-lab-test.json", import.meta.url);
writeFileSync(target, await format(JSON.stringify(results), { parser: "json", printWidth: 100 }));

// Figures 9 and 10 use known outcomes, independently of the trained router.
const sumCosts = (items, model) =>
  Number(items.reduce((sum, row) => sum + row[model].cost_cny, 0).toFixed(8));
const pairs = [true, false].flatMap((flash) =>
  [true, false].map((hy4) => {
    const group = questions.filter(
      (row) => row.cheap.correct === flash && row.strong.correct === hy4,
    );
    return {
      flash,
      hy4,
      count: group.length,
      flashCost: sumCosts(group, "cheap"),
      hy4Cost: sumCosts(group, "strong"),
    };
  }),
);

// Each switch in this list buys one more correct answer. Take the least
// expensive switches first to match hy4's score at the lowest total cost.
const extraCost = (row) => row.strong.cost_cny - row.cheap.cost_cny;
if (questions.some((row) => extraCost(row) < 0)) {
  throw new Error("Expected hy4-flash to be cheaper on every test question");
}
const gains = questions
  .filter((row) => row.strong.correct && !row.cheap.correct)
  .sort((a, b) => extraCost(a) - extraCost(b));
const flashCorrect = questions.filter((row) => row.cheap.correct).length;
const hy4Correct = questions.filter((row) => row.strong.correct).length;
const flashCost = sumCosts(questions, "cheap");
function allocate(hy4) {
  const extra = gains.slice(0, hy4).reduce((sum, row) => sum + extraCost(row), 0);
  return { hy4, correct: flashCorrect + hy4, cost: Number((flashCost + extra).toFixed(8)) };
}
const limits = {
  pairs,
  baseline: { hy4: questions.length, correct: hy4Correct, cost: sumCosts(questions, "strong") },
  highestPass: allocate(gains.length),
  lowestCost: allocate(0),
  samePass: allocate(hy4Correct - flashCorrect),
};
writeFileSync(
  new URL("../src/blog-widgets/router-lab-limits.json", import.meta.url),
  await format(JSON.stringify(limits), { parser: "json", printWidth: 100 }),
);
