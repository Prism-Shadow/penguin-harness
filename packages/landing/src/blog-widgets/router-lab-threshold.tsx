import { Fragment, memo, useState, type MouseEvent } from "react";
import { S, zh } from "../lib/strings";
import sweep from "./router-lab-sweep.json";

// The validation sweep comes from results/metrics/s-lora16.val.json.
const highest = Math.max(...sweep.map((row) => row.correct));
const baseline = sweep[0]!.correct;
const defaultTarget = baseline - 2;
const thresholdText = (value: number) =>
  String(value).length <= 4 ? value.toFixed(2) : String(value);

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

// Thresholds increase from right to left as the cost falls.
const chosen = bestThresholdIndex(defaultTarget);
const peak = bestThresholdIndex(highest);
const last = sweep.length - 1;
const x = (cost: number) => 40 + 42 * cost;
const y = (correct: number) => 210 - 4.5 * (correct - 140);
const points = sweep.map(({ cost, correct }) => [x(cost), y(correct)] as const);
const line = points.join(" ");

function nearestPoint(event: MouseEvent<SVGPolylineElement>) {
  const matrix = event.currentTarget.getScreenCTM()!;
  const pos = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  let nearest = 0;
  let distance = Infinity;
  for (const [i, [cx, cy]] of points.entries()) {
    const d = (cx - pos.x) ** 2 + (cy - pos.y) ** 2;
    if (d < distance) {
      nearest = i;
      distance = d;
    }
  }
  return nearest;
}

const Curve = memo(function Curve() {
  return (
    <>
      <polyline className="fig-edge" points={line} />
      {points.map(([cx, cy], i) => (
        <circle key={i} className="fig-marker" cx={cx} cy={cy} r="1.5" />
      ))}
    </>
  );
});

export function RouterLabValidation() {
  const isZh = S === zh;
  const [index, setIndex] = useState(chosen);
  const sample = sweep[index]!;
  const [cx, cy] = points[index]!;
  const threshold = thresholdText(sample.threshold);
  const cost = isZh ? `${sample.cost.toFixed(2)} 元` : `CNY ${sample.cost.toFixed(2)}`;
  const markers = [
    { i: 0, label: isZh ? "全用 hy4" : "hy4 only", tx: 375, ty: 36 },
    { i: peak, label: isZh ? "通过率最高" : "Highest pass rate", tx: 283, ty: 19 },
    { i: chosen, label: isZh ? "选定阈值" : "Selected threshold", tx: 249, ty: 53 },
    { i: last, label: isZh ? "全用 hy4-flash" : "hy4-flash only", tx: 82, ty: 198 },
  ];
  return (
    <div className="mx-auto max-w-[600px] tabular-nums">
      <svg
        className="fig-svg select-none outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500"
        style={{ minWidth: 0 }}
        viewBox="0 0 420 250"
        role="slider"
        tabIndex={0}
        aria-label={isZh ? "按费用从低到高查看验证集结果" : "Validation results by increasing cost"}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={last - index}
        aria-valuetext={
          isZh
            ? `阈值 ${threshold}，答对 ${sample.correct} 题，费用 ${cost}`
            : `Threshold ${threshold}, ${sample.correct} correct, ${cost}`
        }
        onKeyDown={(event) => {
          switch (event.key) {
            case "ArrowLeft":
            case "ArrowDown":
              setIndex(Math.min(last, index + 1));
              break;
            case "ArrowRight":
            case "ArrowUp":
              setIndex(Math.max(0, index - 1));
              break;
            case "Home":
              setIndex(last);
              break;
            case "End":
              setIndex(0);
              break;
            default:
              return;
          }
          event.preventDefault();
        }}
      >
        <text className="fig-title" x="6" y="20">
          {isZh ? "答对题数" : "Correct answers"}
        </text>
        <text className="fig-title" x="406" y="246" textAnchor="end">
          {isZh ? "答题费（元）" : "Cost (CNY)"}
        </text>
        {[140, 150, 160, defaultTarget].map((n) => (
          <Fragment key={n}>
            <text
              className={n === defaultTarget ? "fig-num" : "fig-tick"}
              x="32"
              y={y(n) + 4}
              textAnchor="end"
            >
              {n}
            </text>
            <path
              d={`M40 ${y(n)}H400`}
              className={
                n === defaultTarget ? "stroke-brand-600 dark:stroke-brand-400" : "fig-link"
              }
              strokeDasharray="6 3"
            />
          </Fragment>
        ))}
        {[0, 2, 4, 6, 8].map((v) => (
          <text key={v} className="fig-tick" x={x(v)} y="226" textAnchor="middle">
            {v}
          </text>
        ))}
        <Curve />
        <polyline
          points={line}
          fill="none"
          stroke="transparent"
          strokeWidth="24"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="cursor-pointer"
          onClick={(event) => setIndex(nearestPoint(event))}
        />
        {markers.map(({ i, label, tx, ty }) => {
          const [px, py] = points[i]!;
          const left = i !== last;
          const end = tx + (left ? 5 : -5);
          return (
            <g
              key={i}
              className="cursor-pointer"
              data-threshold={thresholdText(sweep[i]!.threshold)}
              onClick={() => setIndex(i)}
            >
              <path
                className="fig-bracket"
                d={`M${px} ${py}L${i === 0 ? px : end + (left ? 12 : -12)} ${ty - 4}H${end}`}
              />
              <circle className="fig-s2" cx={px} cy={py} r="5" style={{ strokeWidth: 1.6 }} />
              <rect
                x={left ? tx - (i === 0 ? 65 : 133) : tx}
                y={ty - 16}
                width={i === 0 ? 65 : 133}
                height="28"
                fill="transparent"
              />
              <text
                x={tx}
                y={ty}
                textAnchor={left ? "end" : "start"}
                className="fig-num text-brand-700 dark:text-brand-300"
                style={{ fill: i === index ? "currentColor" : undefined, fontSize: 12.5 }}
              >
                {label}
              </text>
            </g>
          );
        })}
        <circle className="fig-s1 pointer-events-none" cx={cx} cy={cy} r="3.2" />
      </svg>
      <div className="mt-2 flex justify-between gap-2 border-t border-gray-200 pt-3 text-xs text-gray-600 sm:text-sm dark:border-gray-700 dark:text-gray-400">
        {[
          [isZh ? "分流阈值" : "Threshold", threshold],
          [isZh ? "答对题数" : "Correct", `${sample.correct} / 200`],
          [isZh ? "答题费用" : "Cost", cost],
        ].map(([name, value]) => (
          <div key={name} className="last:text-right">
            {name}
            <div className="mt-1 text-base font-semibold text-gray-900 sm:text-lg dark:text-gray-100">
              {value}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
