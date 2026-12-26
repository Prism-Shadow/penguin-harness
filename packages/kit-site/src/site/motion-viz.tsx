import * as React from "react"
import { PlayIcon, RotateCcwIcon } from "lucide-react"
import { frameData, MotionGlobalConfig } from "motion/react"
import { Badge, Button, cn, Label, Segmented, SegmentedItem, Switch } from "@prismshadow/penguin-kit"

import { usePrefs } from "./prefs"

/**
 * The Motion page's views of the springs, drawn from the tokens the kit really ships: each
 * spring's `--ease-spring-<family>-<speed>` (the `linear()` curve scripts/gen-motion-tokens.mjs
 * writes into tokens.css) and its `--duration-spring-*` settle time, read from the style sheet.
 *
 *   <SpringCurves />    one chart on a time axis in ms, a family at a time, `--ease-out` for reference
 *   <SpringRace />      every spring moving (or fading) a real element, each one replayable
 *   <PlaybackSpeed />   1× or 0.25× for everything that moves on the page, demos included
 */

const FAMILIES = ["spatial", "effects", "expressive"] as const
const SPEEDS = ["fast", "default", "slow"] as const
type Family = (typeof FAMILIES)[number]
type Speed = (typeof SPEEDS)[number]

type Curve = { family: Family; speed: Speed; ms: number; points: [number, number][] }

/** `linear(0, 0.2 10%, 1)` → [[0,0],[0.1,0.2],[1,1]]: stops without a position are spread evenly. */
export function parseLinear(value: string): [number, number][] {
  const body = value.match(/linear\((.*)\)/)?.[1]
  if (!body) return []
  const stops = body.split(",").map((s) => {
    const [v, p] = s.trim().split(/\s+/)
    return { v: Number(v), p: p ? Number(p.replace("%", "")) / 100 : undefined }
  })
  if (stops[0].p === undefined) stops[0].p = 0
  if (stops[stops.length - 1].p === undefined) stops[stops.length - 1].p = 1
  for (let i = 1; i < stops.length - 1; i++) {
    if (stops[i].p !== undefined) continue
    let j = i
    while (stops[j].p === undefined) j++
    const a = stops[i - 1].p!
    const b = stops[j].p!
    for (let k = i; k < j; k++) stops[k].p = a + ((b - a) * (k - i + 1)) / (j - i + 1)
  }
  return stops.map((s) => [s.p!, s.v])
}

/** `cubic-bezier(x1, y1, x2, y2)` sampled into points of [time, value], both 0..1. */
export function sampleBezier(value: string, n = 48): [number, number][] {
  const m = value.match(/cubic-bezier\(([^)]*)\)/)
  if (!m) return []
  const [x1, y1, x2, y2] = m[1].split(",").map(Number)
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
  return Array.from({ length: n + 1 }, (_, i) => {
    const s = i / n
    return [at(x1, x2, s), at(y1, y2, s)] as [number, number]
  })
}

/** What each spring is for, shown under the chart. The expressive ones are for landing pages. */
const uses: Record<string, { en: string; zh: string }> = {
  "spatial.fast": { en: "A tab indicator, a switch thumb, a popup opening", zh: "标签页指示条、开关滑块、弹出层展开" },
  "spatial.default": { en: "Rows moving, panels opening, a dialog, a sheet", zh: "列表行移位、面板展开、对话框和侧边面板" },
  "spatial.slow": { en: "Moves across most of the screen", zh: "横跨大半个屏幕的移动" },
  "effects.fast": { en: "Fades on a press or a leave", zh: "按下或离开时的淡出" },
  "effects.default": { en: "Fades and color, a number counting", zh: "淡入淡出与颜色、数字滚动" },
  "effects.slow": { en: "A large surface fading", zh: "大面积表面的淡出" },
  "expressive.fast": { en: "A small flourish on a landing page", zh: "落地页上的小点缀" },
  "expressive.default": { en: "A card arriving on a landing page", zh: "落地页上卡片的入场" },
  "expressive.slow": { en: "A landing page’s hero arriving", zh: "落地页主视觉的入场" },
}

