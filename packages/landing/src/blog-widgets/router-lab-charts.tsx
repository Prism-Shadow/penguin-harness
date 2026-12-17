import { S, zh } from "../lib/strings";

// Prices are CNY for the same 300 first attempts. Round only for display.
const percent = (correct: number) => `${(correct / 3).toFixed(1)}%`;
const chart = { className: "fig-svg", style: { minWidth: 0 } } as const;
const card =
  "mx-auto max-w-[600px] rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-900 tabular-nums sm:p-5 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100";

// router-lab/results/metrics/s-lora16.test.json, policies
export function RouterLabTestCost() {
  const isZh = S === zh;
  const policies = [
    { name: "hy4", correct: 217, cost: 14.757425 },
    { name: isZh ? "LoRA 分流" : "LoRA router", correct: 212, cost: 12.196948 },
    { name: "hy4-flash", correct: 182, cost: 0.042753 },
  ];
  return (
    <div className={card}>
      <svg {...chart} viewBox="0 0 360 180" aria-hidden="true">
        <text className="fig-label" x="2" y="14">
          {isZh ? "答题策略" : "Policy"}
        </text>
        <text className="fig-label" x="96" y="14">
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
            <text className="fig-num" x="96" y="20">
              {correct} ({percent(correct)})
            </text>
            <text className="fig-num" x="238" y="20">
              {cost.toFixed(2)}
            </text>
            <rect
              className="fill-gray-200 dark:fill-gray-700"
              x="96"
              y="29"
              width="116"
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
              x="96"
              y="29"
              width={(116 * correct) / 300}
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
