import { useId, useState, useEffect, useRef, type PointerEvent } from "react";
import {
  colors,
  delta,
  last,
  names,
  percent,
  previous,
  r22,
  rounds,
  Switch,
  totals,
  txt,
  type Round,
} from "./common";
import { useReplay } from "./replay";

type Metric = "passes" | "points" | "pairs" | "gap" | "error" | "gain";
export function value(metric: Metric, i: number, k: number): number {
  const r = rounds[i]!;
  if (metric === "gap") return value("passes", i, 0) - value("passes", i, 2);
  if (metric === "error") return 100 - value("passes", i, k);
  if (metric === "gain") return r.passes[k]! - previous(i).passes[k]!;
  return (100 * r[metric][k]!) / totals[metric][k]!;
}
const limits = {
  passes: [0, 60, 10],
  points: [0, 70, 10],
  pairs: [0, 50, 10],
  gap: [-5, 25, 5],
  error: [0, 100, 20],
  gain: [0, 12, 2],
} as const;
const metrics: Metric[] = ["passes", "points", "pairs"];
const comparison: Metric[] = ["gap", "error", "gain"];
const seriesFor = (m: Metric) =>
  m === "gap" ? [0] : m === "error" || m === "gain" ? [0, 2] : [0, 1, 2];
function format(m: Metric, v: number) {
  if (m === "gain") return delta(v);
  if (m === "gap") return v.toFixed(1) + txt(" 个百分点", " pp");
  return percent(v);
}
function count(r: Round, m: Metric, k: number) {
  if (m === "passes" || m === "points" || m === "pairs") return r[m][k] + " / " + totals[m][k];
  if (m === "error") return totals.passes[k]! - r.passes[k]! + " / " + totals.passes[k];
  if (m === "gap") return percent(r.passes[0]! / 2.4) + " − " + percent((100 * r.passes[2]!) / 96);
  return r.passes[k] + " / " + totals.passes[k];
}

