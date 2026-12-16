import { Fragment, memo, useEffect, useState } from "react";
import { SitePlaybackButton } from "@prismshadow/penguin-ui/site";
import { S, zh } from "../lib/strings";
import { useVisibleActivity } from "../lib/visible-activity";
import { usePrefersReducedMotion } from "../lib/reduced-motion";
import sweep from "./router-lab-sweep.json";
import replay from "./router-lab-test.json";

// The validation sweep comes from results/metrics/s-lora16.val.json. The test
// readout (scripts/router-lab-replay.mjs) never participates in selecting a row.
type Point = (typeof sweep)[number];
const last = sweep.length - 1;
const highest = Math.max(...sweep.map((row) => row.correct));
const cheapest = sweep[last]!.correct;
const baseline = sweep[0]!.correct;
const defaultTarget = baseline - 2;
const thresholdText = (value: number) =>
  String(value).length <= 4 ? value.toFixed(2) : String(value);
const costText = (cost: number) => cost.toFixed(cost < 0.1 ? 4 : 2);

// The lab breaks cost ties by accuracy, then by the lowest threshold.
export function bestThresholdIndex(target: number) {
  return sweep.reduce((best, row, i) => {
    const previous = sweep[best]!;
    if (row.correct < target) return best;
    if (
      previous.correct < target ||
      row.cost < previous.cost ||
      (row.cost === previous.cost && row.correct > previous.correct)
    )
      return i;
    return best;
  }, 0);
}

const x = (cost: number) => 40 + 42 * cost;
const y = (correct: number) => 184 - 4 * (correct - 140);
const points = sweep.map(({ cost, correct }) => `${x(cost)},${y(correct)}`).join(" ");

const Curve = memo(function Curve() {
  return (
    <>
      <polyline className="fig-edge" points={points} />
      {sweep.map(({ threshold, cost, correct }) => (
        <circle key={threshold} className="fig-marker" cx={x(cost)} cy={y(correct)} r="1.5" />
      ))}
    </>
  );
});

function ValidationSweep({ sample, target }: { sample: Point; target: number }) {
  const isZh = S === zh;
  const cx = x(sample.cost);
  const cy = y(sample.correct);
  const left = cx > 220;
  const label = isZh
    ? `阈值 ${thresholdText(sample.threshold)}，答对 ${sample.correct} 题`
    : `Threshold ${thresholdText(sample.threshold)}, ${sample.correct} correct`;
  return (
    <svg
      className="fig-svg"
      style={{ minWidth: 0 }}
      viewBox="0 0 420 222"
      role="img"
      aria-label={label}
    >
      <text className="fig-title" x="6" y="15">
        {isZh ? "验证集答对题数" : "Validation answers correct"}
      </text>
      <text className="fig-title" x="406" y="217" textAnchor="end">
        {isZh ? "答题费（元）" : "Cost (CNY)"}
      </text>
      {[140, 150, 160, 170]
        .filter((n) => Math.abs(n - target) >= 4)
        .map((count) => (
          <Fragment key={count}>
            <text className="fig-tick" x="27" y={y(count) + 4} textAnchor="end">
              {count}
            </text>
            <path className="fig-link" d={`M40 ${y(count)}H400`} />
          </Fragment>
        ))}
      {[0, 2, 4, 6, 8].map((cost) => (
        <text key={cost} className="fig-tick" x={x(cost)} y="199" textAnchor="middle">
          {cost}
        </text>
      ))}
      <text className="fig-num" x="27" y={y(target) + 4} textAnchor="end">
        {target}
      </text>
      <line
        className="stroke-brand-600 dark:stroke-brand-400"
        x1="40"
        x2="400"
        y1={y(target)}
        y2={y(target)}
        strokeDasharray="6 3"
      />
      <Curve />
      <path className="fig-bracket" d={`M${cx} ${cy - 7}V33h${left ? -10 : 10}`} />
      <text
        className="fig-num"
        x={cx + (left ? -14 : 14)}
        y="37"
        textAnchor={left ? "end" : "start"}
      >
        {label}
      </text>
      <circle className="fig-s2" cx={cx} cy={cy} r="6" />
      <circle className="fig-s1" cx={cx} cy={cy} r="3.5" />
    </svg>
  );
}

