import { useState } from "react";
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
    cost: 12.196948,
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
    cost: 11.797616,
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
    cost: 11.670826,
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
    cost: 13.250594,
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
    cost: 9.455399,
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
    cost: 11.43122,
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
    cost: 12.397599,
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
    cost: 11.473591,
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
    cost: 11.797565,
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
    cost: 11.850401,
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
    cost: 12.973672,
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
    cost: 14.157476,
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
    cost: 13.701121,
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
    cost: 14.241812,
    auc: 0.599,
    method: "full",
    target: "binary>=2",
    rate: "1e-5",
    epochs: 3,
    balanced: false,
  },
] as const;

// Compare test results only. Each run already has a validation-selected threshold.
const byCost = [...trials].sort((a, b) => a.cost - b.cost);
const frontier = byCost.filter(
  (run) =>
    !byCost.some(
      (other) =>
        other.cost <= run.cost &&
        other.correct >= run.correct &&
        (other.cost < run.cost || other.correct > run.correct),
    ),
);
const others = byCost.filter((run) => !frontier.includes(run));
const x = (cost: number) => 32 + (cost - 9) * 59;
const y = (count: number) => 206 - (count - 208) * 18;
const frontierPoints = frontier.map((run) => `${x(run.cost)},${y(run.correct)}`).join(" ");

type Trial = (typeof trials)[number];