/** Every spring's curve and settle time, plus `--ease-out` over `--duration-state`, read from the
 *  computed tokens. */
function useCurves(): { springs: Curve[]; reference: { ms: number; points: [number, number][] } | null } {
  const [state, setState] = React.useState<ReturnType<typeof useCurves>>({ springs: [], reference: null })
  React.useEffect(() => {
    const cs = getComputedStyle(document.documentElement)
    setState({
      springs: FAMILIES.flatMap((family) =>
        SPEEDS.map((speed) => ({
          family,
          speed,
          ms: parseFloat(cs.getPropertyValue(`--duration-spring-${family}-${speed}`)) || 0,
          points: parseLinear(cs.getPropertyValue(`--ease-spring-${family}-${speed}`)),
        }))
      ),
      reference: {
        ms: parseFloat(cs.getPropertyValue("--duration-state")) || 0,
        points: sampleBezier(cs.getPropertyValue("--ease-out")),
      },
    })
  }, [])
  return state
}

const copy = {
  en: {
    family: "Spring family",
    families: { spatial: "Spatial", effects: "Effects", expressive: "Expressive" } as Record<Family, string>,
    start: "start",
    end: "end",
    play: "Play all",
    replay: (name: string) => `Replay ${name}`,
    reduce: "Reduce motion",
    speed: "Speed",
    chart: (family: string) => `The ${family.toLowerCase()} springs over time, in milliseconds`,
  },
  zh: {
    family: "弹簧类别",
    families: { spatial: "空间", effects: "效果", expressive: "表现型" } as Record<Family, string>,
    start: "起点",
    end: "终点",
    play: "全部播放",
    replay: (name: string) => `重播 ${name}`,
    reduce: "减弱动态效果",
    speed: "速度",
    chart: (family: string) => `${family}弹簧随时间的变化，单位毫秒`,
  },
}

/* ---------------------------------------------------------------------------------------------- */
/* The chart                                                                                       */
/* ---------------------------------------------------------------------------------------------- */

const L = 44 // room for the value labels
const R = 20
const T = 56 // room above the end line for the settle labels, in three rows
const B = 30 // room for the ms axis
const STEP = 100

// Darkest to lightest as the spring slows (chart-2 is the lightest of the three).
const SPEED_STROKE: Record<Speed, string> = { fast: "stroke-chart-1", default: "stroke-chart-3", slow: "stroke-chart-2" }
const SPEED_FILL: Record<Speed, string> = { fast: "fill-chart-1", default: "fill-chart-3", slow: "fill-chart-2" }
const SPEED_BG: Record<Speed, string> = { fast: "bg-chart-1", default: "bg-chart-3", slow: "bg-chart-2" }

/**
 * One chart: progress (start to end value) over time in ms, the same axis for every family, so a
 * fast spring reads as a steeper, shorter curve and an expressive one rises above the end line
 * before it settles. Each curve ends in a dot at its settle time, labelled with its speed and ms;
 * the grey dashed curve is `--ease-out` over `--duration-state`, what a press uses.
 */
