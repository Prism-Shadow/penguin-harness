import { S, zh } from "../lib/strings";
import limits from "./router-lab-limits.json";

// Prices are CNY for the same 300 first attempts. Round only for display.
const percent = (correct: number) => `${(correct / 3).toFixed(1)}%`;
const chart = { className: "fig-svg", style: { minWidth: 0 } } as const;
const card =
  "mx-auto max-w-[600px] rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-900 tabular-nums sm:p-5 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100";

// router-lab/results/metrics/s-lora16.test.json, policies
export function RouterLabTestCost() {
  const isZh = S === zh;
  const correctX = isZh ? 96 : 122;
  const correctWidth = 212 - correctX;
  const policies = [
    { name: "hy4", correct: 217, cost: 14.757425 },
    { name: isZh ? "模型分流" : "Model routing", correct: 212, cost: 12.196948 },
    { name: "hy4-flash", correct: 182, cost: 0.042753 },
  ];
  return (
    <div className={card}>
      <svg {...chart} viewBox="0 0 360 180" aria-hidden="true">
        <text className="fig-label" x="2" y="14">
          {isZh ? "答题策略" : "Policy"}
        </text>
        <text className="fig-label" x={correctX} y="14">
          {isZh ? "答对题数 / 300" : "Correct / 300"}
        </text>
        <text className="fig-label" x="238" y="14">
          {isZh ? "答题费（元）" : "Cost (CNY)"}
        </text>
        {policies.map(({ name, correct, cost }, i) => (
          <g key={name} transform={`translate(0 ${i * 52 + 23})`}>
            {i === 1 && (
              <rect
                x="0"
                y="0"
                width="360"
                height="50"
                rx="6"
                className="fill-brand-50 dark:fill-brand-950"
              />
            )}
            <text className={i === 1 ? "fig-title" : "fig-label"} x="4" y="29">
              {name}
            </text>
            <text className="fig-num" x={correctX} y="20">
              {correct} ({percent(correct)})
            </text>
            <text className="fig-num" x="238" y="20">
              {cost.toFixed(2)}
            </text>
            <rect
              className="fill-gray-200 dark:fill-gray-700"
              x={correctX}
              y="29"
              width={correctWidth}
              height="8"
              rx="2"
            />
            <rect
              className="fill-gray-200 dark:fill-gray-700"
              x="238"
              y="29"
              width="116"
              height="8"
              rx="2"
            />
            <rect
              className="fig-s1"
              x={correctX}
              y="29"
              width={(correctWidth * correct) / 300}
              height="8"
              rx="2"
            />
            <rect
              className="fill-teal-600 dark:fill-teal-400"
              x="238"
              y="29"
              width={(116 * cost) / 15}
              height="8"
              rx="2"
            />
          </g>
        ))}
      </svg>
      <ol className="fig-steps">
        {policies.map(({ name, correct, cost }) => (
          <li key={name}>
            {isZh
              ? `${name} 答对 ${correct}/300（${percent(correct)}），花费 ${cost.toFixed(2)} 元。`
              : `${name} got ${correct}/300 correct (${percent(correct)}) for CNY ${cost.toFixed(2)}.`}
          </li>
        ))}
      </ol>
    </div>
  );
}

// Group the 88 questions with score <= 0.192046 by source. Compare each first
// attempt with hy4 on the same question, using the unrounded fees.
const sources = [
  { name: "WebInstruct", count: 26, saved: 1.546299, delta: 1 },
  { name: "Big-Math", count: 36, saved: 0.35837895, delta: -3 },
  { name: "MATH-500", count: 16, saved: 0.29408995, delta: -2 },
  { name: "SuperGPQA", count: 4, saved: 0.26085825, delta: -1 },
  { name: "MMLU-Pro", count: 6, saved: 0.100851, delta: 0 },
  { name: "AIME 2025", count: 0, saved: 0, delta: 0 },
];
const maxSavings = Math.max(...sources.map(({ saved }) => saved));

