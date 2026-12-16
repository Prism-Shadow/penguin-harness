import { useState } from "react";
import { S, zh } from "../lib/strings";

// Group v1.3 data/outcomes_test.jsonl by (cheap.correct, strong.correct).
// Costs are the sums of the two cost_cny fields, rounded only for display.
const pairs = [
  { flash: true, hy4: true, count: 156, flashCost: 0.02553481, hy4Cost: 3.4847808 },
  { flash: true, hy4: false, count: 26, flashCost: 0.002085, hy4Cost: 2.8331052 },
  { flash: false, hy4: true, count: 61, flashCost: 0.00686, hy4Cost: 2.8452852 },
  { flash: false, hy4: false, count: 57, flashCost: 0.0082735, hy4Cost: 5.5942536 },
] as const;

export function RouterLabComparison() {
  const isZh = S === zh;
  const [selected, setSelected] = useState<(typeof pairs)[number]>(pairs[0]);
  const result = (correct: boolean) =>
    isZh ? (correct ? "答对" : "答错") : correct ? "correct" : "incorrect";
  const cost = (amount: number) => {
    if (amount < 0.01) return isZh ? "不到 0.01 元" : "< CNY 0.01";
    return isZh ? `${amount.toFixed(2)} 元` : `CNY ${amount.toFixed(2)}`;
  };
  return (
    <div className="mx-auto max-w-[600px] rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-900 tabular-nums sm:p-5 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100">
      <fieldset className="min-w-0">
        <legend className="mb-3 font-semibold">
          {isZh ? "300 道测试题的首次作答结果" : "First attempts on 300 test questions"}
        </legend>
        <div className="grid grid-cols-[auto_1fr_1fr] items-center gap-2 text-center text-xs sm:text-sm">
          <div />
          {[true, false].map((correct) => (
            <div key={String(correct)} aria-hidden="true">
              <span className="block font-medium">hy4</span>
              {result(correct)}
            </div>
          ))}
          {pairs.map((item) => (
            <div key={item.count} className="contents">
              {item.hy4 && (
                <div className="pr-1 text-left" aria-hidden="true">
                  <span className="block font-medium">hy4-flash</span>
                  {result(item.flash)}
                </div>
              )}
              <label className="cursor-pointer">
                <input
                  type="radio"
                  name="router-lab-answer-pair"
                  className="peer sr-only"
                  checked={selected === item}
                  onChange={() => setSelected(item)}
                  aria-label={`hy4-flash ${result(item.flash)}, hy4 ${result(item.hy4)}, ${item.count}${isZh ? " 道题" : " questions"}`}
                />
                <span className="block rounded-lg border border-gray-200 bg-gray-50 py-3 text-xl font-semibold peer-checked:border-brand-600 peer-checked:bg-brand-50 peer-checked:text-brand-700 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-500 sm:py-4 sm:text-2xl dark:border-gray-700 dark:bg-gray-900 dark:peer-checked:border-brand-400 dark:peer-checked:bg-brand-950 dark:peer-checked:text-brand-200">
                  {item.count}
                </span>
              </label>
            </div>
          ))}
        </div>
      </fieldset>
      <div
        className="mt-4 border-t border-gray-200 pt-3 dark:border-gray-800"
        aria-live="polite"
        aria-atomic="true"
      >
        <div className="mb-2 text-xs text-gray-600 dark:text-gray-400">
          {isZh
            ? `这 ${selected.count} 道题的答题费`
            : `Answer cost for these ${selected.count} questions`}
        </div>
        <div className="grid grid-cols-2 gap-x-3">
          <div>
            hy4-flash{" "}
            <span className="block font-semibold sm:inline">{cost(selected.flashCost)}</span>
          </div>
          <div>
            hy4 <span className="block font-semibold sm:inline">{cost(selected.hy4Cost)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function RouterLabFlow() {
  const isZh = S === zh;
  const arrow = "url(#router-lab-arrow)";
  return (
    <svg
      className="fig-svg"
      style={{ minWidth: 0 }}
      viewBox="0 0 380 252"
      role="img"
      textAnchor="middle"
      aria-label={
        isZh
          ? "路由器读取题目，难度分不超过阈值时调用 hy4-flash，超过时调用 hy4，返回所选模型的答案。"
          : "The router scores the question. At or below the threshold it calls hy4-flash. Above it, it calls hy4. Only the selected model answers."
      }
    >
      <defs>
        <marker
          id="router-lab-arrow"
          markerWidth="7"
          markerHeight="7"
          refX="6"
          refY="3.5"
          orient="auto"
        >
          <path className="fig-arrowhead" d="M0 0 7 3.5 0 7Z" />
        </marker>
      </defs>
      <rect className="fig-terminal" x="120" y="2" width="140" height="30" rx="15" />
      <text className="fig-label" x="190" y="21">
        {isZh ? "用户提交题目" : "Incoming question"}
      </text>
      <path className="fig-edge" d="M190 32V51" markerEnd={arrow} />
      <rect className="fig-s2" x="72" y="53" width="236" height="49" rx="8" />
      <text className="fig-title" x="190" y="73">
        Qwen3.5-0.8B
      </text>
      <text className="fig-label" x="190" y="91">
        {isZh ? "只读题面，给出难度分" : "Score the question from its text"}
      </text>
      <path className="fig-edge" d="M190 102V115H93V144" markerEnd={arrow} />
      <path className="fig-edge" d="M190 115H287V144" markerEnd={arrow} />
      <text className="fig-label" x="103" y="135" textAnchor="start">
        {isZh ? "分数 ≤ 阈值" : "Score ≤ cutoff"}
      </text>
      <text className="fig-label" x="277" y="135" textAnchor="end">
        {isZh ? "分数 > 阈值" : "Score > cutoff"}
      </text>
      <rect className="fig-box" x="9" y="146" width="168" height="45" rx="7" />
      <rect className="fig-box" x="203" y="146" width="168" height="45" rx="7" />
      <text className="fig-title" x="93" y="164">
        hy4-flash
      </text>
      <text className="fig-label" x="93" y="181">
        {isZh ? "直接作答" : "Thinking off"}
      </text>
      <text className="fig-title" x="287" y="164">
        hy4
      </text>
      <text className="fig-label" x="287" y="181">
        {isZh ? "开启思考后作答" : "Thinking on"}
      </text>
      <path className="fig-edge" d="M93 191V204H287V191M190 204V218" markerEnd={arrow} />
      <rect className="fig-terminal" x="82" y="220" width="216" height="30" rx="15" />
      <text className="fig-label" x="190" y="239">
        {isZh ? "返回所选模型的答案" : "Return the selected answer"}
      </text>
    </svg>
  );
}

// s-lora16 validation prediction and first attempts for math500:test/counting_and_probability/134.json.
const seatingLabels = [
  { label: 0, probability: 0.718855 },
  { label: 0.33, probability: 0.110214 },
  { label: 0.67, probability: 0.075735 },
  { label: 1, probability: 0.095196 },
];
const seatingScore = seatingLabels.reduce((sum, row) => sum + row.label * row.probability, 0);

export function RouterLabExample() {
  const isZh = S === zh;
  const [threshold, setThreshold] = useState(0.15);
  const flash = seatingScore <= threshold;
  const cost = flash ? "0.00013" : "0.013";
  return (
    <div className="mx-auto max-w-[600px] rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-900 tabular-nums sm:p-5 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100">
      <div className="mb-2 flex justify-between text-xs text-gray-600 dark:text-gray-400">
        <span>{isZh ? "难度标签" : "Label"}</span>
        <span>{isZh ? "预测概率" : "Probability"}</span>
      </div>
      {seatingLabels.map(({ label, probability }) => (
        <div key={label} className="grid grid-cols-[4ch_1fr_8ch] items-center gap-3 py-1">
          <span>{label.toFixed(2)}</span>
          <div className="h-2 overflow-hidden rounded-sm bg-gray-100 dark:bg-gray-800">
            <div
              className="h-full bg-brand-500 dark:bg-brand-300"
              style={{ width: `${probability * 100}%` }}
            />
          </div>
          <span className="text-right">{(probability * 100).toFixed(2)}%</span>
        </div>
      ))}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 pt-3 dark:border-gray-800">
        <span>
          {isZh ? "难度分" : "Score"} <b>{seatingScore.toFixed(4)}</b>
        </span>
        <div
          role="group"
          aria-label={isZh ? "圆桌题的分流阈值" : "Seating question threshold"}
          className="flex items-center gap-2"
        >
          {isZh ? "阈值" : "Threshold"}
          {[0.15, 0.2].map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={value === threshold}
              onClick={() => setThreshold(value)}
              className="cursor-pointer rounded-md bg-gray-100 px-3 py-2 font-medium hover:bg-gray-200 focus-visible:outline-brand-500 aria-pressed:bg-brand-600 aria-pressed:text-white dark:bg-gray-800 dark:hover:bg-gray-700 dark:aria-pressed:bg-brand-300 dark:aria-pressed:text-gray-950"
            >
              {value.toFixed(2)}
            </button>
          ))}
        </div>
      </div>
      <div
        aria-live="polite"
        aria-atomic="true"
        className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-brand-50 p-3 text-brand-800 dark:bg-brand-950 dark:text-brand-200"
      >
        <b>{flash ? "hy4-flash" : "hy4"}</b>
        <span>{isZh ? "回答 720，正确" : "720, correct"}</span>
        <b>{isZh ? "约 " + cost + " 元" : "≈ CNY " + cost}</b>
      </div>
    </div>
  );
}
