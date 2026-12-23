/**
 * What the cost center's four charts share on the kit's Chart (Recharts plus the kit's parts):
 * the empty line, the right-hand rate axis, the axis-break marks, the rate lines and the legend.
 *
 * - A **rate line** (a requests chart's success rates, the Token chart's cache hit rate) is drawn
 *   only where there is a rate. Every rate is a point; neighbouring points are joined by a stroke,
 *   and a bucket with nothing to rate (or an axis break) leaves the line open: `rateRuns` cuts the
 *   rates into runs, and each run is one Recharts `Line` over its own data key, so Recharts never
 *   joins two runs. A run of one draws as its point alone.
 * - An **axis break** (compactSeries dropped an empty interval there) is a dashed hairline at the
 *   end of the bucket before the gap.
 * - The **tooltip** and **legend** are the kit's `ChartTooltipContent` and `ChartLegendContent`:
 *   `TooltipItem` is the row a tooltip's `formatter` returns, and `dashIcon` the legend icon of a
 *   rate line.
 */
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Line, ReferenceLine, YAxis } from "recharts";
import {
  Empty as KitEmpty,
  EmptyDescription,
  cn,
  useSwapAnimation,
} from "@prismshadow/penguin-kit";

import { S, formatPercent, rateRuns } from "@prismshadow/penguin-web/internal";

/** Empty state for a chart card (defaults to "no usage records yet"; the errors panel passes its own copy). */
export function Empty({ text }: { text?: string }) {
  return (
    <KitEmpty className="py-6">
      <EmptyDescription>{text ?? S.usage.empty}</EmptyDescription>
    </KitEmpty>
  );
}

/** The id of the right-hand 0–100% axis every rate line is drawn against. */
export const RATE_AXIS = "rate";

/** The right-hand 0–100% axis of a chart that carries a rate. */
export function rateAxis() {
  return (
    <YAxis
      yAxisId={RATE_AXIS}
      orientation="right"
      domain={[0, 100]}
      ticks={[0, 50, 100]}
      tickFormatter={(v: number) => `${v}%`}
      tickLine={false}
      axisLine={false}
      // Room for "100%" whole at the widest tick face, so the svg's edge never cuts its percent sign.
      width={44}
    />
  );
}

/** A measured zero prints 0%; an unavailable ratio prints a dash. */
export function formatRate(v: number | null | undefined): string {
  return formatPercent(v == null ? null : v / 100);
}

/** One rate line's data keys and how each run draws, for a chart's data rows and its `Line`s. */
export interface RateRuns {
  /** The data key of each run, in order. */
  keys: string[];
  /** The bucket indices of each run (a run of one is a lone point). */
  runs: number[][];
}

/**
 * Cut `rates` into runs (rateRuns) and write each run's values into `rows` under its own key
 * (`<prefix>:<run>`), null outside the run — so a `Line` per key joins only that run's points.
 */
export function writeRateRuns(
  rows: Record<string, unknown>[],
  prefix: string,
  rates: readonly (number | null)[],
  breaks: readonly number[] | undefined,
): RateRuns {
  const runs = rateRuns(rates, breaks);
  const keys = runs.map((_, r) => `${prefix}:${r}`);
  runs.forEach((run, r) => {
    for (const row of rows) row[keys[r]!] = null;
    for (const i of run) rows[i]![keys[r]!] = rates[i];
  });
  return { keys, runs };
}

/** The radius of a rate line's point: every measured rate has one, joined or alone. */
const RATE_POINT_R = 2;

/**
 * The `Line`s of one rate series: a stroke per run with a point on each rate, a lone rate as its
 * point alone. `className` marks
 * the layer (`usage-rate-run`, `usage-rate-point`) so a test can tell the two apart.
 */
