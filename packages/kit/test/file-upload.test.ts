import { describe, expect, it } from "vitest"

import { acceptsFile } from "../src/components/file-upload"

describe("FileUpload", () => {
  it("checks a file against accept", () => {
    const png = new File(["x"], "shot.PNG", { type: "image/png" })
    expect(acceptsFile("image/*", png)).toBe(true)
    expect(acceptsFile(".png,.pdf", png)).toBe(true)
    expect(acceptsFile("application/pdf", png)).toBe(false)
    expect(acceptsFile(undefined, png)).toBe(true)
  })
})