export function RouterLabSourceSavings() {
  const isZh = S === zh;
  return (
    <div className={card}>
      <svg {...chart} viewBox="0 0 360 214" aria-hidden="true">
        <text className="fig-label" x="0" y="14">
          {isZh ? "数据来源" : "Source"}
        </text>
        <text className="fig-label" x="118" y="14" textAnchor="end">
          {isZh ? "分流题数" : "Sent"}
        </text>
        <text className="fig-label" x="136" y="14">
          {isZh ? "节省费用（元）" : "Saved (CNY)"}
        </text>
        <text className="fig-label" x="358" y="14" textAnchor="end">
          {isZh ? "答对增减" : "Net correct"}
        </text>
        <path className="fig-axis" d="M0 24H360" />
        {sources.map(({ name, count, saved, delta }, i) => (
          <g key={name} transform={`translate(0 ${45 + 32 * i})`}>
            <text className="fig-label" x="0">
              {name}
            </text>
            <text className="fig-num" x="118" textAnchor="end">
              {count}
            </text>
            <rect
              className="fill-gray-100 dark:fill-gray-800"
              x="136"
              y="-10"
              width="118"
              height="10"
              rx="2"
            />
            <rect
              className="fill-teal-600 dark:fill-teal-400"
              x="136"
              y="-10"
              width={(118 * saved) / maxSavings}
              height="10"
              rx="2"
            />
            <text className="fig-num" x="293" textAnchor="end">
              {saved.toFixed(2)}
            </text>
            <text className="fig-num" x="351" textAnchor="end">
              {delta > 0 ? "+" : ""}
              {delta}
            </text>
          </g>
        ))}
      </svg>
      <ol className="fig-steps">
        {sources.map(({ name, count, saved, delta }) => (
          <li key={name}>
            {isZh
              ? `${name} 分流 ${count} 道，节省 ${saved.toFixed(2)} 元，答对题数净变化 ${delta}。`
              : `${name}, ${count} switched, CNY ${saved.toFixed(2)} saved, net change in correct answers ${delta}.`}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function RouterLabLimits() {
  const isZh = S === zh;
  const { baseline, highestPass, lowestCost, samePass } = limits;
  const rows = [
    { title: isZh ? "通过率最高" : "Highest pass rate", ...highestPass },
    { title: isZh ? "答题费用最低" : "Lowest cost", ...lowestCost },
    {
      title: isZh ? "通过率不变，答题费用最低" : "Lowest cost at hy4’s pass rate",
      ...samePass,
    },
  ];
  const money = (cost: number) => (isZh ? `${cost.toFixed(2)} 元` : `CNY ${cost.toFixed(2)}`);
  return (
    <div className={card}>
      <div className="font-semibold sm:text-base">
        {isZh ? "三种分流目标下的理论最优结果" : "Theoretical limits for three routing objectives"}
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-gray-600 sm:text-sm dark:text-gray-400">
        <span>{isZh ? "全部使用 hy4（基准）" : "hy4 only (baseline)"}</span>
        <span>
          {percent(baseline.correct)} <span className="ml-3">{money(baseline.cost)}</span>
        </span>
      </div>
      {rows.map(({ title, hy4, correct, cost }) => {
        const flash = baseline.hy4 - hy4;
        const saved = (100 * (1 - cost / baseline.cost)).toFixed(1) + "%";
        return (
          <div key={title} className="mt-4 border-t border-gray-200 pt-4 dark:border-gray-800">
            <div className="font-semibold">{title}</div>
            <div
              aria-hidden="true"
              className="mt-3 flex h-2.5 overflow-hidden rounded-sm bg-gray-300 dark:bg-gray-600"
            >
              <div
                className="bg-brand-500 dark:bg-brand-400"
                style={{ width: `${(flash / baseline.hy4) * 100}%` }}
              />
            </div>
            <div className="mt-1.5 flex justify-between text-xs font-medium sm:text-sm">
              <span className="text-brand-700 dark:text-brand-300">
                hy4-flash {flash}
                {isZh && " 道"}
              </span>
              <span className="text-gray-600 dark:text-gray-400">
                hy4 {hy4}
                {isZh && " 道"}
              </span>
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-1 text-xs text-gray-600 dark:text-gray-400">
              <div>
                <dt>{isZh ? "通过率" : "Pass rate"}</dt>
                <dd className="mt-0.5 text-base font-semibold text-gray-900 sm:text-lg dark:text-gray-100">
                  {percent(correct)}
                </dd>
              </div>
              <div className="text-center">
                <dt>{isZh ? "答题费用" : "Answer cost"}</dt>
                <dd className="mt-0.5 text-base font-semibold text-gray-900 sm:text-lg dark:text-gray-100">
                  {money(cost)}
                </dd>
              </div>
              <div className="text-right">
                <dt>{isZh ? "节省率" : "Savings"}</dt>
                <dd className="mt-0.5 text-base font-semibold text-teal-700 sm:text-lg dark:text-teal-400">
                  {saved}
                </dd>
              </div>
            </dl>
          </div>
        );
      })}
    </div>
  );
}
