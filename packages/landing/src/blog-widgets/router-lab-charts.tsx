import { S, zh } from "../lib/strings";
import replay from "./router-lab-test.json";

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

// The last two rows use the known outcomes in data/outcomes_test.jsonl.
// Keep hy4 on all 87 disagreements, or just the 35 cheapest upgrades among
// the 61 questions only hy4 got right (ranked by the difference in fees).
export function RouterLabEqualPassCost() {
  const isZh = S === zh;
  const baseline = replay[0]!;
  const routed = replay.find((row) => row.threshold === 0.184456)!;
  const groups = [
    {
      title: isZh ? "测试集评估结果" : "Test results",
      color: "bg-brand-600 dark:bg-brand-400",
      rows: [
        { label: isZh ? "全部使用 hy4" : "hy4 only", ...baseline },
        { label: isZh ? "分流阈值 0.184456" : "Threshold 0.184456", ...routed },
      ],
    },
    {
      title: isZh ? "根据逐题记录推算" : "Theoretical costs with known outcomes",
      color: "bg-teal-600 dark:bg-teal-400",
      rows: [
        {
          label: isZh ? "每道题得分不变" : "Same result per question",
          hy4: 87,
          cost: 5.71219871,
        },
        { label: isZh ? "仅要求总分不变" : "Same total score", hy4: 35, cost: 0.73202856 },
      ],
    },
  ];
  return (
    <div className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 font-semibold">
        <span>{isZh ? "答对 217 道题的费用" : "Cost for 217 correct answers"}</span>
        <span className="text-sm text-gray-600 dark:text-gray-400">
          {isZh ? "通过率 72.3%" : "72.3% pass rate"}
        </span>
      </div>
      {groups.map(({ title, color, rows }) => (
        <div
          key={title}
          className="mt-4 space-y-3 border-t border-gray-200 pt-3 dark:border-gray-800"
        >
          <div className="flex items-center gap-2 text-xs font-medium text-gray-600 dark:text-gray-400">
            <span className={"size-2 shrink-0 rounded-sm " + color} />
            {title}
          </div>
          {rows.map(({ label, hy4, cost }) => {
            const savings = (100 * (1 - cost / baseline.cost)).toFixed(1) + "%";
            return (
              <div key={label}>
                <div className="flex items-baseline justify-between gap-x-2">
                  <span>{label}</span>
                  <span className="shrink-0 font-semibold">
                    {isZh ? cost.toFixed(2) + " 元" : "CNY " + cost.toFixed(2)}
                  </span>
                </div>
                <div
                  aria-hidden="true"
                  className="my-1.5 h-2.5 rounded-sm bg-gray-100 dark:bg-gray-800"
                >
                  <div
                    className={"h-full rounded-sm " + color}
                    style={{ width: (100 * cost) / baseline.cost + "%" }}
                  />
                </div>
                <div className="flex flex-wrap justify-between gap-x-2 text-xs text-gray-600 dark:text-gray-400">
                  <span>
                    hy4-flash {300 - hy4} · hy4 {hy4}
                  </span>
                  {cost < baseline.cost && (
                    <span>{isZh ? "节省 " + savings : savings + " saved"}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