export function SpringCurves({ caption }: { caption?: React.ReactNode }) {
  const { lang } = usePrefs()
  const t = copy[lang]
  const { springs, reference } = useCurves()
  const [family, setFamily] = React.useState<Family>("spatial")
  // The chart is drawn at its real width, so its 12px labels stay 12px on a phone.
  const stage = React.useRef<HTMLDivElement>(null)
  const [W, setW] = React.useState(640)
  React.useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(300, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const H = Math.round(Math.min(300, Math.max(230, W * 0.5)))
  const span = Math.max(STEP, Math.ceil(Math.max(0, ...springs.map((c) => c.ms)) / STEP) * STEP)
  const peakAll = Math.max(1.05, ...springs.flatMap((c) => c.points.map(([, v]) => v)))
  const x = (ms: number) => L + (ms / span) * (W - L - R)
  const y = (v: number) => H - B - (v / peakAll) * (H - B - T)
  const path = (points: [number, number][], ms: number) =>
    points.map(([p, v], i) => `${i ? "L" : "M"}${x(p * ms).toFixed(1)},${y(v).toFixed(1)}`).join(" ")
  const shown = springs.filter((c) => c.family === family)
  const ticks = Array.from({ length: span / STEP + 1 }, (_, i) => i * STEP)
  return (
    <figure className="my-6 flex flex-col gap-3" data-spring-curves={family}>
      <Segmented size="sm" value={family} onValueChange={(v) => setFamily(v as Family)} aria-label={t.family} className="w-fit">
        {FAMILIES.map((f) => (
          <SegmentedItem key={f} value={f}>
            {t.families[f]}
          </SegmentedItem>
        ))}
      </Segmented>
      <div className="kit-preview-stage px-2 py-3 sm:px-4 sm:py-4">
        <div ref={stage}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t.chart(t.families[family])} className="block h-auto w-full">
          {/* The ms axis: a grid line and a label every 100ms. */}
          {ticks.map((ms) => (
            <g key={ms}>
              <line x1={x(ms)} x2={x(ms)} y1={T - 6} y2={H - B} className="stroke-border" strokeWidth={1} />
              <text x={x(ms)} y={H - B + 18} textAnchor="middle" className="fill-muted-foreground text-[12px] tabular-nums">
                {ms}
              </text>
            </g>
          ))}
          <text x={L - 8} y={H - B + 18} textAnchor="end" className="fill-muted-foreground text-[12px]">
            ms
          </text>
          {/* The start and the end value. */}
          <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} className="stroke-muted-foreground/60" strokeWidth={1} />
          <line x1={L} x2={W - R} y1={y(1)} y2={y(1)} className="stroke-foreground/60" strokeWidth={1} strokeDasharray="4 3" />
          <text x={L - 8} y={y(0) + 4} textAnchor="end" className="fill-muted-foreground text-[12px]">
            {t.start}
          </text>
          <text x={L - 8} y={y(1) + 4} textAnchor="end" className="fill-foreground text-[12px] font-medium">
            {t.end}
          </text>
          {reference ? (
            <path d={path(reference.points, reference.ms)} fill="none" className="stroke-muted-foreground" strokeWidth={1.5} strokeDasharray="3 3" />
          ) : null}
          {shown.map((c) => (
            <g key={c.speed}>
              <path d={`${path(c.points, c.ms)} L${x(span)},${y(1)}`} fill="none" className={SPEED_STROKE[c.speed]} strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={x(c.ms)} cy={y(1)} r={4.5} className={cn(SPEED_FILL[c.speed], "stroke-background")} strokeWidth={2} />
            </g>
          ))}
          {/* The settle labels above the chart, one row each, so neighbours never touch. */}
          {shown.map((c, i) => (
            <text key={c.speed} x={x(c.ms)} y={T - 40 + i * 13} textAnchor={c.ms >= span - 40 ? "end" : "middle"} className="fill-foreground text-[12px] tabular-nums">
              {c.speed} {c.ms}ms
            </text>
          ))}
        </svg>
        </div>
      </div>
      <ul className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
        {shown.map((c) => (
          <li key={c.speed} className="flex min-w-0 gap-2">
            <span aria-hidden className={cn("mt-2 h-0.5 w-3 shrink-0 rounded-full", SPEED_BG[c.speed])} />
            <span className="flex min-w-0 flex-col">
              <code className="self-start font-mono text-xs">
                {c.family}.{c.speed}
              </code>
              <span className="text-muted-foreground text-pretty break-keep">{uses[`${c.family}.${c.speed}`]?.[lang]}</span>
            </span>
          </li>
        ))}
        <li className="flex min-w-0 items-center gap-2 sm:col-span-3">
          <span aria-hidden className="border-muted-foreground w-3 shrink-0 border-t-2 border-dashed" />
          <span className="text-muted-foreground text-xs">
            <code className="text-foreground font-mono">--ease-out</code> {reference ? `${reference.ms}ms` : null}
          </span>
        </li>
      </ul>
      {caption ? <figcaption className="text-muted-foreground text-sm text-pretty">{caption}</figcaption> : null}
    </figure>
  )
}

/* ---------------------------------------------------------------------------------------------- */
/* Playback speed                                                                                  */
/* ---------------------------------------------------------------------------------------------- */

