/**
 * The build's keyframes check (scripts/check-keyframes.mjs): every animation a stylesheet names
 * has its @keyframes. A keyframes nested in a layer block is dropped by the build, so an animation
 * that names it runs nothing; the check finds the name and leaves keywords, timings and variables.
 * And every animation that never ends moves by transform and opacity alone.
 */
import { describe, expect, it } from "vitest"
import { endlessPaints, keyframesOf, missingKeyframes } from "../scripts/check-keyframes.mjs"

describe("missingKeyframes", () => {
  it("finds a name with no keyframes, in the shorthand and in animation-name", () => {
    expect(missingKeyframes(".a{animation:fade .2s ease-out both}")).toEqual(["fade"])
    expect(missingKeyframes(".a{animation-name:fade,rise}@keyframes rise{to{opacity:1}}")).toEqual([
      "fade",
    ])
  })

  it("passes names that are defined, and skips keywords, timings, steps and variables", () => {
    const css =
      "@keyframes blur-in{from{opacity:0}}" +
      ".a{animation:blur-in var(--d) steps(3) both}" +
      ".b{animation:none}.c{animation:var(--motion)}" +
      ".d{animation:blur-in 1s cubic-bezier(.2,0,0,1) infinite alternate-reverse paused!important}"
    expect(missingKeyframes(css)).toEqual([])
  })
})

describe("endlessPaints", () => {
  const sweep = "@keyframes sweep{from{background-position:0 0;opacity:.5}to{background-position:9px 0}}"
  it("finds what an endless animation changes besides transform and opacity", () => {
    expect(endlessPaints(`.a{animation:sweep 2s linear infinite}${sweep}`)).toEqual([
      "sweep: background-position",
    ])
    // Through a variable, and with the count and the name each on its own.
    expect(endlessPaints(`:root{--animate-a:sweep 2s infinite}${sweep}`)).toHaveLength(1)
    expect(
      endlessPaints(`.a{animation-iteration-count:infinite}.b{--name:sweep;animation-name:var(--name)}${sweep}`),
    ).toHaveLength(1)
    expect(endlessPaints(`p .a{animation:sweep 2s}.a.b{animation-iteration-count:infinite}${sweep}`)).toHaveLength(1)
    // With the keyframes in another sheet.
    expect(endlessPaints(".a{animation:sweep 2s infinite}", keyframesOf(sweep))).toHaveLength(1)
  })

  it("passes what the graphics process moves alone, and what ends", () => {
    const turn =
      "@keyframes turn{from{rotate:0deg;animation-timing-function:steps(4)}50%{opacity:.5}to{transform:none;scale:1}}"
    expect(endlessPaints(`.a{animation:turn 1s infinite}${turn}`)).toEqual([])
    expect(endlessPaints(`.a{animation:sweep 2s}/* sweep infinite */${sweep}`)).toEqual([])
    expect(endlessPaints(`.a{animation:sweep 2s}.b{animation-iteration-count:infinite}${sweep}`)).toEqual([])
  })
})
