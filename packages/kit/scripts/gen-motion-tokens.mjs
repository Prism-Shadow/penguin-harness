#!/usr/bin/env node
/**
 * The kit's springs, from stiffness and damping ratio to the two places they are used:
 *
 *   - src/styles/tokens.css, the block between the `motion:springs` markers: one CSS `linear()`
 *     easing and one duration per spring (`--ease-spring-spatial-default`,
 *     `--duration-spring-spatial-default`), for CSS transitions and keyframes;
 *   - src/lib/spring.ts: the same springs as `motion` transitions (`spring.spatial.default`).
 *
 * The table below is the one source. Its values are Material 3's motion physics tokens
 * (material-components-android, lib/java/com/google/android/material/motion/res/values/tokens.xml):
 * the standard scheme is the kit's productive motion, the expressive scheme's spatial springs are
 * kept for expressive surfaces (landing pages). M3 gives stiffness and a damping *ratio* at mass 1;
 * `motion` takes the damping *coefficient*, c = 2ζ√(km), which this script computes.
 *
 * Each spring is simulated from rest at 0 to 1 (semi-implicit Euler at 0.1ms). Its duration is the
 * time after which it stays within REST_DELTA of 1 with a speed under REST_SPEED (0.05 of the distance per second).
 * motion's own defaults (`restDelta` 0.01) would end visibly early on a 400px move, so this uses
 * 0.001: under half a pixel at that distance. The curve is
 * sampled every millisecond and written as the shortest `linear()` that stays within 0.001 of the
 * distance (`linearEasing`).
 *
 * Over its own time a spring's curve depends on its damping ratio alone; stiffness only sets how
 * long it takes. So a family's speeds with one ratio share the default's curve and keep their own
 * duration. Sampled apart they differ by up to 0.011, all of it from where each is cut off as at
 * rest (`fast` and `slow` meet REST_SPEED at another share of their time).
 *
 *   node scripts/gen-motion-tokens.mjs           write both files
 *   node scripts/gen-motion-tokens.mjs --check   write nothing; exit 1 when either is stale
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

/** Material 3 springs: stiffness (N/m at mass 1) and damping ratio. */
export const SPRINGS = {
  /** Position and size: anything that moves or resizes. Slightly underdamped (ζ 0.9). */
  spatial: {
    fast: { stiffness: 1400, dampingRatio: 0.9 },
    default: { stiffness: 700, dampingRatio: 0.9 },
    slow: { stiffness: 300, dampingRatio: 0.9 },
  },
  /** Opacity and colour: critically damped, so a fade never overshoots past its end. */
  effects: {
    fast: { stiffness: 3800, dampingRatio: 1 },
    default: { stiffness: 1600, dampingRatio: 1 },
    slow: { stiffness: 800, dampingRatio: 1 },
  },
  /** M3's expressive spatial springs: visible bounce, for landing pages only (DESIGN.md §Motion). */
  expressive: {
    fast: { stiffness: 800, dampingRatio: 0.6 },
    default: { stiffness: 380, dampingRatio: 0.8 },
    slow: { stiffness: 200, dampingRatio: 0.8 },
  },
}

const MASS = 1
const DT = 0.0001
const REST_DELTA = 0.001
const REST_SPEED = 0.05
const TOLERANCE = 0.001
/** The places a stop may stand at (every 0.5%), and how many points of the curve a line is held to. */
const STOPS = 200
const CHECKS = 400

/** Positions at every millisecond until the spring rests, from 0 to 1 at rest. */
export function simulate({ stiffness, dampingRatio }) {
  const c = 2 * dampingRatio * Math.sqrt(stiffness * MASS)
  let x = 0
  let v = 0
  let t = 0
  let restSince = null
  const samples = [0]
  const stepsPerMs = Math.round(0.001 / DT)
  for (let step = 1; step < 5 / DT; step++) {
    const a = (-stiffness * (x - 1) - c * v) / MASS
    v += a * DT
    x += v * DT
    t += DT
    if (step % stepsPerMs === 0) samples.push(x)
    const resting = Math.abs(1 - x) < REST_DELTA && Math.abs(v) < REST_SPEED
    if (resting) restSince ??= t
    else restSince = null
    // Rest is confirmed once it has held for 50ms (an underdamped spring passes through 1 fast).
    if (restSince != null && t - restSince > 0.05) break
  }
  const ms = Math.ceil(restSince * 1000)
  return { samples: samples.slice(0, ms + 1), ms, damping: c }
}

const round = (n, places) => Number(n.toFixed(places))

/** `0.5` as `.5`, the way it is written in the built sheet. */
const width = (n) => String(n).replace(/^0(?=\.)/, "").length

/**
 * The shortest `linear()` whose straight lines stay within TOLERANCE of the samples. A stop stands
 * at a multiple of half a percent and may lie beside the curve rather than on it: lines that cross
 * the curve cover more of it than chords, whose error is all on one side. No stop lies further past
 * the end than the spring goes: what slides 320px would stand beyond its place for some frames.
 */