// The threshold is chosen before the test split is opened. Keep this figure validation-only.
const selected = sweep[bestThresholdIndex(defaultTarget)]!;
const choices = sweep.filter(({ threshold }) =>
  [0, 0.15, selected.threshold, 0.2].includes(threshold),
);

export function RouterLabValidation() {
  const isZh = S === zh;
  const [sample, setSample] = useState(selected);
  const columns =
    "grid w-full grid-cols-[1.5fr_1fr_0.8fr_1.25fr_1.15fr] items-center gap-x-1 px-2 text-right sm:px-4";
  return (
    <div className="mx-auto max-w-[600px] rounded-xl border border-gray-200 bg-white p-2 text-xs text-gray-900 tabular-nums sm:p-5 sm:text-sm dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100">
      <div className="mb-3">
        <ValidationSweep sample={sample} target={defaultTarget} />
      </div>
      <div className={columns + " pb-2 text-gray-600 dark:text-gray-400"}>
        <span className="text-left">{isZh ? "阈值" : "Threshold"}</span>
        <span>Flash</span>
        <span>hy4</span>
        <span>{isZh ? "答对" : "Correct"}</span>
        <span>{isZh ? "费用/元" : "CNY"}</span>
      </div>
      {choices.map((row) => (
        <button
          key={row.threshold}
          type="button"
          aria-pressed={sample === row}
          onClick={() => setSample(row)}
          aria-label={
            isZh
              ? `阈值 ${thresholdText(row.threshold)}，Flash 回答 ${200 - row.hy4} 题，hy4 回答 ${row.hy4} 题，答对 ${row.correct} 题，费用 ${row.cost.toFixed(2)} 元`
              : `Threshold ${thresholdText(row.threshold)}, Flash answered ${200 - row.hy4}, hy4 answered ${row.hy4}, ${row.correct} correct, CNY ${row.cost.toFixed(2)}`
          }
          className={
            columns +
            " cursor-pointer rounded-md py-2.5 hover:bg-gray-100 focus-visible:outline-brand-500 aria-pressed:bg-brand-600 aria-pressed:font-semibold aria-pressed:text-white dark:hover:bg-gray-800 dark:aria-pressed:bg-brand-300 dark:aria-pressed:text-gray-950"
          }
        >
          <span className="text-left">{thresholdText(row.threshold)}</span>
          <span>{200 - row.hy4}</span>
          <span>{row.hy4}</span>
          <span>{row.correct}</span>
          <span>{row.cost.toFixed(2)}</span>
        </button>
      ))}
      <div aria-live="polite" className="mx-2 mt-2 text-center text-xs sm:text-sm">
        {sample === selected
          ? isZh
            ? "至少答对 170 题时，费用最低"
            : "Lowest cost with at least 170 correct"
          : sample.correct < defaultTarget
            ? isZh
              ? `还差 ${defaultTarget - sample.correct} 题达标`
              : `${defaultTarget - sample.correct} below target`
            : isZh
              ? "已达标，费用高于最低方案"
              : "Meets the target at a higher cost"}
      </div>
    </div>
  );
}

function Readout({ row, total }: { row: Point; total: number }) {
  const isZh = S === zh;
  const flash = total - row.hy4;
  const cost = costText(row.cost);
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <span className="text-xs text-gray-600 dark:text-gray-400">
          {total === 200 ? (isZh ? "验证集" : "Validation") : isZh ? "测试集" : "Test"}
        </span>
        <span className="font-semibold">{isZh ? `${cost} 元` : `CNY ${cost}`}</span>
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
        <span className="text-xl font-semibold">{((100 * row.correct) / total).toFixed(1)}%</span>
        <span className="text-xs">
          ({row.correct}/{total})
        </span>
      </div>
      <div className="my-2 flex h-2 overflow-hidden rounded-sm bg-gray-200 dark:bg-gray-700">
        <div
          className="bg-brand-500 dark:bg-brand-300"
          style={{ width: `${(flash / total) * 100}%` }}
        />
      </div>
      <div className="flex flex-wrap justify-between gap-x-1 text-xs">
        <span className="text-brand-700 dark:text-brand-300">hy4-flash {flash}</span>
        <span className="text-gray-600 dark:text-gray-400">hy4 {row.hy4}</span>
      </div>
    </div>
  );
}

