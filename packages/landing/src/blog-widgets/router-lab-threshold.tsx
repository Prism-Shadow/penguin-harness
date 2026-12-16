import { Fragment, useState } from "react";
import { S, zh } from "../lib/strings";
import sweep from "./router-lab-sweep.json";

// router-lab-manual-v1.3.2, router-lab/results/metrics/s-lora16.val.json (sweep).
// hy4 and correct are strong_share and accuracy converted to question counts.
const validationSize = 200;
const target = 170;
const best = 0.192046;
const samples = sweep.filter(({ threshold }) => [0, 0.15, best, 0.2, 0.25].includes(threshold));
const formatThreshold = (value: number) => value.toFixed(value === best ? 6 : 2);

// Plot the original CNY amounts. Round only the displayed price.
const x = (cost: number) => 40 + 42 * cost;
const y = (correct: number) => 184 - 4 * (correct - 140);
const points = sweep.map(({ cost, correct }) => `${x(cost)},${y(correct)}`).join(" ");

function ValidationSweep({ sample }: { sample: (typeof sweep)[number] }) {
  const isZh = S === zh;
  const cx = x(sample.cost);
  const cy = y(sample.correct);
  const label = isZh
    ? `阈值 ${formatThreshold(sample.threshold)}，答对 ${sample.correct} 题`
    : `Threshold ${formatThreshold(sample.threshold)}, ${sample.correct} correct`;

  return (
    <svg
      className="fig-svg"
      style={{ minWidth: 0 }}
      viewBox="0 0 420 222"
      role="img"
      aria-label={label}
    >
      <text className="fig-title" x="6" y="20">
        {isZh ? "答对题数" : "Correct answers"}
      </text>
      <text className="fig-title" x="406" y="217" textAnchor="end">
        {isZh ? "答题费（元）" : "Cost (CNY)"}
      </text>
      {[140, 150, 160, target].map((count) => (
        <Fragment key={count}>
          <text
            className={count === target ? "fig-num" : "fig-tick"}
            x="32"
            y={y(count) + 4}
            textAnchor="end"
          >
            {count}
          </text>
          <line
            className={count === target ? "stroke-brand-600 dark:stroke-brand-400" : "fig-link"}
            x1="40"
            x2="400"
            y1={y(count)}
            y2={y(count)}
            strokeDasharray={count === target ? "6 3" : undefined}
          />
        </Fragment>
      ))}
      {[0, 2, 4, 6, 8].map((cost) => (
        <text key={cost} className="fig-tick" x={x(cost)} y="199" textAnchor="middle">
          {cost}
        </text>
      ))}
      <polyline className="fig-edge" points={points} />
      {sweep.map(({ threshold, cost, correct }) => (
        <circle key={threshold} className="fig-marker" cx={x(cost)} cy={y(correct)} r="1.5" />
      ))}
      <path className="fig-bracket" d={`M${cx} ${cy - 7}V38h-10`} />
      <text className="fig-num" x={cx - 14} y="42" textAnchor="end">
        {label}
      </text>
      <circle className="fig-s2" cx={cx} cy={cy} r="6" />
      <circle className="fig-s1" cx={cx} cy={cy} r="3.5" />
    </svg>
  );
}

export function RouterLabThreshold() {
  const isZh = S === zh;
  const [sample, setSample] = useState(samples.find((row) => row.threshold === best)!);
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
    <>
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
                  value={formatThreshold(row.threshold)}
                  checked={sample === row}
                  onChange={() => setSample(row)}
                />
                <span className="block rounded-md bg-gray-100 py-2 text-center text-xs font-medium peer-checked:bg-brand-600 peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-500 sm:text-sm dark:bg-gray-800 dark:peer-checked:bg-brand-300 dark:peer-checked:text-gray-950">
                  {formatThreshold(row.threshold)}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div aria-live="polite" aria-atomic="true">
          <div className="mt-5 mb-2 flex justify-between font-medium">
            <span className="text-brand-700 dark:text-brand-300">hy4-flash ({flash})</span>
            <span className="text-gray-600 dark:text-gray-400">hy4 ({sample.hy4})</span>
          </div>
          <div className="h-3 overflow-hidden rounded-sm bg-gray-200 dark:bg-gray-800">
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
                {isZh ? "答题费用" : "Answer cost"}
              </div>
              <div className="text-xl font-semibold">
                {isZh ? `${sample.cost.toFixed(2)} 元` : `CNY ${sample.cost.toFixed(2)}`}
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap justify-between gap-1 border-t border-gray-200 pt-3 dark:border-gray-700">
            <span>{isZh ? `目标答对 ${target} 题` : `Target of ${target} correct answers`}</span>
            <span
              className={
                shortfall > 0
                  ? "font-medium text-amber-700 dark:text-amber-400"
                  : "font-medium text-emerald-700 dark:text-emerald-400"
              }
            >
              {status}
            </span>
          </div>
        </div>
      </div>
      <ValidationSweep sample={sample} />
    </>
  );
}