export function rateLines({
  runs,
  color,
  dash,
  opacity = 1,
  name,
}: {
  runs: RateRuns;
  color: string;
  dash: string;
  opacity?: number;
  /** The series' name in the tooltip payload. */
  name: string;
}) {
  return runs.keys.map((key, r) => {
    const lone = runs.runs[r]!.length === 1;
    return (
      <Line
        key={key}
        yAxisId={RATE_AXIS}
        dataKey={key}
        name={name}
        type="linear"
        connectNulls={false}
        isAnimationActive={false}
        stroke={color}
        strokeWidth={1.5}
        strokeDasharray={dash}
        strokeOpacity={lone ? 0 : opacity}
        className={lone ? "usage-rate-point" : "usage-rate-run"}
        // A point on every measured rate, in a run or alone: on every chart a dot means "a rate
        // was measured in this bucket", never "something happened here".
        dot={{ r: RATE_POINT_R, fill: color, stroke: color, strokeWidth: 0, fillOpacity: opacity }}
        activeDot={{
          r: 3,
          fill: color,
          stroke: "var(--background)",
          strokeWidth: 1,
          fillOpacity: opacity,
          strokeOpacity: opacity,
        }}
        legendType="none"
        // The tooltip names the rate beside its series' own row; a run has no row of its own.
        tooltipType="none"
      />
    );
  });
}

/**
 * Esc closes the bubble the arrow keys opened: Recharts walks buckets from the keyboard but has
 * no key to put the bubble away, and it hides the bubble when the chart loses focus.
 */
export function closeOnEscape(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "Escape") return;
  event.preventDefault();
  const target = event.target;
  if (target instanceof SVGElement || target instanceof HTMLElement) target.blur();
}

/** Dashed hairlines where the axis skipped an empty interval: at the end of the bucket before it. */
export function axisBreaks(buckets: readonly string[], breaks: readonly number[] | undefined) {
  return (breaks ?? [])
    .filter((i) => buckets[i] !== undefined)
    .map((i) => (
      <ReferenceLine
        key={`break-${i}`}
        x={buckets[i]}
        position="end"
        stroke="var(--border)"
        strokeDasharray="2 3"
        ifOverflow="extendDomain"
      />
    ));
}

/** A tooltip or legend swatch: a square for bars and areas, a short dash for a rate line. */
export function Swatch({ color, dash = false }: { color: string; dash?: boolean }) {
  // Two drawn dashes, as the line itself is dashed: a short dashed border broke into three ticks
  // that read as typed hyphens. Spans, not an svg: the chart's own svg stays the only one in it.
  return dash ? (
    <span aria-hidden data-swatch="dash" className="inline-flex shrink-0 items-center gap-1">
      <span className="h-0.5 w-2 rounded-full" style={{ backgroundColor: color }} />
      <span className="h-0.5 w-2 rounded-full" style={{ backgroundColor: color }} />
    </span>
  ) : (
    <span
      aria-hidden
      className="inline-block size-2.5 shrink-0 rounded-[2px]"
      style={{ backgroundColor: color }}
    />
  );
}

/**
 * The legend icon of a rate line, for a `ChartConfig` entry: `ChartLegendContent` draws a config
 * entry's `icon` in place of its square, and a line on the right-hand axis reads as a dash.
 */
export function dashIcon(color: string) {
  return function DashIcon() {
    return <Swatch color={color} dash />;
  };
}

/**
 * One row of a usage chart's tooltip, returned from `ChartTooltipContent`'s `formatter`: the
 * swatch, the series' name, and its figures (requests and rate, or one amount) at the end.
 */
export function TooltipItem({
  color,
  dash = false,
  label,
  values,
  strong = false,
}: {
  color?: string;
  dash?: boolean;
  label: ReactNode;
  values: string[];
  strong?: boolean;
}) {
  return (
    <div className="flex w-full items-center gap-2">
      {color !== undefined ? (
        <Swatch color={color} dash={dash} />
      ) : (
        <span aria-hidden className="inline-block size-2.5 shrink-0" />
      )}
      <div className="flex flex-1 items-center justify-between gap-4 leading-none">
        <span
          className={cn(
            "max-w-40 truncate leading-tight",
            strong ? "font-medium text-foreground" : "text-muted-foreground",
          )}
        >
          {label}
        </span>
        <span className="font-medium text-foreground tabular-nums">{values.join(" · ")}</span>
      </div>
    </div>
  );
}