export function RouterLabTradeoffs() {
  const isZh = S === zh;
  const [trial, setTrial] = useState<Trial>(trials[0]);
  const [preview, setPreview] = useState<Trial | null>(null);
  const target = {
    strings: isZh
      ? "的出错频率（四档）"
      : "how often hy4-flash gets the answer wrong (four labels)",
    count: isZh ? "的答错次数" : "how many times hy4-flash gets the answer wrong",
    "binary>=1": isZh ? "是否至少错 1 次" : "whether hy4-flash misses at least once",
    "binary>=2": isZh ? "是否至少错 2 次" : "whether hy4-flash misses at least twice",
  }[trial.target];
  const method =
    trial.method === "full" ? (isZh ? "全参数微调" : "Full fine-tuning") : trial.method;
  const frontierLabel = isZh ? "帕累托前沿" : "Pareto frontier";
  const othersLabel = isZh ? "其他配置" : "Other runs";
  return (
    <div className={card}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-600 sm:gap-x-4 dark:text-gray-300">
        <span className="mr-auto font-medium text-gray-800 sm:text-sm dark:text-gray-100">
          {isZh ? "答对题数" : "Correct"}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="flex h-0.5 w-4 items-center justify-center bg-brand-600 sm:w-6 dark:bg-brand-400">
            <span className="size-2 rounded-full bg-inherit" />
          </span>
          {frontierLabel}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-gray-400 dark:bg-gray-500" />
          {othersLabel}
        </span>
      </div>
      <div className="relative">
        <svg
          {...chart}
          viewBox="0 0 400 248"
          role="img"
          aria-label={
            isZh
              ? "14 组配置在 300 道测试题上的答题费和答对题数。下方菜单按是否位于帕累托前沿分组。"
              : "Cost and correct answers on 300 test questions for 14 runs. The menu below groups runs by whether they lie on the Pareto frontier."
          }
        >
          {[208, 210, 212, 214, 216, 218].map((n) => (
            <g key={n}>
              <text className="fig-tick" x="25" y={y(n) + 4} textAnchor="end">
                {n}
              </text>
              <path className="stroke-gray-200 dark:stroke-gray-800" d={`M32 ${y(n)}H386`} />
            </g>
          ))}
          {[9, 10, 11, 12, 13, 14, 15].map((n) => (
            <text className="fig-tick" key={n} x={x(n)} y="223" textAnchor="middle">
              {n}
            </text>
          ))}
          <text className="fig-label" x="390" y="244" textAnchor="end">
            {isZh ? "答题费（元）" : "Cost (CNY)"}
          </text>
          <polyline
            points={frontierPoints}
            className="fill-none stroke-brand-600 dark:stroke-brand-400"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {byCost.map((run) => {
            const onFrontier = frontier.includes(run);
            return (
              <g
                key={run.id}
                transform={`translate(${x(run.cost)} ${y(run.correct)})`}
                className="group cursor-pointer"
                tabIndex={-1}
                onPointerEnter={(event) => {
                  if (event.pointerType !== "touch") setPreview(run);
                }}
                onPointerLeave={(event) => {
                  if (event.pointerType !== "touch") setPreview(null);
                }}
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  setTrial(run);
                  setPreview(run);
                }}
                onBlur={() => setPreview(null)}
              >
                <circle
                  r="8"
                  strokeWidth="1.5"
                  className={`fill-transparent stroke-gray-900 dark:stroke-gray-100 ${run === trial ? "" : "opacity-0 group-hover:opacity-50"}`}
                />
                <circle
                  r={onFrontier ? 5 : 4}
                  strokeWidth="1.2"
                  className={`stroke-white dark:stroke-gray-950 ${onFrontier ? "fill-brand-600 dark:fill-brand-400" : "fill-gray-400 dark:fill-gray-500"}`}
                />
              </g>
            );
          })}
        </svg>
        {preview && (
          <div
            role="tooltip"
            className="pointer-events-none absolute z-10 w-40 -translate-x-1/2 rounded-lg bg-gray-900 px-2 py-2 text-center text-xs leading-5 text-white shadow-md dark:bg-gray-100 dark:text-gray-900"
            style={{
              left: `clamp(5rem, ${(x(preview.cost) / 400) * 100}%, 100% - 5rem)`,
              top: `${(y(preview.correct) / 248) * 100}%`,
              marginTop: preview.correct >= 216 ? "1rem" : "-1rem",
              transform: preview.correct >= 216 ? undefined : "translateY(-100%)",
            }}
          >
            <div className="font-mono opacity-80">{preview.id}</div>
            <div className="font-semibold">
              {isZh
                ? `${preview.cost.toFixed(2)} 元 · ${preview.correct} 题`
                : `CNY ${preview.cost.toFixed(2)} · ${preview.correct}/300`}
            </div>
          </div>
        )}
      </div>
      <label className="mt-3 flex items-center justify-between gap-2 border-t border-gray-200 pt-3 font-medium dark:border-gray-800">
        <span className="flex shrink-0 items-center gap-2 text-xs sm:text-sm">
          <span className="size-3 rounded-full border-2 border-current" />
          {isZh ? "当前配置" : "Selected"}
        </span>
        <select
          value={trial.id}
          onChange={(event) =>
            setTrial(trials.find((r) => r.id === event.target.value) ?? trials[0])
          }
          className="min-w-0 rounded-md border border-gray-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-gray-700 dark:bg-gray-900"
        >
          <optgroup label={frontierLabel}>
            {frontier.map((r) => (
              <option key={r.id}>{r.id}</option>
            ))}
          </optgroup>
          <optgroup label={othersLabel}>
            {others.map((r) => (
              <option key={r.id}>{r.id}</option>
            ))}
          </optgroup>
        </select>
      </label>
      <div className="mt-2 text-xs leading-relaxed text-gray-600 sm:text-sm dark:text-gray-400">
        {isZh
          ? `${method}，学习率 ${trial.rate}，训练 ${trial.epochs} 轮${trial.balanced ? "，过采样" : ""}。预测 hy4-flash ${target}。`
          : `${method}, learning rate ${trial.rate}, ${trial.epochs} epochs${trial.balanced ? " with oversampling" : ""}. Predicts ${target}.`}
      </div>
      <div
        className="mt-3 flex justify-between text-xs text-gray-600 sm:text-sm dark:text-gray-400"
        aria-live="polite"
        aria-atomic="true"
      >
        <div>
          {isZh ? "测试集通过率" : "Test pass rate"}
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
