import * as React from "react"
import { PlayIcon, RotateCcwIcon } from "lucide-react"
import { Button, Label, Switch } from "@prismshadow/penguin-kit"

import { usePrefs } from "./prefs"

/**
 * The Motion page's two views of the springs, drawn from the tokens the kit really ships: each
 * spring's `--ease-spring-<family>-<speed>` (the `linear()` curve scripts/gen-motion-tokens.mjs
 * writes into tokens.css) and its `--duration-spring-*` settle time, read from the style sheet.
 */

const FAMILIES = ["spatial", "effects", "expressive"] as const
const SPEEDS = ["fast", "default", "slow"] as const
type Family = (typeof FAMILIES)[number]

type Curve = { family: Family; speed: (typeof SPEEDS)[number]; ms: number; points: [number, number][] }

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

/** What each productive spring is for, shown under its curve. The expressive ones are for landing pages. */
const uses: Record<string, { en: string; zh: string }> = {
  "spatial.fast": { en: "A tab indicator, a switch thumb, a popup opening", zh: "标签页指示条、开关滑块、弹出层展开" },
  "spatial.default": { en: "Rows moving, panels opening, a dialog, a sheet", zh: "行的移动、面板展开、对话框、侧边面板" },
  "spatial.slow": { en: "Moves across most of the screen", zh: "横跨大半个屏幕的移动" },
  "effects.fast": { en: "Fades on a press or a leave", zh: "按下或离开时的淡出" },
  "effects.default": { en: "Fades and color, a number counting", zh: "淡入淡出与颜色、数字滚动" },
  "effects.slow": { en: "A large surface fading", zh: "大面积表面的淡出" },
}

/** Every productive spring's curve and settle time, read from the computed tokens. */
function useCurves(): Curve[] {
  const [curves, setCurves] = React.useState<Curve[]>([])
  React.useEffect(() => {
    const cs = getComputedStyle(document.documentElement)
    setCurves(
      FAMILIES.filter((f) => f !== "expressive").flatMap((family) =>
        SPEEDS.map((speed) => ({
          family,
          speed,
          ms: parseFloat(cs.getPropertyValue(`--duration-spring-${family}-${speed}`)) || 0,
          points: parseLinear(cs.getPropertyValue(`--ease-spring-${family}-${speed}`)),
        }))
      )
    )
  }, [])
  return curves
}

const W = 160
const H = 96
const PAD = 8
// Value 0 sits at the bottom, 1 at 72% of the height: the room above shows an overshoot.
const yOf = (v: number) => H - PAD - v * (H - 2 * PAD) * 0.82

/**
 * Small multiples on one time axis (the slowest spring's settle time), so a fast spring reads as
 * a steeper, shorter curve than a slow one; the dashed line is the end value, the tick the settle time.
 */
export function SpringCurves({ caption }: { caption?: React.ReactNode }) {
  const { lang } = usePrefs()
  const curves = useCurves()
  const span = Math.max(1, ...curves.map((c) => c.ms))
  return (
    <figure className="my-6" data-spring-curves>
      <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3">
        {curves.map((c) => {
          const k = c.ms / span
          const end = PAD + k * (W - 2 * PAD)
          const d = [...c.points.map(([t, v], i) => `${i ? "L" : "M"}${(PAD + t * k * (W - 2 * PAD)).toFixed(2)},${yOf(v).toFixed(2)}`), `L${W - PAD},${yOf(1).toFixed(2)}`].join(" ")
          const peak = Math.max(...c.points.map(([, v]) => v))
          const name = `${c.family}.${c.speed}`
          return (
            <div key={name} className="flex min-w-0 flex-col gap-1.5">
              <svg
                viewBox={`0 0 ${W} ${H}`}
                role="img"
                aria-label={
                  lang === "zh"
                    ? `${name}：${c.ms}ms 内稳定${peak > 1.001 ? `，回弹 ${((peak - 1) * 100).toFixed(1)}%` : "，没有回弹"}`
                    : `${name}: settles in ${c.ms}ms${peak > 1.001 ? `, overshoots ${((peak - 1) * 100).toFixed(1)}%` : ", no overshoot"}`
                }
                className="bg-muted/50 w-full rounded-lg border"
              >
                <line x1={PAD} x2={W - PAD} y1={yOf(1)} y2={yOf(1)} className="stroke-muted-foreground" strokeWidth={1} strokeDasharray="3 3" />
                <line x1={PAD} x2={W - PAD} y1={yOf(0)} y2={yOf(0)} className="stroke-border" strokeWidth={1} />
                <line x1={end} x2={end} y1={yOf(0) - 4} y2={yOf(0) + 2} className="stroke-muted-foreground" strokeWidth={1} />
                <path d={d} fill="none" className="stroke-chart-1" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              </svg>
              <div className="flex flex-col gap-0.5 text-xs">
                <span className="flex items-baseline justify-between gap-2">
                  <code className="font-mono wrap-anywhere">{name}</code>
                  <span className="text-muted-foreground shrink-0 tabular-nums">{c.ms}ms</span>
                </span>
                <span className="text-muted-foreground break-keep text-pretty">{uses[name]?.[lang]}</span>
              </div>
            </div>
          )
        })}
      </div>
      {caption ? <figcaption className="text-muted-foreground mt-3 text-sm text-pretty">{caption}</figcaption> : null}
    </figure>
  )
}