/** A kit spring (`effects-fast`, `effects-default`) as Web Animations timing, read from the theme. */
function springTiming(
  spring: "effects-fast" | "effects-default" | "spatial-default" | "spatial-slow",
): {
  duration: number;
  easing: string;
} {
  const root = getComputedStyle(document.documentElement);
  const raw = root.getPropertyValue(`--duration-spring-${spring}`).trim();
  const value = parseFloat(raw);
  const duration = Number.isFinite(value) ? (raw.endsWith("ms") ? value : value * 1000) : 0;
  return {
    duration,
    easing: root.getPropertyValue(`--ease-spring-${spring}`).trim() || "ease-out",
  };
}

/**
 * Holds a chart at its width while the space around it animates (the sidebar folding, full screen
 * opening) and redraws it once, when the width has settled (DESIGN.md §Motion: charts render
 * settled). Recharts would otherwise rebuild every axis tick on every frame of that motion. The
 * width counts as settled once it has not changed for one effects.fast; while it lags, the
 * overflow is clipped. As the sidebar folds, the box is given its final width at once
 * (packages/web/src/web-app/fold-carry.ts, by `data-settled-width`) while the card around it grows
 * or shrinks with the edge.
 *
 * The redraw is a cross-fade, never a fade through empty: a snapshot of the drawn chart (a clone of
 * its DOM) covers it while the chart redraws underneath at opacity 0, and once the new chart is
 * drawn the snapshot fades out on effects.fast as the chart fades in on effects.default
 * (effects.fast under reduced motion). The main-thread work of the redraw then happens behind a
 * picture of the old chart instead of a blank card. The first measure draws at once: nothing
 * animates on load.
 */
export function SettledWidth({ children }: { children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  /** The snapshot covering a redraw in progress, and the width that redraw is for. */
  const cover = useRef<{ snap: HTMLElement; target: number } | null>(null);
  /** Clears the clip once nothing lags or covers the chart (the measure loop sets it). */
  const unclip = useRef<() => void>(() => {});
  const running = useRef<Animation[]>([]);
  /**
   * Holds the chart hidden under the snapshot while it redraws, as an animation rather than a style
   * write, renewed until the redraw is drawn: the box fades back from where it was held.
   */
  const hide = useCallback((box: HTMLElement) => {
    const hold = box.animate(
      { opacity: [0, 0] },
      { ...springTiming("spatial-slow"), fill: "forwards" },
    );
    running.current.push(hold);
    hold.finished.then(
      () => {
        if (cover.current) hide(box);
      },
      () => {},
    );
  }, []);

  useLayoutEffect(() => {
    const el = outer.current;
    const box = inner.current;
    if (!el || !box) return;
    let shown = Math.round(el.getBoundingClientRect().width);
    let target = shown;
    let quiet: number | undefined;
    let alive = true;
    setWidth(shown);
    unclip.current = () => {
      if (alive && target === shown && !cover.current) el.style.overflowX = "";
    };
    const redraw = () => {
      shown = target;
      setWidth(target);
    };
    const settle = () => {
      quiet = undefined;
      if (target === shown) return unclip.current();
      // A redraw already under way takes the new width; its snapshot stays until that one is drawn.
      if (cover.current) {
        cover.current.target = target;
        return redraw();
      }
      if (!springTiming("effects-fast").duration || typeof box.animate !== "function") {
        redraw();
        return unclip.current();
      }
      for (const a of running.current) a.cancel();
      running.current = [];
      const snap = box.cloneNode(true) as HTMLElement;
      snap.setAttribute("aria-hidden", "true");
      snap.inert = true;
      Object.assign(snap.style, {
        position: "absolute",
        top: "0",
        left: "0",
        width: `${shown}px`,
        pointerEvents: "none",
      });
      el.append(snap);
      cover.current = { snap, target };
      hide(box);
      redraw();
    };
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      target = Math.round(entry.contentRect.width);
      if (target !== shown) el.style.overflowX = "clip";
      if (quiet !== undefined) window.clearTimeout(quiet);
      quiet = window.setTimeout(settle, springTiming("effects-fast").duration);
    });
    observer.observe(el);
    return () => {
      alive = false;
      observer.disconnect();
      if (quiet !== undefined) window.clearTimeout(quiet);
      for (const a of running.current) a.cancel();
      cover.current?.snap.remove();
      cover.current = null;
    };
  }, [hide]);

  // Once the chart has drawn at the new width (Recharts' own container measures a frame or two after
  // the width commits), the snapshot gives way to it.
  useLayoutEffect(() => {
    const box = inner.current;
    if (!cover.current || !box || width === null) return;
    let frame = 0;
    let tries = 0;
    let drawnAt = -1;
    const drawn = () => {
      const svg = box.querySelector("svg.recharts-surface");
      return !svg || Math.round(svg.getBoundingClientRect().width) === Math.round(width);
    };
    const swap = () => {
      const c = cover.current;
      if (!c || c.target !== width) return;
      cover.current = null;
      for (const a of running.current) a.cancel();
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
      const out = c.snap.animate(
        { opacity: [1, 0] },
        { ...springTiming("effects-fast"), fill: "forwards" },
      );
      const back = box.animate(
        { opacity: [0, 1] },
        springTiming(reduce ? "effects-fast" : "effects-default"),
      );
      running.current = [out, back];
      const done = () => {
        c.snap.remove();
        unclip.current();
      };
      out.finished.then(done, done);
    };
    const wait = () => {
      // One frame after the new chart is first seen drawn, so the swap starts on a painted chart.
      if (drawnAt < 0 && drawn()) drawnAt = tries;
      if ((drawnAt >= 0 && tries > drawnAt) || tries > 30) return swap();
      tries++;
      frame = requestAnimationFrame(wait);
    };
    frame = requestAnimationFrame(wait);
    return () => cancelAnimationFrame(frame);
  }, [width]);

  return (
    <div ref={outer} data-settled-width className="relative w-full min-w-0">
      <div ref={inner} style={width === null ? undefined : { width }}>
        {children}
      </div>
    </div>
  );
}

