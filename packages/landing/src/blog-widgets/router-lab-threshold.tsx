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

function ValidationSweep({
  sample,
  target,
  title,
}: {
  sample: Point;
  target: number;
  title: string;
}) {
  const isZh = S === zh;
  const cx = x(sample.cost);
  const cy = y(sample.correct);
  const left = cx > 210;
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
      <text className="fig-title" x="6" y="20">
        {title}
      </text>
      <text className="fig-title" x="406" y="217" textAnchor="end">
        {isZh ? "答题费（元）" : "Cost (CNY)"}
      </text>
      {[140, 150, 160, 170]
        .filter((n) => Math.abs(n - target) >= 4)
        .map((count) => (
          <Fragment key={count}>
            <text className="fig-tick" x="32" y={y(count) + 4} textAnchor="end">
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
      <text className="fig-num" x="32" y={y(target) + 4} textAnchor="end">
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
      <path className="fig-bracket" d={`M${cx} ${cy - 7}V38h${left ? -10 : 10}`} />
      <text
        className="fig-num"
        x={cx + (left ? -14 : 14)}
        y="42"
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
const validationSize = 200;
const choices = sweep.filter(({ threshold }) =>
  [0, 0.15, selected.threshold, 0.2, 0.25].includes(threshold),
);

export function RouterLabValidation() {
  const isZh = S === zh;
  const [sample, setSample] = useState(selected);
  const flash = validationSize - sample.hy4;
  const shortfall = defaultTarget - sample.correct;
  const status = isZh
    ? shortfall > 0
      ? `还差 ${shortfall} 题达标`
      : "已达标"
    : shortfall > 0
      ? `${shortfall} below target`
      : "Target met";

  return (
    <>
      <div className="mx-auto mb-5 max-w-[600px] rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-900 tabular-nums sm:p-5 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100">
        <fieldset className="min-w-0">
          <legend className="mb-3 font-semibold">
            {isZh
              ? `为 ${validationSize} 道验证题选择分流阈值`
              : `Choose a threshold for ${validationSize} validation questions`}
          </legend>
          <div className="grid grid-cols-[1fr_1fr_1.6fr_1fr_1fr] gap-1">
            {choices.map((row) => (
              <label key={row.threshold} className="cursor-pointer">
                <input
                  className="peer sr-only"
                  type="radio"
                  name="router-lab-threshold"
                  value={thresholdText(row.threshold)}
                  checked={sample === row}
                  onChange={() => setSample(row)}
                />
                <span className="block rounded-md bg-gray-100 py-2 text-center text-xs font-medium peer-checked:bg-brand-600 peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-500 sm:text-sm dark:bg-gray-800 dark:peer-checked:bg-brand-300 dark:peer-checked:text-gray-950">
                  {thresholdText(row.threshold)}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div aria-live="polite" aria-atomic="true">
          <div className="mt-5 mb-2 flex justify-between font-medium">
            <span className="text-brand-700 dark:text-brand-300">hy4-flash ({flash})</span>
            <span className="text-gray-600 dark:text-gray-400">hy4 ({sample.hy4})</span>
          </div>
          <div className="h-3 overflow-hidden rounded-sm bg-gray-200 dark:bg-gray-800">
            <div
              className="h-full bg-brand-500 dark:bg-brand-300"
              style={{ width: `${(flash / validationSize) * 100}%` }}
            />
          </div>
          <div className="mt-4 flex items-end justify-between">
            <div>
              <div className="text-xs text-gray-600 dark:text-gray-400">
                {isZh ? "答对题数" : "Correct answers"}
              </div>
              <div className="text-xl font-semibold">
                {sample.correct} / {validationSize}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-gray-600 dark:text-gray-400">
                {isZh ? "答题费用" : "Answer cost"}
              </div>
              <div className="text-xl font-semibold">
                {isZh ? `${sample.cost.toFixed(2)} 元` : `CNY ${sample.cost.toFixed(2)}`}
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap justify-between gap-1 border-t border-gray-200 pt-3 dark:border-gray-700">
            <span>
              {isZh ? `目标答对 ${defaultTarget} 题` : `Target of ${defaultTarget} correct answers`}
            </span>
            <span
              className={
                shortfall > 0
                  ? "font-medium text-amber-700 dark:text-amber-400"
                  : "font-medium text-emerald-700 dark:text-emerald-400"
              }
            >
              {status}
            </span>
          </div>
        </div>
      </div>
      <ValidationSweep
        sample={sample}
        target={defaultTarget}
        title={isZh ? "答对题数" : "Correct answers"}
      />
    </>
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
  { count: highest, zh: "通过率最高", en: "Highest pass rate", shortZh: "最高分", shortEn: "Best" },
  { count: baseline, zh: "通过率不降", en: "No drop" },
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
          <span className="sm:hidden">{isZh ? "测试集" : "Test"}</span>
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
        <ValidationSweep
          sample={sample}
          target={target}
          title={isZh ? "验证集答对题数" : "Validation answers correct"}
        />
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