const copy = {
  en: { play: "Play", back: "Back", reduce: "Reduce motion" },
  zh: { play: "播放", back: "返回", reduce: "减弱动态效果" },
}

/**
 * One Play button and a track per spring: every dot crosses its track at once on its spring's CSS
 * curve and settle time, so the springs are compared in one run; Play again sends them back.
 * `--ease-out` over `--duration-state`, what a press or a state change uses, is the grey reference.
 * The dashed line is the end of the travel. "Reduce motion" shows what that setting does: every
 * dot jumps to the end.
 */
export function SpringRace() {
  const { lang } = usePrefs()
  const t = copy[lang]
  const curves = useCurves()
  const [at, setAt] = React.useState(false)
  const [reduce, setReduce] = React.useState(false)
  const reduceId = React.useId()
  const tracks = [
    ...curves.map((c) => ({
      name: `${c.family}.${c.speed}`,
      ms: c.ms,
      ease: `var(--ease-spring-${c.family}-${c.speed})`,
      duration: `var(--duration-spring-${c.family}-${c.speed})`,
      reference: false,
    })),
    { name: "--ease-out", ms: 150, ease: "var(--ease-out)", duration: "var(--duration-state)", reference: true },
  ]
  return (
    <div className="my-6 flex flex-col gap-4" data-spring-race={at ? "end" : "start"}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Button variant="outline" size="sm" onClick={() => setAt((a) => !a)}>
          {at ? <RotateCcwIcon /> : <PlayIcon />}
          {at ? t.back : t.play}
        </Button>
        <div className="flex items-center gap-2">
          <Switch id={reduceId} size="sm" checked={reduce} onCheckedChange={setReduce} />
          <Label htmlFor={reduceId}>{t.reduce}</Label>
        </div>
      </div>
      <ul className="flex flex-col gap-2.5">
        {tracks.map((track) => (
          <li key={track.name} className="grid grid-cols-1 items-center gap-x-4 gap-y-1 sm:grid-cols-[10.5rem_minmax(0,1fr)]">
            <span className="flex items-baseline justify-between gap-2 text-xs">
              <code className="truncate font-mono">{track.name}</code>
              <span className="text-muted-foreground shrink-0 tabular-nums">{track.ms}ms</span>
            </span>
            {/* The dot travels the inner box (to the dashed line at 88%); a spring that overshoots
                runs past it into the room on the right. */}
            <span className="bg-muted relative block h-5 rounded-full">
              <span aria-hidden className="border-muted-foreground absolute inset-y-1 left-[calc(88%+0.5rem)] border-l border-dashed" />
              <span className="absolute inset-y-0 right-[calc(12%+0.5rem)] left-0.5">
                <span
                  className="absolute inset-0 block"
                  style={{
                    translate: at ? "100% 0" : "0 0",
                    transitionProperty: "translate",
                    transitionDuration: reduce ? "0s" : track.duration,
                    transitionTimingFunction: track.ease,
                  }}
                  data-track={track.name}
                >
                  <span className={`absolute top-0.5 left-0 size-4 rounded-full ${track.reference ? "bg-muted-foreground" : "bg-chart-1"}`} />
                </span>
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
