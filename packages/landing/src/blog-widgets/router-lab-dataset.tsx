import { useState } from "react";
import { S, zh } from "../lib/strings";

// Dataset v1.1. Count sample 0 for each model in data/answers.jsonl.
const sources = [
  {
    name: "SuperGPQA",
    size: 450,
    flash: 220,
    hy4: 276,
    color: "text-blue-600 dark:text-blue-400",
    side: 1,
    row: 2,
  },
  {
    name: "WebInstruct",
    size: 345,
    flash: 162,
    hy4: 193,
    color: "text-teal-500 dark:text-teal-400",
    side: 1,
    row: 3,
  },
  {
    name: "Big-Math",
    size: 300,
    flash: 221,
    hy4: 251,
    color: "text-indigo-400 dark:text-indigo-300",
    side: -1,
    row: 3,
  },
  {
    name: "MMLU-Pro",
    size: 225,
    flash: 177,
    hy4: 198,
    color: "text-cyan-600 dark:text-cyan-400",
    side: -1,
    row: 2,
  },
  {
    name: "MATH-500",
    size: 150,
    flash: 119,
    hy4: 150,
    color: "text-sky-300 dark:text-sky-200",
    side: -1,
    row: 1,
  },
  {
    name: "AIME 2025",
    size: 30,
    flash: 6,
    hy4: 24,
    color: "text-amber-500 dark:text-amber-300",
    side: 1,
    row: 1,
  },
];
const total = sources.reduce(
  (sum, row) => ({
    size: sum.size + row.size,
    flash: sum.flash + row.flash,
    hy4: sum.hy4 + row.hy4,
  }),
  { size: 0, flash: 0, hy4: 0 },
);

// Place the smallest segment at twelve o'clock. Leave the same physical gap
// between adjacent arcs at the inner and outer edges of the ring.
function point(angle: number, r: number): [number, number] {
  return [r * Math.sin(angle), -r * Math.cos(angle)];
}
const labelPositions = [
  "sm:row-start-1 sm:self-start",
  "sm:row-start-2 sm:self-center",
  "sm:row-start-3 sm:self-end",
];
const slices = sources.map((source, index) => {
  const offset = sources.at(-1)!.size + sources.slice(0, index).reduce((n, s) => n + s.size, 0);
  const start = (2 * Math.PI * offset) / total.size;
  const end = (2 * Math.PI * (offset + source.size)) / total.size;
  const outer = 114,
    inner = 72,
    pad = 3.5;
  const arc = [
    `M${point(start + pad / outer, outer)} A${outer} ${outer} 0 0 1 ${point(end - pad / outer, outer)}`,
    `L${point(end - pad / inner, inner)} A${inner} ${inner} 0 0 0 ${point(start + pad / inner, inner)} Z`,
  ].join(" ");
  const { side, row } = source;
  const [x, y] = point(row === 2 ? (side * Math.PI) / 2 : (start + end) / 2, 122);
  const guideY = (row - 2) * 128;
  const guide = `M${x} ${y} L${x + side * Math.abs(guideY - y)} ${guideY} H${side * 166}`;
  return { ...source, arc, guide, x, y, share: (100 * source.size) / total.size };
});

export function RouterLabDataset() {
  const isZh = S === zh;
  const [selected, setSelected] = useState<(typeof slices)[number] | null>(null);
  const active = selected ?? total;
  const toggle = (source: (typeof slices)[number]) =>
    setSelected(selected === source ? null : source);
  return (
    <div className="mx-auto max-w-[660px] rounded-xl border border-gray-200 bg-white px-3 py-4 text-sm text-gray-900 tabular-nums sm:p-6 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100">
      <div
        className="grid grid-cols-2 gap-x-2 gap-y-1 sm:grid-cols-[23%_54%_23%] sm:grid-rows-3 sm:gap-0"
        role="group"
        aria-label={isZh ? "选择题库" : "Select a dataset"}
      >
        <div className="relative col-span-2 mx-auto w-60 sm:col-span-1 sm:col-start-2 sm:row-span-3 sm:row-start-1 sm:w-full">
          <svg viewBox="-173 -150 346 300" aria-hidden="true" className="block w-full">
            {slices.map((source) => (
              <g key={source.name} className={source.color}>
                <path
                  d={source.arc}
                  stroke="currentColor"
                  strokeWidth="4"
                  strokeLinejoin="round"
                  fill="currentColor"
                  onClick={() => toggle(source)}
                  className={`cursor-pointer motion-safe:transition-opacity ${selected && selected !== source ? "opacity-35 hover:opacity-80" : "hover:opacity-90"}`}
                />
                <g className="hidden sm:block">
                  <path
                    d={source.guide}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeOpacity="0.75"
                  />
                  <circle cx={source.x} cy={source.y} r="2.8" fill="currentColor" />
                </g>
              </g>
            ))}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-3xl font-semibold tracking-tight">
              {selected ? selected.share + "%" : total.size.toLocaleString("en-US")}
            </span>
            <span className="mt-1 text-xs text-gray-500 sm:text-sm dark:text-gray-400">
              {selected ? selected.name : isZh ? "题目总数" : "questions"}
            </span>
          </div>
        </div>
        {slices.map((source) => (
          <button
            type="button"
            key={source.name}
            aria-pressed={selected === source}
            onClick={() => toggle(source)}
            className={`flex cursor-pointer items-baseline gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-gray-50 focus-visible:outline-brand-500 aria-pressed:bg-brand-50 aria-pressed:text-brand-800 dark:hover:bg-gray-900 dark:aria-pressed:bg-brand-950 dark:aria-pressed:text-brand-200 ${
              source.side < 0 ? "sm:col-start-1 sm:justify-end sm:text-right" : "sm:col-start-3"
            } ${labelPositions[source.row - 1]}`}
          >
            <span
              className={`size-2.5 shrink-0 rounded-full bg-current sm:hidden ${source.color}`}
            />
            <span>
              <span className="block font-semibold">{source.name}</span>
              <span className="mt-0.5 flex justify-between gap-2 text-xs sm:text-sm">
                <span>
                  {source.size}
                  {isZh ? " 题" : ""}
                </span>
                <span className="text-gray-500 dark:text-gray-400">{source.share}%</span>
              </span>
            </span>
          </button>
        ))}
      </div>
      <div
        className="mt-4 border-t border-gray-200 pt-4 dark:border-gray-800"
        aria-live="polite"
        aria-atomic="true"
      >
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="font-medium">{isZh ? "首次作答准确率" : "First-attempt accuracy"}</span>
          <span className="text-xs text-gray-600 sm:text-sm dark:text-gray-400">
            {selected?.name ?? (isZh ? "全部题库" : "All datasets")}
          </span>
        </div>
        {(["flash", "hy4"] as const).map((model) => {
          const accuracy = (100 * active[model]) / active.size;
          return (
            <div
              key={model}
              className="mt-2 grid grid-cols-[5.75em_1fr_6em_4em] items-center gap-2 text-xs sm:gap-4 sm:text-sm"
            >
              <span>{model === "flash" ? "hy4-flash" : "hy4"}</span>
              <div className="h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                <div
                  className={`h-full rounded-full motion-safe:transition-[width] ${model === "flash" ? "bg-brand-500 dark:bg-brand-400" : "bg-slate-600 dark:bg-slate-300"}`}
                  style={{ width: accuracy + "%" }}
                />
              </div>
              <span className="text-right whitespace-nowrap text-gray-500 dark:text-gray-400">
                {active[model]}/{active.size}
              </span>
              <span className="text-right font-semibold">{accuracy.toFixed(1)}%</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
