/**
 * Given a spring, its CSS curve goes no further past the end than the spring itself: a panel that
 * slides 320 px would otherwise stand visibly beyond its place for some frames.
 */
import { expect, it } from "vitest"
// @ts-expect-error -- a plain .mjs build script, without declarations
import { SPRINGS, linearEasing, simulate } from "../scripts/gen-motion-tokens.mjs"

const springs = Object.entries(SPRINGS as Record<string, Record<string, unknown>>).flatMap(([family, speeds]) =>
  Object.entries(speeds).map(([speed, spring]) => ({ name: `${family} ${speed}`, spring }))
)

it.each(springs)("$name goes no further than its spring", ({ spring }) => {
  const { samples } = simulate(spring)
  const written = (linearEasing(samples) as string).slice("linear(".length, -1).split(", ")
  const furthest = Math.max(...written.map((stop) => Number.parseFloat(stop)))
  expect(furthest).toBeLessThanOrEqual(Math.max(1, ...samples))
})