/**
 * Follows its content's height with a spring when the content reflows in place (a stat's
 * description wrapping onto one line as the page widens under a sidebar fold), so what sits below
 * glides instead of jumping a line's height in one frame. The first measure is taken as is: nothing
 * animates on load. Under reduced motion the height changes at once (ML7: nothing travels). Content
 * swapped for other content (`swapKey`) fades in, the height following it.
 */
export function SettledHeight({
  children,
  swapKey,
}: {
  children: ReactNode;
  /** Changes when the content is swapped for other content (a skeleton for its data): it fades in. */
  swapKey?: unknown;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useSwapAnimation(inner, swapKey);

  useLayoutEffect(() => {
    const el = outer.current;
    const content = inner.current;
    if (!el || !content) return;
    let last = content.getBoundingClientRect().height;
    let tween: Animation | undefined;
    const observer = new ResizeObserver(() => {
      const next = content.getBoundingClientRect().height;
      if (Math.abs(next - last) < 0.5) return;
      // The box already follows its content, so it starts from the last height (or, mid-tween,
      // from where the running tween has it).
      const from = tween?.playState === "running" ? el.getBoundingClientRect().height : last;
      last = next;
      tween?.cancel();
      tween = undefined;
      // The sidebar's fold carries the page from where it stood: a second motion would add to that.
      if (el.closest("[data-page-folding]")) return;
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
      const t = springTiming("spatial-default");
      if (reduce || !t.duration || typeof el.animate !== "function") return;
      el.style.overflowY = "clip";
      const a = el.animate({ height: [`${from}px`, `${next}px`] }, t);
      tween = a;
      const done = () => {
        if (tween === a) el.style.overflowY = "";
      };
      a.finished.then(done, done);
    });
    observer.observe(content);
    return () => {
      observer.disconnect();
      tween?.cancel();
    };
  }, []);

  return (
    <div ref={outer}>
      <div ref={inner}>{children}</div>
    </div>
  );
}
