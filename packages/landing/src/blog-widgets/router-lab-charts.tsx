import { Fragment, useState } from "react";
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

// router-lab/results/sweep.json, joined to results/metrics/<run>.test.json by run name.
const trials = [
  {
    id: "s-lora16",
    correct: 212,
    cost: 12.2,
    auc: 0.688,
    method: "LoRA r16",
    target: "strings",
    rate: "1e-4",
    epochs: 3,
    balanced: false,
  },
  {
    id: "base-1",
    correct: 216,
    cost: 11.8,
    auc: 0.683,
    method: "full",
    target: "strings",
    rate: "1e-5",
    epochs: 3,
    balanced: false,
  },
  {
    id: "b1-l64-lr5e5-e5",
    correct: 212,
    cost: 11.67,
    auc: 0.741,
    method: "LoRA r64",
    target: "binary>=1",
    rate: "5e-5",
    epochs: 5,
    balanced: false,
  },
  {
    id: "b1-l64-lr5e5",
    correct: 215,
    cost: 13.25,
    auc: 0.736,
    method: "LoRA r64",
    target: "binary>=1",
    rate: "5e-5",
    epochs: 3,
    balanced: false,
  },
  {
    id: "b1-l64-lr5e5-bal",
    correct: 210,
    cost: 9.46,
    auc: 0.736,
    method: "LoRA r64",
    target: "binary>=1",
    rate: "5e-5",
    epochs: 3,
    balanced: true,
  },
  {
    id: "b1-l64-lr5e5-e2",
    correct: 214,
    cost: 11.43,
    auc: 0.708,
    method: "LoRA r64",
    target: "binary>=1",
    rate: "5e-5",
    epochs: 2,
    balanced: false,
  },
  {
    id: "b1-lora64",
    correct: 210,
    cost: 12.4,
    auc: 0.703,
    method: "LoRA r64",
    target: "binary>=1",
    rate: "1e-4",
    epochs: 3,
    balanced: false,
  },
  {
    id: "t-bin1",
    correct: 209,
    cost: 11.47,
    auc: 0.698,
    method: "full",
    target: "binary>=1",
    rate: "1e-5",
    epochs: 3,
    balanced: false,
  },
  {
    id: "b1-l64-lr5e5-e5-bal",
    correct: 211,
    cost: 11.8,
    auc: 0.697,
    method: "LoRA r64",
    target: "binary>=1",
    rate: "5e-5",
    epochs: 5,
    balanced: true,
  },
  {
    id: "bal-1",
    correct: 213,
    cost: 11.85,
    auc: 0.677,
    method: "full",
    target: "strings",
    rate: "1e-5",
    epochs: 3,
    balanced: true,
  },
  {
    id: "t-count",
    correct: 214,
    cost: 12.97,
    auc: 0.655,
    method: "full",
    target: "count",
    rate: "1e-5",
    epochs: 3,
    balanced: false,
  },
  {
    id: "b1-lora16",
    correct: 217,
    cost: 14.16,
    auc: 0.653,
    method: "LoRA r16",
    target: "binary>=1",
    rate: "1e-4",
    epochs: 3,
    balanced: false,
  },
  {
    id: "b1-l64-lr2e4",
    correct: 214,
    cost: 13.7,
    auc: 0.632,
    method: "LoRA r64",
    target: "binary>=1",
    rate: "2e-4",
    epochs: 3,
    balanced: false,
  },
  {
    id: "t-bin2",
    correct: 218,
    cost: 14.24,
    auc: 0.599,
    method: "full",
    target: "binary>=2",
    rate: "1e-5",
    epochs: 3,
    balanced: false,
  },
] as const;

const x = (cost: number) => 34 + (cost - 9) * 52;
const y = (count: number) => 203 - (count - 208) * 17;

