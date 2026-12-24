/** What a part promises in its props reaches the element inside it, so nobody reaches in for it. */
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Image } from "../src/components/image"
import { ScrollArea } from "../src/components/scroll-area"

const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")
const recipe = (name: string) => css.match(new RegExp(`^  \\.${name} \\{\\n([\\s\\S]*?)\\n  \\}`, "m"))![1]!

describe("Image", () => {
  it("covers its frame, and takes another fit from the frame's own class", () => {
    expect(recipe("pk-image")).toContain("object-cover")
    expect(recipe("pk-image-img")).toContain("object-fit: inherit")
    expect(renderToStaticMarkup(<Image src="a.png" alt="" className="object-contain" />)).toMatch(
      /<div[^>]*class="[^"]*\bobject-contain\b/,
    )
  })
})

describe("ScrollArea", () => {
  const viewport = (html: string) => html.match(/<div[^>]*data-slot="scroll-area-viewport"[^>]*>/)![0]

  it("fades its viewport only when asked", () => {
    expect(viewport(renderToStaticMarkup(<ScrollArea fade>rows</ScrollArea>))).toMatch(/\bscroll-fade\b/)
    expect(viewport(renderToStaticMarkup(<ScrollArea>rows</ScrollArea>))).not.toMatch(/\bscroll-fade\b/)
  })
})