export function linearEasing(samples) {
  const last = samples.length - 1
  const curve = (t) => {
    const i = Math.min(last - 1, Math.floor(t * last))
    return samples[i] + (samples[i + 1] - samples[i]) * (t * last - i)
  }
  const at = Array.from({ length: CHECKS + 1 }, (_, i) => (i === CHECKS ? 1 : curve(i / CHECKS)))
  const furthest = Math.max(1, Math.floor(Math.max(...samples) * 1000) / 1000)
  const stops = [{ t: 0, v: 0, cost: 0 }]
  for (let i = 1; i < STOPS; i++)
    for (const beside of [0, -TOLERANCE, TOLERANCE]) {
      const t = i / STOPS
      const v = Math.min(round(curve(t) + beside, 3), furthest)
      if (Math.abs(v - curve(t)) <= TOLERANCE)
        stops.push({ t, v, cost: Infinity, add: width(v) + width(round(t * 100, 1)) + 3 })
    }
  stops.push({ t: 1, v: 1, cost: Infinity, add: 1 })
  const holds = (a, b) => {
    const slope = (b.v - a.v) / (b.t - a.t)
    for (let i = Math.ceil(a.t * CHECKS); i <= b.t * CHECKS; i++)
      if (Math.abs(a.v + slope * (i / CHECKS - a.t) - at[i]) > TOLERANCE + 1e-9) return false
    return true
  }
  // The cheapest way to each stop, from left to right.
  stops.forEach((a, i) => {
    if (a.cost === Infinity) return
    for (const b of stops.slice(i + 1))
      if (b.t > a.t && a.cost + b.add < b.cost && holds(a, b)) {
        b.cost = a.cost + b.add
        b.from = a
      }
  })
  const kept = []
  for (let stop = stops.at(-1); stop; stop = stop.from) kept.unshift(stop)
  if (kept[0].t !== 0) throw new Error("No linear() within the tolerance: use more STOPS")
  const text = kept.map(({ t, v }) => (t === 0 || t === 1 ? String(v) : `${v} ${round(t * 100, 1)}%`))
  return `linear(${text.join(", ")})`
}

function build() {
  const css = []
  const ts = []
  for (const [family, speeds] of Object.entries(SPRINGS)) {
    const entries = []
    for (const [speed, spring] of Object.entries(speeds)) {
      const { samples, ms, damping } = simulate(spring)
      const overshoot = Math.max(...samples) - 1
      const shared = speed !== "default" && spring.dampingRatio === speeds.default.dampingRatio
      css.push(
        `  /* ${family} ${speed}: stiffness ${spring.stiffness}, damping ratio ${spring.dampingRatio}; settles in ${ms}ms` +
          (overshoot > 0.0005 ? `, overshoots ${round(overshoot * 100, 1)}%` : "") +
          ` */`,
        `  --ease-spring-${family}-${speed}: ${shared ? `var(--ease-spring-${family}-default)` : linearEasing(samples)};`,
        `  --duration-spring-${family}-${speed}: ${ms}ms;`
      )
      entries.push(
        `    ${speed}: { type: "spring", stiffness: ${spring.stiffness}, damping: ${round(damping, 2)}, mass: ${MASS} },`
      )
    }
    ts.push(`  ${family}: {`, ...entries, `  },`)
  }
  return { css: css.join("\n"), ts: ts.join("\n") }
}

const BEGIN = "/* motion:springs:begin (generated by scripts/gen-motion-tokens.mjs; do not edit) */"
const END = "/* motion:springs:end */"

function nextTokens(current, block) {
  const a = current.indexOf(BEGIN)
  const b = current.indexOf(END)
  if (a < 0 || b < 0) throw new Error(`tokens.css has no ${BEGIN} … ${END} markers`)
  return current.slice(0, a) + `${BEGIN}\n:root {\n${block}\n}\n` + current.slice(b)
}

function nextSpringTs(block) {
  return `// Generated by scripts/gen-motion-tokens.mjs from Material 3's spring tokens. Do not edit by hand.
/**
 * The kit's springs as \`motion\` transitions, the same springs as the \`--ease-spring-*\` and
 * \`--duration-spring-*\` CSS tokens (DESIGN.md §Motion). \`spatial\` moves and resizes, \`effects\`
 * fades and recolours, \`expressive\` is for landing pages only. Pass one as a \`transition\`:
 *
 *   <m.li layout transition={spring.spatial.default} />
 */
export type SpringPreset = {
  readonly type: "spring"
  readonly stiffness: number
  readonly damping: number
  readonly mass: number
}

export const spring: Readonly<
  Record<"spatial" | "effects" | "expressive", Readonly<Record<"fast" | "default" | "slow", SpringPreset>>>
> = {
${block}
}
`
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { css, ts } = build()
  const tokensPath = path.join(root, "src/styles/tokens.css")
  const springPath = path.join(root, "src/lib/spring.ts")
  const tokens = fs.readFileSync(tokensPath, "utf8")
  const nextT = nextTokens(tokens, css)
  const nextS = nextSpringTs(ts)
  if (process.argv.includes("--check")) {
    const stale = []
    if (nextT !== tokens) stale.push("src/styles/tokens.css")
    if (!fs.existsSync(springPath) || fs.readFileSync(springPath, "utf8") !== nextS) stale.push("src/lib/spring.ts")
    if (stale.length) {
      console.error(`${stale.join(", ")} stale: run \`node scripts/gen-motion-tokens.mjs\` and commit the result.`)
      process.exit(1)
    }
    console.log("spring tokens up to date")
  } else {
    fs.writeFileSync(tokensPath, nextT)
    fs.writeFileSync(springPath, nextS)
    console.log(css)
  }
}
