"use client"

import * as React from "react"
import { LazyMotion, domAnimation, m } from "motion/react"

import { Button, Segmented, SegmentedItem, spring, type SpringPreset } from "@prismshadow/penguin-kit"

type Family = "spatial" | "effects" | "expressive"
type Speed = "fast" | "default" | "slow"

const TRAVEL = 240
const PLOT_W = 320
const PLOT_H = 160

/** The spring's position over time from 0 to 1, in 1ms steps, until it rests (like the generator). */
function simulate({ stiffness, damping, mass }: SpringPreset, ms: number) {
  const points: number[] = []
  let x = 0
  let v = 0
  for (let t = 0; t <= ms; t++) {
    points.push(x)
    const a = (-stiffness * (x - 1) - damping * v) / mass
    v += a * 0.001
    x += v * 0.001
  }
  return points
}

/** The stops of a CSS `linear()` easing as [time 0–1, value] pairs. */
function parseLinear(easing: string) {
  const body = easing.match(/linear\((.*)\)/)?.[1]
  if (!body) return []
  const parts = body.split(",").map((p) => p.trim().split(/\s+/))
  return parts.map(([v, pct], i) => [pct ? parseFloat(pct) / 100 : i === 0 ? 0 : 1, parseFloat(v)] as const)
}

function readToken(name: string) {
  if (typeof window === "undefined") return ""
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

function toY(v: number) {
  // 0 at the bottom, 1 two thirds up, room above for an overshoot.
  return PLOT_H - 16 - v * (PLOT_H - 56)
}

export function MotionSpring() {
  const [family, setFamily] = React.useState<Family>("spatial")
  const [speed, setSpeed] = React.useState<Speed>("default")
  const [on, setOn] = React.useState(false)
  const [trace, setTrace] = React.useState<[number, number][]>([])
  const cssBox = React.useRef<HTMLDivElement>(null)
  const preset = spring[family][speed]
  const easing = readToken(`--ease-spring-${family}-${speed}`)
  const durationMs = parseFloat(readToken(`--duration-spring-${family}-${speed}`)) || 300
  const curve = React.useMemo(() => simulate(preset, durationMs), [preset, durationMs])
  const stops = React.useMemo(() => parseLinear(easing), [easing])

  // While it runs, plot where the CSS box actually is, frame by frame, over the curve.
  const play = () => {
    const next = !on
    setOn(next)
    const start = performance.now()
    const points: [number, number][] = []
    const tick = (now: number) => {
      const el = cssBox.current
      if (!el) return
      const x = parseFloat(getComputedStyle(el).translate) || 0
      points.push([(now - start) / durationMs, next ? x / TRAVEL : 1 - x / TRAVEL])
      setTrace([...points])
      if (now - start < durationMs + 50) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }

  const path = curve.map((v, i) => `${i === 0 ? "M" : "L"}${((i / durationMs) * PLOT_W).toFixed(1)},${toY(v).toFixed(1)}`).join(" ")

  return (
    <LazyMotion features={domAnimation} strict>
      <div className="flex w-full max-w-2xl flex-col gap-6">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented value={family} onValueChange={(v) => setFamily(v as Family)} aria-label="Family">
            <SegmentedItem value="spatial">Spatial</SegmentedItem>
            <SegmentedItem value="effects">Effects</SegmentedItem>
            <SegmentedItem value="expressive">Expressive</SegmentedItem>
          </Segmented>
          <Segmented value={speed} onValueChange={(v) => setSpeed(v as Speed)} aria-label="Speed">
            <SegmentedItem value="fast">Fast</SegmentedItem>
            <SegmentedItem value="default">Default</SegmentedItem>
            <SegmentedItem value="slow">Slow</SegmentedItem>
          </Segmented>
          <Button size="sm" onClick={play} data-motion-play>
            {on ? "Move back" : "Move"}
          </Button>
        </div>
        <div className="grid gap-6 sm:grid-cols-[auto_1fr] sm:items-start">
          <figure className="flex flex-col gap-2">
            <svg
              viewBox={`0 0 ${PLOT_W} ${PLOT_H}`}
              width={PLOT_W}
              height={PLOT_H}
              role="img"
              aria-label={`Position over ${durationMs}ms, stiffness ${preset.stiffness}, damping ${preset.damping}`}
              className="bg-muted/40 rounded-lg border"
            >
              <line x1="0" x2={PLOT_W} y1={toY(1)} y2={toY(1)} className="stroke-border" strokeDasharray="3 3" />
              <line x1="0" x2={PLOT_W} y1={toY(0)} y2={toY(0)} className="stroke-border" />
              <path d={path} fill="none" className="stroke-foreground" strokeWidth="1.5" />
              {stops.map(([t, v], i) => (
                <circle key={i} cx={t * PLOT_W} cy={toY(v)} r="1.75" className="fill-muted-foreground" />
              ))}
              {trace.map(([t, v], i) => (
                <circle key={`t${i}`} cx={Math.min(t, 1) * PLOT_W} cy={toY(v)} r="2.5" className="fill-info" />
              ))}
            </svg>
            <figcaption className="text-muted-foreground text-xs">
              Line: the spring. Grey dots: the stops of its CSS linear() curve. Blue: the CSS box, frame by frame.
            </figcaption>
          </figure>
          <div className="flex flex-col gap-4 text-sm">
            <Track label="CSS linear()" note={`${durationMs}ms`}>
              <div
                ref={cssBox}
                data-motion-box="css"
                className="bg-foreground size-8 rounded-md"
                style={{
                  translate: on ? `${TRAVEL}px 0` : "0 0",
                  transitionProperty: "translate",
                  transitionDuration: `var(--duration-spring-${family}-${speed})`,
                  transitionTimingFunction: `var(--ease-spring-${family}-${speed})`,
                }}
              />
            </Track>
            <Track label="motion spring" note={`stiffness ${preset.stiffness}, damping ${preset.damping}`}>
              <m.div
                data-motion-box="motion"
                className="bg-foreground size-8 rounded-md"
                animate={{ x: on ? TRAVEL : 0 }}
                transition={preset}
              />
            </Track>
            <Track label="--ease-out" note="200ms, for comparison">
              <div
                data-motion-box="ease-out"
                className="bg-muted-foreground size-8 rounded-md"
                style={{
                  translate: on ? `${TRAVEL}px 0` : "0 0",
                  transitionProperty: "translate",
                  transitionDuration: "var(--duration-enter)",
                  transitionTimingFunction: "var(--ease-out)",
                }}
              />
            </Track>
          </div>
        </div>
      </div>
    </LazyMotion>
  )
}

function Track({ label, note, children }: { label: string; note: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground text-xs tabular-nums">{note}</span>
      </div>
      <div className="bg-muted/40 relative h-10 w-[calc(240px+2.5rem)] max-w-full rounded-lg p-1">{children}</div>
    </div>
  )
}
