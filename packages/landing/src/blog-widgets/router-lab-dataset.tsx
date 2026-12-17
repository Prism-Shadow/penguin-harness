import { useState } from "react";
import { S, zh } from "../lib/strings";

// Count correct first answers (sample 0) in data/answers.jsonl, grouped by question source.
const sources = [
  { name: "SuperGPQA", size: 450, flash: 220, hy4: 276 },
  { name: "WebInstruct", size: 345, flash: 162, hy4: 193 },
  { name: "Big-Math", size: 300, flash: 221, hy4: 251 },
  { name: "MMLU-Pro", size: 225, flash: 177, hy4: 198 },
  { name: "MATH-500", size: 150, flash: 119, hy4: 150 },
  { name: "AIME 2025", size: 30, flash: 6, hy4: 24 },
];
const total = sources.reduce(
  (sum, source) => ({
    size: sum.size + source.size,
    flash: sum.flash + source.flash,
    hy4: sum.hy4 + source.hy4,
  }),
  { size: 0, flash: 0, hy4: 0 },
);
const largest = Math.max(...sources.map((source) => source.size));
const columns =
  "grid grid-cols-[7em_1fr_3em_3em] items-center gap-2 px-2 text-right text-xs sm:grid-cols-[8em_1fr_4em_4em] sm:gap-4 sm:text-sm";

export function RouterLabDataset() {
  const isZh = S === zh;
  const [selected, setSelected] = useState<(typeof sources)[number] | null>(null);
  const active = selected ?? total;
  const count = active.size.toLocaleString("en-US");
  return (
    <div className="mx-auto max-w-[660px] rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-900 tabular-nums sm:p-5 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100">
      <div role="group" aria-label={isZh ? "按题库查看通过率" : "Pass rates by dataset"}>
        <div className={columns + " mb-2 text-gray-600 dark:text-gray-400"}>
          <span className="col-span-2 text-left font-medium text-gray-900 dark:text-gray-100">
            {isZh ? "题目分布" : "Questions by dataset"}
          </span>
          <span>{isZh ? "题数" : "Count"}</span>
          <span>{isZh ? "占比" : "Share"}</span>
        </div>
        {sources.map((source) => (
          <button
            type="button"
            key={source.name}
            aria-pressed={selected === source}
            onClick={() => setSelected(selected === source ? null : source)}
            className={
              columns +
              " w-full cursor-pointer rounded-md py-3 hover:bg-gray-50 focus-visible:outline-brand-500 aria-pressed:bg-brand-50 aria-pressed:text-brand-800 dark:hover:bg-gray-900 dark:aria-pressed:bg-brand-950 dark:aria-pressed:text-brand-200"
            }
          >
            <span className="text-left font-medium">{source.name}</span>
            <span
              className={
                selected && selected !== source
                  ? "h-3 rounded-sm bg-brand-200 dark:bg-brand-800"
                  : "h-3 rounded-sm bg-brand-500 dark:bg-brand-400"
              }
              style={{ width: (100 * source.size) / largest + "%" }}
            />
            <span>{source.size}</span>
            <span>{(100 * source.size) / total.size}%</span>
          </button>
        ))}
      </div>
      <div
        className="mt-3 border-t border-gray-200 px-2 pt-4 dark:border-gray-800"
        aria-live="polite"
        aria-atomic="true"
      >
        <div className="flex flex-wrap justify-between gap-1 text-xs sm:text-sm">
          <span className="font-medium">{isZh ? "通过率" : "Pass rate"}</span>
          <span className="text-gray-600 dark:text-gray-400">
            {isZh
              ? `${selected?.name ?? "全部题库"}（${count} 题）`
              : `${selected?.name ?? "All datasets"} (${count} questions)`}
          </span>
        </div>
        <div className="mt-3 grid grid-cols-2 divide-x divide-gray-200 dark:divide-gray-800">
          {(["flash", "hy4"] as const).map((model) => (
            <div key={model} className="last:pl-4 sm:last:pl-6">
              <div className="text-xs text-gray-600 sm:text-sm dark:text-gray-400">
                {model === "flash" ? "hy4-flash" : "hy4"}
              </div>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
                <span className="text-lg font-semibold sm:text-xl">
                  {((100 * active[model]) / active.size).toFixed(1)}%
                </span>
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  {active[model]}/{active.size}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