// One percentage point corresponds to two questions on the 200-question validation set.
const presets = [
  { count: highest, zh: "准确率最高", en: "Best accuracy", shortZh: "最高分", shortEn: "Best" },
  { count: baseline, zh: "准确率不降", en: "No drop" },
  { count: defaultTarget, zh: "最多降 1 个百分点", en: "Allow 1 pt drop" },
  { count: baseline - 6, zh: "最多降 3 个百分点", en: "Allow 3 pt drop" },
  { count: cheapest, zh: "费用最低", en: "Lowest cost", shortZh: "最低费", shortEn: "Min cost" },
].map((goal) => {
  const test = replay[bestThresholdIndex(goal.count)]!;
  const savings = (100 * (1 - test.cost / replay[0]!.cost)).toFixed(1) + "%";
  return { ...goal, test, savings };
});

function ThresholdComparison({
  selectedTarget,
  onSelect,
}: {
  selectedTarget: number | null;
  onSelect: (count: number) => void;
}) {
  const isZh = S === zh;
  const columns =
    "grid w-full grid-cols-[1.25fr_1.25fr_0.9fr_1fr_0.85fr] items-center gap-x-1 px-1 text-right sm:grid-cols-[1.55fr_1fr_1.35fr_0.8fr_0.8fr] sm:px-3";
  return (
    <div className="text-xs sm:text-sm">
      <div className={columns + " pb-2 text-gray-600 dark:text-gray-400"}>
        <span className="text-left">{isZh ? "验证要求" : "Val. goal"}</span>
        <span>{isZh ? "分流阈值" : "Threshold"}</span>
        <span>
          <span className="hidden sm:inline">{isZh ? "测试集答对" : "Test correct"}</span>
          <span className="sm:hidden">{isZh ? "答对" : "Test"}</span>
        </span>
        <span>{isZh ? "费用/元" : "CNY"}</span>
        <span>{isZh ? "节省率" : "Saved"}</span>
      </div>
      {presets.map((goal) => {
        const { count, test, savings } = goal;
        const label = isZh ? goal.zh : goal.en;
        const compact = (isZh ? goal.shortZh : goal.shortEn) ?? `≥${count / 2}%`;
        return (
          <button
            type="button"
            key={count}
            aria-pressed={selectedTarget === count}
            onClick={() => onSelect(count)}
            aria-label={
              isZh
                ? `${label}，验证集答对 ${count} 题，阈值 ${test.threshold}，测试集答对 ${test.correct} 题，费用 ${costText(test.cost)} 元，节省 ${savings}`
                : `${label}, ${count} correct on validation, threshold ${test.threshold}, ${test.correct} correct on test, CNY ${costText(test.cost)}, ${savings} saved`
            }
            className={
              columns +
              " cursor-pointer rounded-md py-2.5 hover:bg-gray-100 focus-visible:outline-brand-500 aria-pressed:bg-brand-600 aria-pressed:font-semibold aria-pressed:text-white dark:hover:bg-gray-800 dark:aria-pressed:bg-brand-300 dark:aria-pressed:text-gray-950"
            }
          >
            <span className="text-left">
              <span className="hidden sm:inline">{label}</span>
              <span className="sm:hidden">{compact}</span>
            </span>
            <span>{test.threshold}</span>
            <span>
              {test.correct}
              <span className="hidden sm:inline"> ({(test.correct / 3).toFixed(1)}%)</span>
            </span>
            <span>{costText(test.cost)}</span>
            <span>{savings}</span>
          </button>
        );
      })}
    </div>
  );
}

