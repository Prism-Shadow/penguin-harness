/**
 * The build's keyframes check (scripts/check-keyframes.mjs): every animation a stylesheet names
 * has its @keyframes. A keyframes nested in a layer block is dropped by the build, so an animation
 * that names it runs nothing; the check finds the name and leaves keywords, timings and variables.
 * And every animation that never ends moves by transform and opacity alone.
 */
import { describe, expect, it } from "vitest"
import { endlessInScript, endlessPaints, keyframesOf, missingKeyframes } from "../scripts/check-keyframes.mjs"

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

  it("finds every layer's name in a comma list", () => {
    expect(missingKeyframes(".a{animation:spin 1s linear infinite,pulse 2s ease}")).toEqual([
      "spin",
      "pulse",
    ])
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

describe("endlessInScript", () => {
  const shared = keyframesOf("@keyframes sweep{to{background-position:9px 0}}@keyframes turn{to{rotate:1turn}}")
  it.each([
    ["a class", `<p className="flex animate-[sweep_2s_linear_infinite]" />`],
    ["a style", `<p style={{ animation: "sweep 1s infinite" }} />`],
    ["a call", `el.animate([{ filter: "blur(0)" }, { filter: "blur(2px)" }], { duration, iterations: Infinity })`],
    ["a call with keyframes from elsewhere", `el.animate(frames(el), { duration, iterations: Infinity })`],
    ["a timing used elsewhere", `const timing = { duration, iterations: Number.POSITIVE_INFINITY }`],
    ["a transition that repeats", `<motion.i animate={{ backgroundPosition: "9px" }} transition={{ repeat: Infinity }} />`],
    ["an SVG animation", `<animate attributeName="r" repeatCount="indefinite" />`],
  ])("finds %s that never ends and paints", (_, src) => {
    expect(endlessInScript(src, shared)).toHaveLength(1)
  })

  it.each([
    ["a class", `<p className="animate-[turn_2s_linear_infinite] animate-spin" />`],
    ["a call", `el.animate([{ transform: "none" }, { transform: turned(el), offset: 1 }], { duration, iterations: Infinity })`],
    ["what ends", `el.animate({ height: [a, b] }, { duration }); const at = Number.POSITIVE_INFINITY`],
  ])("passes %s that costs nothing", (_, src) => {
    expect(endlessInScript(src, shared)).toEqual([])
  })
})
