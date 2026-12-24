/**
 * What the cost center's four charts share on the kit's Chart (Recharts plus the kit's parts):
 * the empty line, the right-hand rate axis, the axis-break marks, the legend's parts and the width
 * that settles. The bars and lines are in chart-marks.tsx.
 *
 * - A **rate line** (a requests chart's success rates, the Token chart's cache hit rate) is drawn
 *   only where there is a rate. Every rate is a point; neighbouring points are joined by a stroke,
 *   and a bucket with nothing to rate (or an axis break) leaves the line open (`rateRuns`). A rate
 *   with no neighbour draws as its point alone.
 * - An **axis break** (compactSeries dropped an empty interval there) is a dashed hairline at the
 *   end of the bucket before the gap.
 * - The **tooltip** and **legend** are the kit's `ChartTooltipContent` and `ChartLegendContent`:
 *   `TooltipItem` is the row a tooltip's `formatter` returns, and `dashIcon` the legend icon of a
 *   rate line.
 */
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ReferenceLine, YAxis } from "recharts";
import {
  Empty as KitEmpty,
  EmptyDescription,
  cn,
  useSwapAnimation,
} from "@prismshadow/penguin-kit";

import { S, formatPercent } from "@prismshadow/penguin-web/internal";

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
      includeHidden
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

/** Redraws that wait for their turn, each with the chart it is for. */
interface Redraw {
  el: HTMLElement;
  /** Calls `done` once the chart stands there drawn. */
  draw: (done: () => void) => void;
}
let waiting: Redraw[] = [];
let looking = 0;
let drawing: Redraw | null = null;

function onScreen({ el }: Redraw): boolean {
  const { top, bottom } = el.getBoundingClientRect();
  return bottom > 0 && top < innerHeight;
}
/** The first in line begins, but not while the sidebar's slide has the frames. */
function begin(): void {
  looking = 0;
  if (drawing !== null || waiting.length === 0) return;
  if (document.querySelector("[data-page-folding]") !== null) return look();
  // The ones that are seen come first. Read before the first of them writes anything.
  waiting = [...waiting.filter(onScreen), ...waiting.filter((redraw) => !onScreen(redraw))];
  next();
}
function look(): void {
  if (looking === 0) looking = requestAnimationFrame(begin);
}
function next(): void {
  const redraw = waiting.shift();
  if (redraw === undefined) return;
  drawing = redraw;
  redraw.draw(() => {
    if (drawing !== redraw) return;
    drawing = null;
    next();
  });
}
/** Has the charts of a page drawn one after the other. The answer gives up a chart's place. */
function inTurn(redraw: Redraw): () => void {
  waiting.push(redraw);
  look();
  return () => {
    waiting = waiting.filter((other) => other !== redraw);
  };
}

/** What of a drawn chart is as wide as its plot. */
const PLOT =
  ".recharts-cartesian-grid, .recharts-reference-line, .usage-marks, .recharts-tooltip-cursor";

/**
 * Fits a drawn chart into a card that is `more` px wider: the plot is stretched, and what is written
 * around it goes along unstretched, each word with the place it names. The answer is null for a
 * chart without a plot; with 0 the chart is as it was drawn.
 */
function fitOf(box: HTMLElement): ((more: number) => void) | null {
  const svg = box.querySelector<SVGSVGElement>("svg.recharts-surface");
  const line = svg?.querySelector(".recharts-cartesian-grid-horizontal line");
  if (!svg || !line) return null;
  const at = (el: Element, name: string) => Number(el.getAttribute(name));
  const [start, end] = [at(line, "x1"), at(line, "x2")];
  if (!(end > start)) return null;
  const all = (what: string) => [...svg.querySelectorAll<SVGElement>(what)];
  const plot = all(PLOT);
  const place = (el: Element) => at(el.querySelector("text") ?? el, "x");
  // Groups, not the words in them: a moved text is laid out anew. The axis on the left stays, the one
  // on the right goes the whole way as one.
  const words = [
    ...all(".recharts-xAxis-tick-labels > g").map((el) => ({
      el,
      share: (place(el) - start) / (end - start),
    })),
    ...all(".recharts-yAxis-tick-labels")
      .filter((axis) => place(axis) > end)
      .map((el) => ({ el, share: 1 })),
  ];
  const legend = box.querySelector<HTMLElement>(".recharts-legend-wrapper");
  const room = parseFloat(legend?.style.width ?? "");
  return (more) => {
    const wide = 1 + more / (end - start);
    const still = more === 0;
    svg.style.overflow = still ? "" : "visible";
    for (const el of plot)
      el.style.transform = still ? "" : `translateX(${start * (1 - wide)}px) scaleX(${wide})`;
    for (const { el, share } of words)
      el.style.transform = still ? "" : `translateX(${more * share}px)`;
    // Text, which wraps as it does in the chart drawn anew.
    if (legend !== null && room > 0) legend.style.width = `${room + more}px`;
  };
}

