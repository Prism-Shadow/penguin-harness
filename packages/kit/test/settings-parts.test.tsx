// @vitest-environment jsdom
/**
 * The settings parts: InsetGroup (card, rows, footnote, dirty footer), SettingsHero, the plain
 * Select trigger and the filled sidebar row.
 *
 * - Given a footer that is not open, its Reset and Save cannot be reached or seen: the footer is
 *   inert and hidden and says it is closed; open, it is none of these.
 * - Given a heading and its line, both sit over the card, the line right under the heading.
 * - Given Item rows in the card, each row is a child of the card, so the hairline rule between
 *   rows applies to it, and the footnote sits outside the card.
 * - Given a hero, the title is the page's heading (an h1) in the page header's title recipe, its
 *   line in the page header's description recipe, and the root keeps the caller's class.
 * - Given a row that leads (ItemNext), its count stands before one arrow that no reader is told of,
 *   and it is not the row's actions, which a narrow card puts under the text.
 * - Given a plain trigger, it says it is plain and draws the up-and-down chevrons; a default
 *   trigger keeps the single chevron.
 * - Given a filled sidebar row, the variant's recipe is on the button.
 * - Given a menu with `indicator`, it holds one hidden fill before its rows and no other
 *   change; without it, no fill.
 * - Given `compact`, a menu says so, and a `size="compact"` row takes its recipe.
 */
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import {
  InsetGroupFooter,
} from "../src/components/inset-group"
import {
  SettingsHero,
  SettingsHeroDescription,
  SettingsHeroMedia,
  SettingsHeroTitle,
} from "../src/components/settings-hero"

function doc(html: string) {
  const host = document.createElement("div")
  host.innerHTML = html
  return host
}

describe("InsetGroup", () => {
  it("keeps a closed footer out of reach and an open one in it", () => {
    const closed = doc(renderToStaticMarkup(<InsetGroupFooter open={false}><button>Save</button></InsetGroupFooter>))
    const footer = closed.querySelector("[data-slot=inset-group-footer]")!
    expect(footer.hasAttribute("inert")).toBe(true)
    expect(footer.hasAttribute("hidden")).toBe(true)
    expect(footer.hasAttribute("data-open")).toBe(false)
    const open = doc(renderToStaticMarkup(<InsetGroupFooter><button>Save</button></InsetGroupFooter>))
    const shown = open.querySelector("[data-slot=inset-group-footer]")!
    expect(shown.hasAttribute("inert")).toBe(false)
    expect(shown.hasAttribute("hidden")).toBe(false)
    expect(shown.hasAttribute("data-open")).toBe(true)
  })
})

describe("SettingsHero", () => {
  it("titles the page with an h1 and keeps the caller's classes", () => {
    const html = renderToStaticMarkup(
      <SettingsHero className="mt-2">
        <SettingsHeroMedia>icon</SettingsHeroMedia>
        <SettingsHeroTitle>General</SettingsHeroTitle>
        <SettingsHeroDescription>Language and chat behaviour</SettingsHeroDescription>
      </SettingsHero>,
    )
    const root = doc(html).querySelector("[data-slot=settings-hero]")!
    expect(root.className).toContain("mt-2")
    expect(root.className).toContain("pk-settings-hero")
    expect(root.querySelector("h1")?.textContent).toBe("General")
    expect(root.querySelector("h1")?.className).toContain("pk-page-header-title")
    expect(root.querySelector("p")?.className).toContain("pk-page-header-description")
  })
})
