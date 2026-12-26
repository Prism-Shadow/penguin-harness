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
  InsetGroup,
  InsetGroupContent,
  InsetGroupDescription,
  InsetGroupFooter,
  InsetGroupFootnote,
  InsetGroupLabel,
} from "../src/components/inset-group"
import { Item, ItemActions, ItemContent, ItemNext, ItemTitle } from "../src/components/item"
import {
  SettingsHero,
  SettingsHeroDescription,
  SettingsHeroMedia,
  SettingsHeroTitle,
} from "../src/components/settings-hero"
import { Select, SelectTrigger, SelectValue } from "../src/components/select"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  sidebarMenuButtonVariants,
} from "../src/components/sidebar"

function doc(html: string) {
  const host = document.createElement("div")
  host.innerHTML = html
  return host
}

describe("ItemNext", () => {
  it("draws the count, then one hidden arrow, outside the row's actions", () => {
    const row = doc(
      renderToStaticMarkup(
        <Item render={<a href="/memory" />}>
          <ItemContent><ItemTitle>Memory</ItemTitle></ItemContent>
          <ItemNext>4</ItemNext>
        </Item>
      )
    )
    const next = row.querySelector("a > [data-slot=item-next]")!
    expect(next.textContent).toBe("4")
    expect(next.lastElementChild!.tagName.toLowerCase()).toBe("svg")
    expect(next.querySelectorAll("svg[aria-hidden]")).toHaveLength(1)
    expect(row.querySelector("[data-slot=item-actions]")).toBeNull()
  })
})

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

  it("puts rows in the card and the footnote under it", () => {
    const html = renderToStaticMarkup(
      <InsetGroup>
        <InsetGroupLabel>Only you</InsetGroupLabel>
        <InsetGroupDescription>Follows your account.</InsetGroupDescription>
        <InsetGroupContent>
          <Item>
            <ItemContent><ItemTitle>Language</ItemTitle></ItemContent>
            <ItemActions>English</ItemActions>
          </Item>
          <Item>
            <ItemContent><ItemTitle>Currency</ItemTitle></ItemContent>
            <ItemActions>USD</ItemActions>
          </Item>
        </InsetGroupContent>
        <InsetGroupFootnote>Amounts are stored in USD.</InsetGroupFootnote>
      </InsetGroup>,
    )
    const root = doc(html).querySelector("[data-slot=inset-group]")!
    const card = root.querySelector("[data-slot=inset-group-content]")!
    expect([...card.children].map((row) => row.getAttribute("data-slot"))).toEqual(["item", "item"])
    expect(root.querySelector("h2")?.textContent).toBe("Only you")
    expect([...root.children].map((el) => el.getAttribute("data-slot"))).toEqual([
      "inset-group-label",
      "inset-group-description",
      "inset-group-content",
      "inset-group-footnote",
    ])
    expect(card.querySelector("[data-slot=inset-group-footnote]")).toBeNull()
    expect(root.lastElementChild?.getAttribute("data-slot")).toBe("inset-group-footnote")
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

describe("SelectTrigger variant", () => {
  const trigger = (variant?: "plain") =>
    doc(
      renderToStaticMarkup(
        <Select value="en" items={[{ value: "en", label: "English" }]}>
          <SelectTrigger {...(variant ? { variant } : {})} aria-label="Language">
            <SelectValue />
          </SelectTrigger>
        </Select>,
      ),
    ).querySelector("[data-slot=select-trigger]")!

  it("draws the up-and-down chevrons on a plain trigger", () => {
    const plain = trigger("plain")
    expect(plain.getAttribute("data-variant")).toBe("plain")
    expect(plain.querySelector("svg")?.getAttribute("class")).toContain("lucide-chevrons-up-down")
  })

  it("keeps the single chevron on a default trigger", () => {
    const field = trigger()
    expect(field.getAttribute("data-variant")).toBe("default")
    expect(field.querySelector("svg")?.getAttribute("class")).toContain("lucide-chevron-down")
  })
})

describe("SidebarMenuButton filled", () => {
  it("adds the filled recipe", () => {
    expect(sidebarMenuButtonVariants({ variant: "filled" })).toContain("pk-sidebar-menu-button-variant-filled")
    expect(sidebarMenuButtonVariants({})).not.toContain("filled")
  })
})

describe("SidebarMenu indicator", () => {
  const menu = (indicator: boolean) =>
    doc(
      renderToStaticMarkup(
        <SidebarProvider>
          <SidebarMenu indicator={indicator}>
            <SidebarMenuItem>
              <SidebarMenuButton variant="filled" isActive>General</SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarProvider>,
      ),
    ).querySelector("[data-slot=sidebar-menu]")!

  it("puts one hidden fill before the rows", () => {
    const list = menu(true)
    const fill = list.firstElementChild!
    expect(fill.className).toContain("pk-sidebar-menu-indicator")
    expect(fill.getAttribute("aria-hidden")).toBe("true")
    expect(list.querySelectorAll(".pk-sidebar-menu-indicator")).toHaveLength(1)
  })

  it("draws no fill without it", () => {
    expect(menu(false).querySelector(".pk-sidebar-menu-indicator")).toBeNull()
  })

  it("marks a compact menu, and gives a compact row its recipe", () => {
    const html = renderToStaticMarkup(
      <SidebarProvider>
        <SidebarMenu compact>
          <SidebarMenuItem>
            <SidebarMenuButton size="compact">Chat</SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarProvider>,
    )
    const list = doc(html).querySelector("[data-slot=sidebar-menu]")!
    expect(list.hasAttribute("data-compact")).toBe(true)
    expect(list.querySelector("button")!.className).toContain("pk-sidebar-menu-button-size-compact")
  })
})