/**
 * The page's playback rate, shared by every PlaybackSpeed control on it. At 0.25× every running
 * animation in the document (CSS transitions and animations, Web Animations, same-origin frames)
 * plays at that rate, and motion's frame loop runs on a clock slowed to match, so the JS springs
 * (layout, AnimatedNumber, drags) slow down too. Leaving the page puts everything back at 1×.
 */
const speedStore = (() => {
  let rate = 1
  let users = 0
  let raf = 0
  const listeners = new Set<() => void>()
  const docs = () => [document, ...[...document.querySelectorAll("iframe")].flatMap((f) => (f.contentDocument ? [f.contentDocument] : []))]
  const apply = () => {
    for (const d of docs()) for (const a of d.getAnimations()) if (a.playbackRate !== rate) a.playbackRate = rate
  }
  const onStart = (e: Event) => {
    if (e.target instanceof Element) for (const a of e.target.getAnimations()) a.playbackRate = rate
  }
  const start = () => {
    MotionGlobalConfig.useManualTiming = true
    let last = performance.now()
    frameData.timestamp = last
    const tick = (now: number) => {
      const d = Math.max(0, now - last)
      frameData.delta = d * rate
      frameData.timestamp += d * rate
      last = now
      apply()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    document.addEventListener("transitionrun", onStart, true)
    document.addEventListener("animationstart", onStart, true)
  }
  const stop = () => {
    cancelAnimationFrame(raf)
    MotionGlobalConfig.useManualTiming = false
    document.removeEventListener("transitionrun", onStart, true)
    document.removeEventListener("animationstart", onStart, true)
    apply()
  }
  return {
    get: () => rate,
    set(next: number) {
      if (next === rate) return
      const was = rate
      rate = next
      if (was === 1) start()
      else if (next === 1) stop()
      listeners.forEach((l) => l())
    },
    subscribe(l: () => void) {
      listeners.add(l)
      users++
      return () => {
        listeners.delete(l)
        if (--users === 0 && rate !== 1) {
          rate = 1
          stop()
        }
      }
    },
  }
})()

const usePlaybackRate = () => React.useSyncExternalStore(speedStore.subscribe, speedStore.get, () => 1)

/** 1× or 0.25× for every animation on the page; every copy of the control stays in step. */
export function PlaybackSpeed({ className }: { className?: string }) {
  const { lang } = usePrefs()
  const t = copy[lang]
  const rate = usePlaybackRate()
  return (
    <div className={cn("flex items-center gap-2", className)} data-playback-speed={rate}>
      <span className="text-sm font-medium" aria-hidden>
        {t.speed}
      </span>
      <Segmented size="sm" value={String(rate)} onValueChange={(v) => speedStore.set(Number(v))} aria-label={t.speed}>
        <SegmentedItem value="1">1×</SegmentedItem>
        <SegmentedItem value="0.25">0.25×</SegmentedItem>
      </Segmented>
    </div>
  )
}

/* ---------------------------------------------------------------------------------------------- */
/* The race                                                                                        */
/* ---------------------------------------------------------------------------------------------- */

type Track = { name: string; ms: number; ease: string; duration: string; kind: "move" | "fade"; reference?: boolean; speed?: Speed }

/**
 * One row: a Badge that crosses its track to the finish line on its curve (spatial, expressive and
 * the `--ease-out` reference), or fades in at the finish (effects). The button at the end replays
 * just this row; `run` changing replays every row at once.
 */
function RaceRow({ track, run, reduce, label }: { track: Track; run: number; reduce: boolean; label: string }) {
  // "jump" sits at the start with no transition, so a replay restarts from zero.
  const [phase, setPhase] = React.useState<"start" | "jump" | "end">("end")
  const replay = React.useCallback(() => {
    setPhase("jump")
    requestAnimationFrame(() => requestAnimationFrame(() => setPhase("end")))
  }, [])
  React.useEffect(() => {
    if (run) replay()
  }, [run, replay])
  const at = phase === "end"
  const transition: React.CSSProperties = {
    transitionProperty: track.kind === "move" ? "translate" : "opacity",
    transitionDuration: reduce || phase === "jump" ? "0s" : track.duration,
    transitionTimingFunction: track.ease,
  }
  const badge = (
    <Badge variant={track.reference ? "outline" : "default"} className="w-20 justify-center">
      {track.speed ?? "ease-out"}
    </Badge>
  )
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[11rem_minmax(0,1fr)_auto]">
      <span className="col-span-2 flex items-baseline gap-2 text-xs sm:col-span-1">
        <code className="truncate font-mono">{track.name}</code>
        <span className="text-muted-foreground shrink-0 tabular-nums">{track.ms}ms</span>
      </span>
      {/* Clipped, so the moving layer never widens the page; the finish sits 10% in from the end,
          so an overshooting spring is seen passing it inside the track, clear of Replay. */}
      <span className="bg-muted/60 relative block h-8 overflow-x-clip rounded-lg border">
        {/* The finish: where the badge's end comes to rest. */}
        <span aria-hidden className="border-foreground/40 absolute inset-y-1 right-[calc(--spacing(1)+10%)] border-r-2 border-dashed" />
        {track.kind === "move" ? (
          <span className="absolute inset-y-0 right-[calc(--spacing(21)+10%)] left-1">
            <span className="absolute inset-0 flex items-center" style={{ translate: at ? "100% 0" : "0 0", ...transition }} data-track={track.name}>
              {badge}
            </span>
          </span>
        ) : (
          <span className="absolute inset-y-0 right-[calc(--spacing(1)+10%)] flex items-center" style={{ opacity: at ? 1 : 0, ...transition }} data-track={track.name}>
            {badge}
          </span>
        )}
      </span>
      <Button variant="ghost" size="icon-sm" onClick={replay} aria-label={label}>
        <RotateCcwIcon />
      </Button>
    </li>
  )
}

