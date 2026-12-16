import { useState } from "react";
import { S, zh } from "../lib/strings";

// Dataset v1.1: group candidates by source, then count each model's correct first answers.
const sources = [
  {
    name: "SuperGPQA",
    size: 450,
    flash: 220,
    hy4: 276,
    color: "text-brand-600 dark:text-brand-400",
  },
  {
    name: "WebInstruct",
    size: 345,
    flash: 162,
    hy4: 193,
    color: "text-teal-600 dark:text-teal-400",
  },
  {
    name: "Big-Math",
    size: 300,
    flash: 221,
    hy4: 251,
    color: "text-violet-500 dark:text-violet-400",
  },
  {
    name: "MMLU-Pro",
    size: 225,
    flash: 177,
    hy4: 198,
    color: "text-amber-500 dark:text-amber-400",
  },
  { name: "MATH-500", size: 150, flash: 119, hy4: 150, color: "text-sky-400 dark:text-sky-300" },
  { name: "AIME 2025", size: 30, flash: 6, hy4: 24, color: "text-rose-500 dark:text-rose-400" },
];
const total = sources.reduce((sum, row) => sum + row.size, 0);
const slices = sources.map((row, i) => ({
  ...row,
  offset: sources.slice(0, i).reduce((sum, item) => sum + item.size, 0),
  share: (100 * row.size) / total,
}));

export function RouterLabDataset() {
  const isZh = S === zh;
  const [active, setActive] = useState(slices[0]!);
  const accuracy = (n: number) => `${((100 * n) / active.size).toFixed(1)}%`;
  return (
    <div className="mx-auto max-w-[600px] rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-900 tabular-nums sm:p-5 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100">
      <div className="grid items-center gap-3 sm:grid-cols-[2fr_3fr] sm:gap-6">
        <div className="relative mx-auto aspect-square w-40 sm:w-full">
          <svg viewBox="0 0 200 200" aria-hidden="true">
            {slices.map((row) => (
              <circle
                key={row.name}
                cx="100"
                cy="100"
                r="80"
                fill="none"
                stroke="currentColor"
                className={`cursor-pointer motion-safe:transition-[stroke-width] ${row.color}`}
                transform="rotate(-90 100 100)"
                pathLength={total}
                strokeWidth={active === row ? 35 : 24}
                strokeDasharray={`${row.size - 3} ${total - row.size + 3}`}
                strokeDashoffset={-row.offset}
                onClick={() => setActive(row)}
              />
            ))}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-2xl font-semibold">{total.toLocaleString("en-US")}</span>
            <span className="text-xs text-gray-600 dark:text-gray-400">
              {isZh ? "道题" : "questions"}
            </span>
          </div>
        </div>
        <div
          role="group"
          aria-label={isZh ? "按数据来源查看" : "Inspect a dataset"}
          className="grid gap-0.5"
        >
          {slices.map((row) => (
            <button
              type="button"
              key={row.name}
              aria-pressed={active === row}
              onClick={() => setActive(row)}
              className="grid cursor-pointer grid-cols-[1fr_3em_3em] items-center gap-2 rounded-md px-2 py-2 text-right text-sm hover:bg-gray-50 focus-visible:outline-brand-500 aria-pressed:bg-brand-50 aria-pressed:font-semibold dark:hover:bg-gray-900 dark:aria-pressed:bg-brand-950"
            >
              <span className="flex items-center gap-2">
                <span className={`size-2.5 rounded-sm bg-current ${row.color}`} />
                {row.name}
              </span>
              <span>{row.size}</span>
              <span>{row.share}%</span>
            </button>
          ))}
        </div>
      </div>
      <div
        className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-gray-200 pt-3 text-xs sm:text-sm dark:border-gray-800"
        aria-live="polite"
        aria-atomic="true"
      >
        <span className="w-full text-gray-600 sm:w-auto dark:text-gray-400">
          {active.name} {isZh ? "首次作答准确率" : "first-attempt accuracy"}
        </span>
        <span>
          hy4-flash <strong>{accuracy(active.flash)}</strong>
        </span>
        <span>
          hy4 <strong>{accuracy(active.hy4)}</strong>
        </span>
      </div>
    </div>
  );
}
