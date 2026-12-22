/**
 * The build's keyframes check (scripts/check-keyframes.mjs): every animation a stylesheet names
 * has its @keyframes. A keyframes nested in a layer block is dropped by the build, so an animation
 * that names it runs nothing; the check finds the name and leaves keywords, timings and variables.
 */
import { describe, expect, it } from "vitest"
import { missingKeyframes } from "../scripts/check-keyframes.mjs"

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