/**
 * Every productive spring, the fast expressive one (it overshoots the finish) and `--ease-out`,
 * each moving or fading a real Badge on its own CSS curve and settle time. "Play all" races them;
 * each row's button replays it alone; at 0.25× the first 100ms can be watched; "Reduce motion"
 * shows what that setting does: everything lands at once.
 */
export function SpringRace() {
  const { lang } = usePrefs()
  const t = copy[lang]
  const { springs, reference } = useCurves()
  const [run, setRun] = React.useState(0)
  const [reduce, setReduce] = React.useState(false)
  const reduceId = React.useId()
  const ref = React.useRef<HTMLDivElement>(null)
  // The first time the race scrolls into view it runs once, so it never sits still unexplained.
  React.useEffect(() => {
    const el = ref.current
    if (!el || !springs.length) return
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) {
        setRun((r) => r || 1)
        io.disconnect()
      }
    }, { threshold: 0.6 })
    io.observe(el)
    return () => io.disconnect()
  }, [springs.length])
  const tracks: Track[] = [
    ...springs
      .filter((c) => c.family !== "expressive" || c.speed === "fast")
      .map((c) => ({
        name: `${c.family}.${c.speed}`,
        ms: c.ms,
        speed: c.speed,
        ease: `var(--ease-spring-${c.family}-${c.speed})`,
        duration: `var(--duration-spring-${c.family}-${c.speed})`,
        kind: c.family === "effects" ? ("fade" as const) : ("move" as const),
      })),
    ...(reference
      ? [{ name: "--ease-out", ms: reference.ms, ease: "var(--ease-out)", duration: "var(--duration-state)", kind: "move" as const, reference: true }]
      : []),
  ]
  return (
    <div ref={ref} className="my-6 flex flex-col gap-4" data-spring-race={run}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Button variant="outline" size="sm" onClick={() => setRun((r) => r + 1)}>
          <PlayIcon />
          {t.play}
        </Button>
        <PlaybackSpeed />
        <div className="flex items-center gap-2">
          <Switch id={reduceId} size="sm" checked={reduce} onCheckedChange={setReduce} />
          <Label htmlFor={reduceId}>{t.reduce}</Label>
        </div>
      </div>
      <ul className="flex flex-col gap-2">
        {tracks.map((track) => (
          <RaceRow key={track.name} track={track} run={run} reduce={reduce} label={t.replay(track.name)} />
        ))}
      </ul>
    </div>
  )
}
