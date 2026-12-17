// @vitest-environment jsdom
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { HandIcon } from "lucide-react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { AgentAvatar, Avatar, AvatarBadge, AvatarFallback } from "../src/components/avatar"
import { EntityIcon } from "../src/components/entity-icon"
import { ModelSelectorLogo } from "../src/components/model-selector"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from "../src/components/dropdown-menu"
import { Status, StatusIcon, StatusLabel } from "../src/components/status"
import { Tree, TreeItem, TreeItemLabel } from "../src/components/tree"

let host: HTMLDivElement
let root: Root

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollIntoView ??= () => {}
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

function show(node: ReactNode) {
  act(() => root.render(node))
}

it("keeps an Agent's color on image failure, then tries the next revision", () => {
  const face = (src?: string) => (
    <AgentAvatar id="reviewer" src={src} size={18}>
      <AvatarBadge />
    </AgentAvatar>
  )
  const mascot = () => host.querySelector('[data-slot="agent-mascot"]')
  show(face())
  const identity = mascot()!.outerHTML
  expect(host.querySelector<HTMLElement>("[data-agent-avatar]")!.style.width).toBe("18px")
  show(face("broken.png"))
  expect(mascot()).toBeNull()
  act(() => { host.querySelector("img")!.dispatchEvent(new Event("error")) })
  expect(mascot()!.outerHTML).toBe(identity)
  expect(host.querySelector('[data-slot="avatar-badge"]')).toBeTruthy()
  show(face("new.png"))
  expect(host.querySelector("img")!.getAttribute("src")).toBe("new.png")
  show(<AgentAvatar id="planner" size={18} />)
  expect(mascot()!.outerHTML).not.toBe(identity)
})

it("draws a glyph, never a letter, for a person, a group, a provider and an app with no image", () => {
  show(
    <>
      <Avatar><AvatarFallback /></Avatar>
      <Avatar><AvatarFallback kind="group" /></Avatar>
      <Avatar><AvatarFallback><HandIcon /></AvatarFallback></Avatar>
      <ModelSelectorLogo provider="OpenAI" />
      <ModelSelectorLogo provider="Acme"><svg data-own="" /></ModelSelectorLogo>
      <EntityIcon seed="wb_corpus" />
      <EntityIcon seed="wb_corpus" />
      <EntityIcon />
      <EntityIcon kind="provider" />
    </>
  )
  expect(host.textContent).toBe("")
  const fallbacks = [...host.querySelectorAll('[data-slot="avatar-fallback"]')]
  expect(fallbacks.map((f) => f.getAttribute("data-kind"))).toEqual(["person", "group", "person"])
  expect(fallbacks[0]!.querySelector('[data-slot="avatar-glyph"]')!.classList.contains("lucide-user-round")).toBe(true)
  expect(fallbacks[1]!.querySelector('[data-slot="avatar-glyph"]')!.classList.contains("lucide-users-round")).toBe(true)
  expect(fallbacks[2]!.querySelector('[data-slot="avatar-glyph"]')).toBeNull()
  const logos = [...host.querySelectorAll('[data-slot="model-selector-logo"]')]
  expect(logos[0]!.querySelector('[data-slot="model-selector-logo-glyph"]')).toBeTruthy()
  expect(logos[1]!.querySelector('[data-slot="model-selector-logo-glyph"]')).toBeNull()
  expect(logos[1]!.querySelector("[data-own]")).toBeTruthy()
  const icons = [...host.querySelectorAll<HTMLElement>('[data-slot="entity-icon"]')]
  expect(icons[0]!.outerHTML).toBe(icons[1]!.outerHTML)
  expect(icons[0]!.hasAttribute("data-tinted")).toBe(true)
  expect(icons[0]!.style.getPropertyValue("--pk-entity-hue")).not.toBe("")
  expect(icons[2]!.hasAttribute("data-tinted")).toBe(false)
  expect(icons[3]!.querySelector("svg")!.classList.contains("lucide-box")).toBe(true)
})