export function RouterLabTradeoffs() {
  const isZh = S === zh;
  const [trial, setTrial] = useState<(typeof trials)[number]>(trials[0]);
  const target = {
    strings: isZh ? "答错的比例（四档）" : "the fraction of wrong answers (four labels)",
    count: isZh ? "答错的次数" : "the number of mistakes",
    "binary>=1": isZh ? "是否至少错 1 次" : "whether Flash misses at least once",
    "binary>=2": isZh ? "是否至少错 2 次" : "whether Flash misses at least twice",
  }[trial.target];
  const method =
    trial.method === "full" ? (isZh ? "全参数微调" : "Full fine-tuning") : trial.method;
  return (
    <div className={card}>
      <label className="flex items-center justify-between gap-2 font-medium">
        {isZh ? "训练配置" : "Training run"}
        <select
          value={trial.id}
          onChange={(event) => setTrial(trials[event.target.selectedIndex] ?? trials[0])}
          className="min-w-0 rounded-md border border-gray-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-gray-700 dark:bg-gray-900"
        >
          {trials.map((r) => (
            <option key={r.id}>{r.id}</option>
          ))}
        </select>
      </label>
      <div className="mt-2 text-xs leading-relaxed text-gray-600 sm:text-sm dark:text-gray-400">
        {isZh
          ? `${method}，学习率 ${trial.rate}，训练 ${trial.epochs} 轮${trial.balanced ? "，过采样" : ""}。预测 Flash ${target}。`
          : `${method}, learning rate ${trial.rate}, ${trial.epochs} epochs${trial.balanced ? " with oversampling" : ""}. Predicts ${target}.`}
      </div>
      <div
        className="my-4 flex justify-between text-xs text-gray-600 sm:text-sm dark:text-gray-400"
        aria-live="polite"
        aria-atomic="true"
      >
        <div>
          {isZh ? "测试准确率" : "Test accuracy"}
          <div className="font-semibold text-gray-900 dark:text-gray-100">
            {percent(trial.correct)} ({trial.correct}/300)
          </div>
        </div>
        <div>
          {isZh ? "答题费" : "Cost"}
          <div className="font-semibold text-brand-700 dark:text-brand-300">
            {isZh ? `${trial.cost.toFixed(2)} 元` : `CNY ${trial.cost.toFixed(2)}`}
          </div>
        </div>
        <div>
          {isZh ? "验证 AUC" : "Val. AUC"}
          <div className="font-semibold text-gray-900 dark:text-gray-100">
            {trial.auc.toFixed(3)}
          </div>
        </div>
      </div>
      <svg
        {...chart}
        viewBox="0 0 360 245"
        role="img"
        aria-label={
          isZh
            ? "14 组训练配置的测试费用和答对题数，可用上方菜单逐一查看"
            : "Test cost and correct answers for 14 runs. Use the menu above to inspect each run."
        }
      >
        <text className="fig-label" x="2" y="13">
          {isZh ? "答对题数" : "Correct answers"}
        </text>
        <text className="fig-label" x="350" y="241" textAnchor="end">
          {isZh ? "答题费（元）" : "Cost (CNY)"}
        </text>
        {[208, 210, 212, 214, 216, 218].map((n) => (
          <Fragment key={n}>
            <text className="fig-tick" x="27" y={y(n) + 4} textAnchor="end">
              {n}
            </text>
            <path className="fig-link" d={`M34 ${y(n)}H346`} />
          </Fragment>
        ))}
        {[9, 10, 11, 12, 13, 14, 15].map((n) => (
          <text className="fig-tick" key={n} x={x(n)} y="221" textAnchor="middle">
            {n}
          </text>
        ))}
        <path className="fig-axis" d="M34 25V203H346" />
        <path
          className="fill-none stroke-brand-500"
          d={`M34 ${y(trial.correct)}H${x(trial.cost)}V203`}
          strokeDasharray="5 3"
        />
        {trials.map((r) => (
          <g
            key={r.id}
            transform={`translate(${x(r.cost)} ${y(r.correct)})`}
            className="cursor-pointer"
            onClick={() => setTrial(r)}
          >
            <title>
              {r.id}, {r.correct}/300, CNY {r.cost.toFixed(2)}
            </title>
            <circle r="8" className="fill-transparent" />
            <circle r={r === trial ? 6 : 4.5} className={r === trial ? "fig-s1" : "fig-s2"} />
          </g>
        ))}
      </svg>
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