export function Curves({ compare = false }: { compare?: boolean }) {
  const { ref, index, select, playback, marks, info, running } = useReplay(
    compare ? "compare" : "scores",
    compare ? last : r22,
  );
  const [tab, setTab] = useState(0);
  const [byRound, setByRound] = useState(false);
  const [hidden, setHidden] = useState<number[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const [width, setWidth] = useState(660);
  const plot = useRef<SVGSVGElement>(null);
  const gradient = useId();
  useEffect(() => {
    const svg = plot.current;
    if (!svg || typeof ResizeObserver === "undefined") return;
    const resize = new ResizeObserver(() => setWidth(Math.max(220, Math.round(svg.clientWidth))));
    resize.observe(svg);
    return () => resize.disconnect();
  }, []);
  const m = (compare ? comparison : metrics)[tab]!;
  useEffect(() => setHover(null), [running, index]);
  const seen = running ? index : (hover ?? index);
  const date = rounds[seen]!;
  const tabs = compare
    ? [txt("通过率差距", "Gap"), txt("错误率", "Error"), txt("单轮新增", "New passes")]
    : [
        txt("整题通过率", "Pass rate"),
        txt("得分点命中率", "Keypoints"),
        txt("两问均通过", "Strict pairs"),
      ];
  const all = seriesFor(m);
  const shown = all.filter((k) => !hidden.includes(k));
  const left = m === "gain" ? 25 : 40,
    right = width - 16,
    top = 30,
    bottom = width < 460 ? 227 : 270;
  const [low, high, step] = limits[m];
  const x = (i: number) =>
    left + (right - left) * (byRound ? i / last : rounds[i]!.requests / rounds[last]!.requests);
  const y = (v: number) => bottom - ((bottom - top) * (v - low)) / (high - low);
  const ticks = width < 455 ? [0, 8, r22, last] : [0, 5, 12, r22, 27, last];
  const ticksY = Array.from({ length: 1 + (high - low) / step }, (_, i) => low + i * step);
  const points = (k: number, end = last) =>
    rounds
      .slice(0, end + 1)
      .map((_, i) => x(i) + "," + y(value(m, i, k)))
      .join(" ");
  const pick = (ev: PointerEvent<SVGSVGElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    const pos = ((ev.clientX - rect.left) * width) / rect.width;
    return rounds.reduce(
      (best, _, i) => (Math.abs(pos - x(i)) < Math.abs(pos - x(best)) ? i : best),
      0,
    );
  };
  function legend(k: number) {
    const off = hidden.includes(k);
    return (
      <button
        key={k}
        type="button"
        className="rs-legend"
        aria-pressed={!off}
        disabled={all.length === 1 || (!off && shown.length === 1)}
        onClick={() => setHidden(off ? hidden.filter((t) => t !== k) : [...hidden, k])}
      >
        <span>
          <svg
            width="25"
            height="12"
            viewBox="0 0 25 12"
            aria-hidden="true"
            className="rs-sample"
            style={{ color: colors[k] }}
          >
            <path
              d="M0 6h25"
              stroke="currentColor"
              strokeWidth="2"
              strokeDasharray={k === 1 ? "5 3" : undefined}
            />
            <g transform="translate(12.5 6)" fill="currentColor">
              {k === 0 ? (
                <circle r="3.5" />
              ) : (
                <path d={k === 1 ? "M0 -4L4 3H-4Z" : "M0 -4L4 0 0 4 -4 0Z"} />
              )}
            </g>
          </svg>
          {m === "gap" ? txt("开发集 − 测试集", "Dev − Test") : names()[k]}
        </span>
        <b>{format(m, value(m, seen, k))}</b>
        <span>{count(date, m, k)}</span>
      </button>
    );
  }
  return (
    <div className="rs-curves" ref={ref}>
      <div className="rs-top">
        <Switch
          items={tabs}
          value={tab}
          select={(i) => {
            setTab(i);
            setHidden([]);
          }}
          label={txt("得分指标", "Metric")}
        />
        <div className="rs-time">
          <b>{date.id}</b>
          <span>
            {date.requests} {txt("次请求", "requests")}
          </span>
        </div>
      </div>
      <div className="rs-summary">{all.map(legend)}</div>
      <svg
        ref={plot}
        className="rs-plot"
        role="img"
        aria-label={
          tabs[tab] +
          ", " +
          date.id +
          ", " +
          shown.map((k) => format(m, value(m, seen, k))).join(", ")
        }
        viewBox={"0 0 " + width + " " + (bottom + 35)}
        onPointerMove={(e) => {
          if (e.buttons === 1) {
            select(pick(e));
            setHover(null);
          } else if (e.pointerType === "mouse") setHover(pick(e));
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setHover(null);
          select(pick(e));
        }}
        onPointerLeave={() => setHover(null)}
        onPointerCancel={() => setHover(null)}
      >
        <defs>
          <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor={colors[0]} stopOpacity=".13" />
            <stop offset="1" stopColor={colors[0]} stopOpacity=".02" />
          </linearGradient>
        </defs>
        <rect
          x={x(r22)}
          y={top}
          width={right - x(r22)}
          height={bottom - top}
          fill="var(--blue)"
          opacity=".04"
        />
        {ticksY.map((t) => (
          <g key={t}>
            <line
              x1={left}
              x2={right}
              y1={y(t)}
              y2={y(t)}
              stroke={t === 0 ? "var(--rule)" : "var(--edge)"}
            />
            <text x={left - 7} y={y(t) + 4} textAnchor="end">
              {t}
              {m === "gap" || m === "gain" ? "" : "%"}
            </text>
          </g>
        ))}
        {ticks.map((i) => (
          <text key={i} x={x(i)} y={bottom + 22} textAnchor="middle">
            {byRound ? rounds[i]!.id : rounds[i]!.requests}
          </text>
        ))}
        {m === "gap" && x(seen) - left > 110 && (
          <text x={left} y={17}>
            {txt("百分点", "Percentage points")}
          </text>
        )}
        <line
          x1={x(r22)}
          x2={x(r22)}
          y1={top - 5}
          y2={bottom}
          stroke="var(--rule)"
          strokeDasharray="4 4"
        />
        {Math.abs(x(seen) - x(r22)) > 62 && (
          <text x={x(r22)} y={17} textAnchor="middle">
            R22
          </text>
        )}
        {shown.map((k, j) => (
          <g key={k} stroke={colors[k]} fill={colors[k]}>
            {m === "gain" ? (
              rounds.map((_, i) => {
                const h = bottom - y(value(m, i, k)),
                  w = Math.max(1, (right - left) / last / (shown.length + 1));
                return (
                  <rect
                    key={i}
                    x={x(i) + (j - shown.length / 2) * w}
                    width={w - 0.4}
                    y={bottom - h}
                    height={h}
                    opacity={seen === i ? 1 : running && i > seen ? 0.15 : 0.64}
                    stroke="none"
                  />
                );
              })
            ) : (
              <>
                {m === "gap" && (
                  <polygon
                    points={
                      left +
                      "," +
                      y(0) +
                      " " +
                      points(k, running ? index : last) +
                      " " +
                      (running ? x(index) : right) +
                      "," +
                      y(0)
                    }
                    fill={"url(#" + gradient + ")"}
                    stroke="none"
                  />
                )}
                <polyline
                  strokeWidth={k === 0 ? 2.5 : 2}
                  strokeLinejoin="round"
                  fill="none"
                  strokeDasharray={k === 1 ? "6 4" : undefined}
                  opacity={running ? 0.18 : 1}
                  points={points(k)}
                />
                {running && (
                  <polyline
                    strokeWidth={2.5}
                    strokeLinejoin="round"
                    strokeDasharray={k === 1 ? "6 4" : undefined}
                    fill="none"
                    points={points(k, index)}
                  />
                )}
              </>
            )}
          </g>
        ))}
        <line
          x1={x(seen)}
          x2={x(seen)}
          y1={top - 6}
          y2={bottom}
          stroke="var(--blue)"
          opacity=".48"
        />
        {m !== "gain" &&
          shown.map((k) => (
            <g
              key={k}
              transform={"translate(" + x(seen) + " " + y(value(m, seen, k)) + ")"}
              fill={colors[k]}
              stroke="var(--paper)"
              strokeWidth={1.6}
            >
              {k === 0 ? (
                <circle r="5" />
              ) : (
                <path d={k === 1 ? "M0 -6L6 5H-6Z" : "M0 -6L6 0 0 6 -6 0Z"} />
              )}
            </g>
          ))}
        <g transform={"translate(" + Math.max(left, Math.min(right - 10, x(seen))) + " 13)"}>
          <text textAnchor="middle" y="4" style={{ fill: "var(--blue)", fontWeight: 600 }}>
            {date.id}
          </text>
        </g>
      </svg>
      <div className="rs-top rs-transport">
        {marks}
        <Switch
          items={[txt("累计请求", "Requests"), txt("轮次", "Rounds")]}
          value={+byRound}
          select={(i) => setByRound(!!i)}
          label={txt("横轴", "Horizontal axis")}
        />
      </div>
      {playback}
      {info(seen)}
    </div>
  );
}