it("draws a chosen Lucide icon on a chosen tone, the seeded tile's family", () => {
  show(
    <>
      <EntityIcon icon={HandIcon} tone="teal" />
      <EntityIcon seed="wb_corpus" icon={HandIcon} />
      <EntityIcon seed="wb_corpus" />
    </>
  )
  const icons = [...host.querySelectorAll<HTMLElement>('[data-slot="entity-icon"]')]
  expect(icons[0]!.hasAttribute("data-tinted")).toBe(true)
  expect(icons[0]!.style.getPropertyValue("--pk-entity-hue")).toBe("195")
  const glyph = icons[0]!.querySelector('[data-slot="entity-icon-glyph"]')!
  expect(glyph.classList.contains("lucide-hand")).toBe(true)
  expect(glyph.classList.contains("pk-entity-icon-glyph")).toBe(true)
  // A chosen icon keeps the seed's tint; the seed's drawing is what it replaces.
  expect(icons[1]!.style.getPropertyValue("--pk-entity-hue")).toBe(icons[2]!.style.getPropertyValue("--pk-entity-hue"))
  expect(icons[1]!.querySelector("svg")!.classList.contains("lucide-hand")).toBe(true)
})

it("draws a Lucide id on demand, and the seeded drawing for an id Lucide does not have", async () => {
  show(
    <>
      <EntityIcon icon="chart-column" tone="green" />
      <EntityIcon seed="wb_corpus" icon="no-such-icon" />
      <EntityIcon seed="wb_corpus" />
    </>
  )
  await vi.waitFor(() => {
    const icons = host.querySelectorAll('[data-slot="entity-icon"]')
    expect(icons[0]!.querySelector("svg")).toBeTruthy()
    expect(icons[1]!.querySelector("svg")).toBeTruthy()
  })
  const icons = [...host.querySelectorAll<HTMLElement>('[data-slot="entity-icon"]')]
  expect(icons[0]!.style.getPropertyValue("--pk-entity-hue")).toBe("150")
  const drawn = icons[0]!.querySelector('[data-slot="entity-icon-glyph"]')!
  expect(drawn.classList.contains("pk-entity-icon-glyph")).toBe(true)
  // The unknown id falls back to exactly what the seed alone draws.
  expect(icons[1]!.innerHTML).toBe(icons[2]!.innerHTML)
})

it("keeps a custom status glyph in the surrounding status tone", () => {
  show(
    <Status status="warning">
      <StatusIcon glyph={HandIcon} />
      <StatusLabel>Awaiting consent</StatusLabel>
    </Status>
  )
  const icon = host.querySelector('[data-slot="status-icon"]')!
  expect(icon.classList.contains("lucide-hand")).toBe(true)
  expect(icon.classList.contains("pk-status-tone-warning")).toBe(true)
  expect(host.textContent).toBe("Awaiting consent")
})

it("moves the drop target without changing the selected row or opening a branch", () => {
  const tree = (target: string | null) => (
    <Tree defaultValue="a">
      {["a", "b"].map((item) => (
        <TreeItem key={item} value={item} branch>
          <TreeItemLabel dropTarget={target === item}>{item}</TreeItemLabel>
        </TreeItem>
      ))}
    </Tree>
  )
  show(tree("a"))
  expect(host.querySelector("[data-drop-target]")?.textContent).toBe("a")
  show(tree("b"))
  expect(host.querySelectorAll("[data-drop-target]")).toHaveLength(1)
  expect(host.querySelector("[data-drop-target]")?.textContent).toBe("b")
  expect(host.querySelector("[data-selected]")?.textContent).toBe("a")
  expect(host.querySelector('[aria-expanded="true"]')).toBeNull()
  show(tree(null))
  expect(host.querySelector("[data-drop-target]")).toBeNull()
})

it("positions an open menu from a virtual anchor without a trigger", async () => {
  const getBoundingClientRect = vi.fn(() => new DOMRect(74, 96, 18, 16))
  const onPick = vi.fn()
  await act(async () => {
    root.render(
      <DropdownMenu open>
        <DropdownMenuContent anchor={{ getBoundingClientRect }}>
          <DropdownMenuItem onClick={onPick}>Copy</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  })
  expect(getBoundingClientRect).toHaveBeenCalled()
  expect(host.querySelector('[data-slot="dropdown-menu-trigger"]')).toBeNull()
  await act(async () => document.querySelector<HTMLElement>('[role="menuitem"]')!.click())
  expect(onPick).toHaveBeenCalledOnce()
})
