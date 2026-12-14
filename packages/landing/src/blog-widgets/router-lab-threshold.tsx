import { useState } from "react";
import { S, zh } from "../lib/strings";

// Five rows of the validation sweep from router-lab-manual-v1.3,
// router-lab/results/metrics/s-lora16.val.json. Costs are in CNY.
const validationSize = 200;
const target = 170;
const best = { threshold: "0.192046", hy4: 142, correct: 170, cost: 6.43 };
const samples = [
  { threshold: "0.00", hy4: 200, correct: 172, cost: 8.27 },
  { threshold: "0.15", hy4: 179, correct: 171, cost: 7.83 },
  best,
  { threshold: "0.20", hy4: 131, correct: 166, cost: 6.08 },
  { threshold: "0.25", hy4: 83, correct: 159, cost: 4.22 },
];

export function RouterLabThreshold() {
  const isZh = S === zh;
  const [sample, setSample] = useState(best);
  const flash = validationSize - sample.hy4;
  const shortfall = target - sample.correct;
  const status = isZh
    ? shortfall > 0
      ? `还差 ${shortfall} 题达标`
      : "已达标"
    : shortfall > 0
      ? `${shortfall} below target`
      : "Target met";

  return (
    <div className="mx-auto mb-5 max-w-[600px] rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-900 tabular-nums sm:p-5 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100">
      <fieldset className="min-w-0">
        <legend className="mb-3 font-semibold">
          {isZh
            ? `为 ${validationSize} 道验证题选择分流阈值`
            : `Choose a threshold for ${validationSize} validation questions`}
        </legend>
        <div className="grid grid-cols-[1fr_1fr_1.6fr_1fr_1fr] gap-1">
          {samples.map((row) => (
            <label key={row.threshold} className="cursor-pointer">
              <input
                className="peer sr-only"
                type="radio"
                name="router-lab-threshold"
                value={row.threshold}
                checked={sample === row}
                onChange={() => setSample(row)}
              />
              <span className="block rounded-md bg-gray-100 py-2 text-center text-xs font-medium peer-checked:bg-brand-600 peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-500 sm:text-sm dark:bg-gray-800 dark:peer-checked:bg-brand-300 dark:peer-checked:text-gray-950">
                {row.threshold}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div aria-live="polite" aria-atomic="true">
        <div className="mt-5 mb-2 flex justify-between font-medium">
          <span className="text-brand-700 dark:text-brand-300">hy4-flash ({flash})</span>
          <span>hy4 ({sample.hy4})</span>
        </div>
        <div className="h-3 overflow-hidden rounded-sm bg-gray-700 dark:bg-gray-400">
          <div
            className="h-full bg-brand-500 motion-safe:transition-[width] dark:bg-brand-300"
            style={{ width: `${(flash / validationSize) * 100}%` }}
          />
        </div>
        <div className="mt-4 flex items-end justify-between">
          <div>
            <div className="text-xs text-gray-600 dark:text-gray-400">
              {isZh ? "答对题数" : "Correct answers"}
            </div>
            <div className="text-xl font-semibold">
              {sample.correct} / {validationSize}
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs text-gray-600 dark:text-gray-400">
              {isZh ? "答题费用" : "Answer cost (CNY)"}
            </div>
            <div className="text-xl font-semibold">¥{sample.cost.toFixed(2)}</div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap justify-between gap-1 border-t border-gray-200 pt-3 dark:border-gray-700">
          <span>{isZh ? `目标答对 ${target} 题` : `Target of ${target} correct answers`}</span>
          <span className="font-medium">{status}</span>
        </div>
      </div>
    </div>
  );
}