export function RouterLabThreshold() {
  const isZh = S === zh;
  const { ref, active } = useVisibleActivity<HTMLDivElement>();
  const reduced = usePrefersReducedMotion();
  const [target, setTarget] = useState(defaultTarget);
  const [index, setIndex] = useState(() => bestThresholdIndex(defaultTarget));
  const [mode, setMode] = useState<"idle" | "playing" | "paused">("idle");
  const playing = mode === "playing";
  const best = bestThresholdIndex(target);
  const sample = sweep[index]!;
  const threshold = thresholdText(sample.threshold);
  const shortfall = target - sample.correct;

  function chooseTarget(count: number) {
    setMode("idle");
    setTarget(count);
    setIndex(bestThresholdIndex(count));
  }

  useEffect(() => {
    if (!playing || !active) return;
    const timer = window.setTimeout(
      () => {
        setIndex(index + 1);
        if (index + 1 === last) setMode("idle");
      },
      index === best || index === 0 ? 1000 : reduced ? 300 : 85,
    );
    return () => window.clearTimeout(timer);
  }, [playing, active, index, best, reduced]);

  return (
    <div
      ref={ref}
      className="mx-auto max-w-[600px] rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-900 tabular-nums sm:p-5 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100"
    >
      <ThresholdComparison
        selectedTarget={index === best ? target : null}
        onSelect={chooseTarget}
      />
      <label className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-gray-200 pt-3 dark:border-gray-800">
        <span>
          {isZh ? "验证集至少答对" : "Minimum correct on validation"} <b>{target}/200</b>
        </span>
        <input
          type="range"
          className="h-6 w-28 grow cursor-pointer accent-brand-600 dark:accent-brand-300"
          min={cheapest}
          max={highest}
          value={target}
          onChange={(e) => chooseTarget(e.currentTarget.valueAsNumber)}
        />
      </label>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-1 text-xs">
        <button
          type="button"
          onClick={() => chooseTarget(target)}
          className="cursor-pointer text-brand-700 underline underline-offset-2 dark:text-brand-300"
        >
          {isZh ? "选用最低费用阈值" : "Use cheapest qualifying threshold"}{" "}
          {thresholdText(sweep[best]!.threshold)}
        </button>
        <span
          className={
            shortfall > 0
              ? "text-amber-700 dark:text-amber-400"
              : "text-emerald-700 dark:text-emerald-400"
          }
        >
          {shortfall > 0
            ? isZh
              ? `还差 ${shortfall} 题`
              : `${shortfall} below target`
            : isZh
              ? "已达标"
              : "Target met"}
        </span>
      </div>
      <div className="my-4">
        <ValidationSweep sample={sample} target={target} />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <SitePlaybackButton
          paused={!playing}
          labels={{
            play: mode === "paused" ? (isZh ? "继续" : "Resume") : isZh ? "播放" : "Play",
            pause: isZh ? "暂停" : "Pause",
          }}
          onPausedChange={(paused) => {
            if (!paused && mode !== "paused") setIndex(0);
            setMode(paused ? "paused" : "playing");
          }}
        />
        <label className="flex grow items-center gap-2 text-xs">
          <input
            type="range"
            min="0"
            max={last}
            value={index}
            aria-label={isZh ? "浏览候选阈值" : "Browse candidate thresholds"}
            aria-valuetext={threshold}
            className="h-6 w-14 grow cursor-pointer accent-brand-600 dark:accent-brand-300"
            onChange={(e) => {
              setIndex(e.currentTarget.valueAsNumber);
              setMode("idle");
            }}
          />
          <span>
            {isZh ? "阈值" : "Threshold"}{" "}
            <b className="inline-block w-[8ch] text-right">{threshold}</b>
          </span>
        </label>
      </div>
      <div
        className="mt-4 grid grid-cols-2 gap-4 border-t border-gray-200 pt-3 sm:gap-9 dark:border-gray-800"
        aria-live={playing ? "off" : "polite"}
        aria-atomic="true"
      >
        <Readout row={sample} total={200} />
        <Readout row={replay[index]!} total={300} />
      </div>
    </div>
  );
}
