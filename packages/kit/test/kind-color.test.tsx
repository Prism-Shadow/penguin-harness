/** The colors that tell kinds apart: the `color` a part takes, and the color a thing gets from its id. */
import { describe, expect, it } from "vitest"
import {
  kindColorOf,
} from "../src/index"

describe("the color of a thing", () => {
  const ids = Array.from({ length: 200 }, (_, i) => `thing-${i}`)

  it("is the same every time, and stays when the product is built again", () => {
    expect(["docs", "invoices", "gpu-box", "release-notes"].map((id) => kindColorOf(id))).toEqual(
      ["violet", "teal", "teal", "violet"]
    )
  })

  it("is never one that reads as a status, and uses all the others", () => {
    expect(new Set(ids.map((id) => kindColorOf(id)))).toEqual(new Set(["blue", "teal", "violet", "pink"]))
  })

  it("a person's own choice wins, and a word that is no color doesn't", () => {
    expect(kindColorOf("docs", "olive")).toBe("olive")
    expect(kindColorOf("docs", "#ff0000")).toBe(kindColorOf("docs"))
    expect(kindColorOf("docs", null)).toBe(kindColorOf("docs"))
  })
})