/**
 * Has a chart follow its card's width while that is on its way (a sidebar fold, a dock drag, a window
 * resize), and draws it for the new width once. Recharts would otherwise rebuild every axis tick on
 * every frame of that motion. Meanwhile the drawn chart is fitted into its card (`fitOf`), so it
 * neither leaves a strip free nor is cut. The width counts as settled once it has not changed for
 * one effects.fast, or once the sidebar's slide is over; then a page's charts are drawn one after
 * the other, the ones on screen first.
 *
 * A picture of the fitted chart (a clone of its DOM) covers the redraw, which takes a few frames.
 * Then the one fades into the other on effects.fast: what is in the same place in both does not
 * change on the way. The first measure draws at once: nothing animates on load.
 */
export function SettledWidth({ children }: { children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  /** The picture covering a redraw in progress, and what shows the chart instead of it. */
  const cover = useRef<{ snap: HTMLElement; swap: () => void } | null>(null);

  useLayoutEffect(() => {
    const el = outer.current;
    const box = inner.current;
    const card = el?.parentElement;
    if (!el || !box || !card) return;
    let shown = Math.round(el.getBoundingClientRect().width);
    let target = shown;
    let quiet: number | undefined;
    let leave: (() => void) | undefined;
    let ready = () => {};
    let fit: ReturnType<typeof fitOf> | undefined;
    let fast: ReturnType<typeof springTiming> | undefined;
    let fading: Animation[] = [];
    setWidth(shown);
    const follow = () => {
      if (cover.current !== null) return;
      if (fit === undefined) {
        if (target === shown) return;
        fit = fitOf(box);
      }
      if (fit !== null) fit(target - shown);
      else el.style.overflowX = target === shown ? "" : "clip";
      if (target === shown) fit = undefined;
    };
    const take = () => {
      shown = target;
      setWidth(shown);
    };
    const draw = (done: () => void) => {
      leave = undefined;
      if (target === shown) return done();
      if (!fast?.duration || typeof box.animate !== "function") {
        fit?.(0);
        fit = undefined;
        el.style.overflowX = "";
        take();
        return done();
      }
      ready = done;
      for (const fade of fading) fade.finish();
      const snap = box.cloneNode(true) as HTMLElement;
      snap.setAttribute("aria-hidden", "true");
      snap.inert = true;
      Object.assign(snap.style, {
        position: "absolute",
        top: "0",
        left: "0",
        pointerEvents: "none",
      });
      el.append(snap);
      box.style.opacity = "0";
      fit?.(0);
      fit = undefined;
      const swap = () => {
        cover.current = null;
        box.style.opacity = "";
        el.style.overflowX = "";
        // One goes as the other comes, and what they show is added up: where both show the same
        // it stays as it is, a translucent area too.
        el.style.isolation = "isolate";
        snap.style.mixBlendMode = "plus-lighter";
        const out = snap.animate({ opacity: [1, 0] }, { ...fast!, fill: "forwards" });
        fading = [out, box.animate({ opacity: [0, 1] }, fast)];
        const gone = () => {
          snap.remove();
          if (cover.current === null) el.style.isolation = "";
        };
        out.finished.then(gone, gone);
        // The card may have gone on meanwhile.
        follow();
        done();
      };
      cover.current = { snap, swap };
      take();
    };
    const queue = () => {
      quiet = undefined;
      leave ??= inTurn({ el, draw });
    };
    // The card's room, not the box's own width: the sidebar's fold gives the box its final one at
    // once (packages/web/src/web-app/fold-carry.ts, by `data-settled-width`).
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      const room = Math.round(entry.contentRect.width);
      if (room === target) return;
      // Read at the start of a motion, before anything is written.
      if (target === shown) fast = springTiming("effects-fast");
      target = room;
      follow();
      window.clearTimeout(quiet);
      if (el.closest("[data-page-folding]") !== null) queue();
      else quiet = window.setTimeout(queue, fast?.duration);
    });
    observer.observe(card);
    return () => {
      observer.disconnect();
      window.clearTimeout(quiet);
      leave?.();
      for (const fade of fading) fade.cancel();
      cover.current?.snap.remove();
      cover.current = null;
      box.style.opacity = "";
      ready();
    };
  }, []);

  // Once the chart has drawn at the new width (Recharts' own container measures a frame or two after
  // the width commits), its picture gives way to it.
  useLayoutEffect(() => {
    const box = inner.current;
    if (!cover.current || !box || width === null) return;
    let frame = 0;
    let tries = 0;
    let drawnAt = -1;
    const drawn = () => {
      const svg = box.querySelector("svg.recharts-surface");
      return !svg || Math.round(svg.getBoundingClientRect().width) === width;
    };
    const wait = () => {
      // One frame after the new chart is first seen drawn, so the swap starts on a painted chart.
      if (drawnAt < 0 && drawn()) drawnAt = tries;
      if ((drawnAt >= 0 && tries > drawnAt) || tries > 30) return cover.current?.swap();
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
