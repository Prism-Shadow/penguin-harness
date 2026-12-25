// The quote start that Agents build from, its page against its own server part.
// Given fields nobody has filled in, the paper has no hint of them on it.
// Given words, lines or prices somebody entered, they are still there after the example is cleared,
// a finished quote is opened, a product changes, an undo, and a save from a second window.
import fs from "node:fs/promises"
import path from "node:path"
import { build } from "esbuild"
// @ts-expect-error jsdom comes without types here
import { JSDOM } from "jsdom"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

const kit = path.join(import.meta.dirname, "..")
const start = path.join(kit, "../../plugins/agent-development/skills/penguin-plugin/starts/document")

const line = { id: "a", name: "Oak shelf", detail: "", price: 1280, count: 2 }
const empty = {
  id: "q", currency: "USD", number: "", from: "", fromContact: "", to: "", toContact: "",
  date: "2026-12-25", until: "2027-01-24", tax: 0, note: "", lines: [line],
}
const HINTS = {
  en: ["Your company", "Address, phone, email", "Customer", "Contact, address", "Number", "Tax 0%", "Add a note"],
  zh: ["你的公司", "地址、电话、邮箱", "客户名称", "联系人、地址", "编号", "税 0%", "添加备注"],
}

let page: string
let server: string
beforeAll(async () => {
  // As the app's window runs it, with the language around it that the window gives.
  const file = path.join(start, "ui/app.tsx")
  const source = (await fs.readFile(file, "utf8")).replace(
    /^createRoot\((.*)\)\.render\(<App \/>\);$/m,
    "createRoot($1).render(<KitProvider locale={document.documentElement.lang as KitLocale}><App /><Toaster /></KitProvider>);"
  )
  const made = await build({
    stdin: { contents: `import { KitProvider, Toaster } from "@prismshadow/penguin-kit";\n${source}`, loader: "tsx", resolveDir: path.dirname(file) },
    bundle: true, write: false, format: "iife", jsx: "automatic", logLevel: "error", outdir: "out",
    nodePaths: [path.join(kit, "node_modules")],
    alias: { "@prismshadow/penguin-kit": path.join(kit, "src/index.ts") },
    define: { "process.env.NODE_ENV": '"production"', "import.meta.url": '"http://localhost/"' },
    loader: { ".css": "empty", ".woff2": "empty" },
  })
  page = made.outputFiles.find((one) => one.path.endsWith(".js"))!.text
  const part = await build({ entryPoints: [path.join(start, "index.ts")], bundle: true, write: false, format: "esm", logLevel: "error" })
  server = `data:text/javascript,${encodeURIComponent(part.outputFiles[0]!.text)}`
}, 60_000)

type Answer = { status?: number; body?: unknown }
let state: any
let handle: (req: object) => Promise<Answer>
const windows: any[] = []
beforeEach(async () => {
  state = null
  const host = { getState: () => state, setState: async (next: unknown) => void (state = structuredClone(next)) }
  const { default: made } = await import(server)
  const { main } = made.modules.Workbench.create({ use: { host } }).api
  handle = (req) => main.handle({ query: {}, ...req })
})
afterEach(() => {
  for (const window of windows.splice(0)) window.close()
})
const put = (book: object) => handle({ method: "PUT", path: "/book", body: { version: 0, base: book, book } })
/** The quote with this number, wherever it is kept. */
const quote = (number: string) => [state.book.quote, ...state.book.earlier].find((one: any) => one.number === number)

/** A window with the page, and what a person does in it. */
async function open(lang: "en" | "zh" = "en") {
  const { window } = new JSDOM(`<html lang="${lang}"><body><div id="root"></div></body></html>`, {
    url: "http://localhost/ui/", runScripts: "outside-only", pretendToBeVisual: true,
  })
  windows.push(window)
  class Watcher {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(window, {
    ResizeObserver: Watcher,
    IntersectionObserver: Watcher,
    PointerEvent: window.MouseEvent,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    fetch: async (url: string, init?: { method?: string; body?: string }) => {
      const said = await handle({ method: init?.method ?? "GET", path: url.replace("../api", ""), body: init?.body && JSON.parse(init.body) })
      return { ok: (said.status ?? 200) < 300, status: said.status ?? 200, json: async () => structuredClone(said.body) }
    },
  })
  Object.defineProperty(window, "crypto", { value: crypto })
  window.Element.prototype.scrollIntoView = () => {}
  window.Element.prototype.getAnimations = () => []
  window.eval(page)
  const { document } = window
  await vi.waitFor(() => expect(document.querySelector("table")).not.toBeNull(), 10_000)

  const find = (name: string | RegExp): any =>
    [...document.querySelectorAll("button, [role=menuitem]")].find((one: any) => {
      const said = (one.getAttribute("aria-label") ?? one.textContent).trim()
      return typeof name === "string" ? said === name : name.test(said)
    })
  const enter = (field: any, text: string) => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(field, text)
    field.dispatchEvent(new window.Event("input", { bubbles: true }))
  }
  return {
    window,
    text: () => document.body.textContent as string,
    has: (name: string | RegExp) => find(name) !== undefined,
    async press(name: string | RegExp) {
      await vi.waitFor(() => expect(find(name), String(name)).toBeDefined(), 3000)
      const button = find(name)
      for (const kind of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"])
        button.dispatchEvent(new window.MouseEvent(kind, { bubbles: true, cancelable: true, button: 0 }))
      await new Promise((done) => setTimeout(done, 60))
    },
    /** Writes over a text of the sheet, found by what it says now. */
    async write(now: string, text: string) {
      const place = () => [...document.querySelectorAll("[data-slot=editable-text]")].find((one: any) => one.textContent.includes(now)) as any
      await vi.waitFor(() => expect(place(), now).toBeDefined(), 3000)
      const field = place()
      field.querySelector("button").click()
      await vi.waitFor(() => expect(field.querySelector("input, textarea")).not.toBeNull(), 3000)
      const input = field.querySelector("input, textarea")
      enter(input, text)
      input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
      await vi.waitFor(() => expect(field.textContent).toContain(text), 3000)
    },
    async fill(id: string, text: string) {
      await vi.waitFor(() => expect(document.getElementById(id), id).not.toBeNull(), 3000)
      const field = document.getElementById(id)
      field.focus()
      enter(field, text)
      field.blur()
    },
    /** Until it has saved: half a second after the last change. */
    saved: () => new Promise((done) => setTimeout(done, 750)),
    /** Its words: all of them, or those on the paper. */
    words(paper: boolean) {
      const found: string[] = []
      const walk = document.createTreeWalker(document.getElementById("root"), 4)
      while (walk.nextNode()) {
        const at = walk.currentNode.parentElement
        if (at.closest(".sr-only") || (paper && at.closest("[class~='print:hidden']"))) continue
        found.push(walk.currentNode.textContent.trim())
      }
      return found
    },
  }
}

describe("on paper", () => {
  it.each(["en", "zh"] as const)("an empty field prints nothing (%s)", async (lang) => {
    await put({ products: [line], quote: empty, earlier: [] })
    const it = await open(lang)
    // On the screen they are there, so the test looks for words that exist.
    expect(it.words(false)).toEqual(expect.arrayContaining(HINTS[lang]))
    expect(it.words(true).filter((word) => HINTS[lang].includes(word))).toEqual([])
    // Nor the word above a customer nobody has named.
    expect(it.words(true)).not.toContain({ en: "For", zh: "客户" }[lang])
    expect(it.words(true)).toContain("Oak shelf")
  })

  it("what is filled in is there", async () => {
    const texts = { number: "Q-7", from: "North Office", fromContact: "Pier 1", to: "Ada", toContact: "Pier 2", note: "Thank you" }
    await put({ products: [line], quote: { ...empty, ...texts, tax: 13 }, earlier: [] })
    const it = await open()
    expect(it.words(true)).toEqual(expect.arrayContaining([...Object.values(texts), "For", "Tax 13%"]))
  })
})

describe("nothing somebody entered is lost", () => {
  /** The example's quote made out to a real customer, and the next one begun. */
  async function acme() {
    const it = await open()
    await it.write("Example customer", "Acme Ltd")
    await it.press("New")
    await it.saved()
    return it
  }

  it("clearing the example leaves a quote for a real customer whole", async () => {
    const it = await acme()
    await it.press("Remove the example")
    await it.saved()
    expect(quote("Q-001")).toMatchObject({ to: "Acme Ltd", from: "Example company", tax: 13 })
    expect(quote("Q-001").lines.map((one: any) => one.count)).toEqual([6, 3, 2, 2])
    expect(state.book.products).toEqual([])
  })

  it("a finished quote keeps its price when the product changes", async () => {
    const it = await acme()
    await it.press("Earlier")
    await it.press(/^Q-001/)
    if (it.has("Back to the new quote")) await it.press("Back to the new quote")
    await it.press(/^More for .Printer paper/)
    await it.press("Edit")
    await it.fill("price", "9.99")
    await it.press("Save")
    await it.saved()
    expect(state.book.products[0].price).toBe(9.99)
    expect(quote("Q-001").lines[0].price).toBe(6.5)
  })

  it("a copy of a finished quote is a new one, with today's prices", async () => {
    const it = await acme()
    await it.press("Earlier")
    await it.press(/^Q-001/)
    await it.press("Copy as new quote")
    await it.write("Acme Ltd", "Beta Ltd")
    await it.saved()
    expect(state.book.quote).toMatchObject({ number: "Q-002", to: "Beta Ltd" })
    expect(state.book.quote.lines).toHaveLength(4)
    expect(quote("Q-001").to).toBe("Acme Ltd")
  })

  it("undo of a new quote keeps what was typed since", async () => {
    const it = await acme()
    await it.write("Customer", "Beta Ltd")
    await it.press("Undo")
    await it.saved()
    expect(state.book.quote).toMatchObject({ number: "Q-001", to: "Acme Ltd" })
    expect(state.book.earlier.map((one: any) => one.to)).toEqual(["Beta Ltd"])
  })

  it("undo of a removal puts back the product and its line, and nothing else", async () => {
    const it = await open()
    await it.press(/^More for .Ballpoint/)
    await it.press("Remove")
    await it.write("Example customer", "Beta Ltd")
    await it.press("Undo")
    await it.saved()
    expect(state.book.quote.to).toBe("Beta Ltd")
    expect(state.book.products.map((one: any) => one.name)[1]).toBe("Ballpoint pens")
    expect(state.book.quote.lines.map((one: any) => one.count)).toEqual([6, 3, 2, 2])
  })

  it("undo of clearing the example keeps what was typed since", async () => {
    const it = await open()
    await it.press("Remove the example")
    await it.write("Customer", "Beta Ltd")
    await it.press("Undo")
    await it.saved()
    expect(state.book.quote).toMatchObject({ to: "Beta Ltd", from: "Example company", tax: 13 })
    expect(state.book.products).toHaveLength(8)
    expect(state.book.quote.lines).toHaveLength(4)
  })

  it("two windows: both quotes are kept, and the later window says so", async () => {
    const [first, second] = [await open(), await open()]
    await first.write("Example customer", "Ada")
    await first.saved()
    await second.write("Example company", "North Office")
    await second.saved()
    expect(state.book.quote).toMatchObject({ from: "North Office", to: "Example customer" })
    expect(state.book.earlier).toMatchObject([{ from: "Example company", to: "Ada" }])
    expect(second.text()).toContain("Another window changed this quote too.")
  })

  it("two windows: a product added in one and a price changed in the other both stay", async () => {
    const [first, second] = [await open(), await open()]
    await first.press(/^More for .Printer paper/)
    await first.press("Edit")
    await first.fill("price", "9.99")
    await first.press("Save")
    await first.saved()
    await second.press("Add product")
    await second.fill("name", "Oak shelf")
    await second.fill("price", "1280")
    await second.press("Save")
    await second.saved()
    expect(state.book.products).toHaveLength(9)
    expect(state.book.products[0].name).toBe("Oak shelf")
    expect(state.book.products[1].price).toBe(9.99)
  })

  /** What the server makes of two saves that both began from this book. */
  async function both(base: object, first: object, second: object) {
    await put(base)
    await handle({ method: "PUT", path: "/book", body: { version: 1, base, book: first } })
    return (await handle({ method: "PUT", path: "/book", body: { version: 1, base, book: second } })).body as any
  }

  it("two windows: words on a quote without customer and products are kept too", async () => {
    const blank = { ...empty, lines: [] }
    const base = { products: [], quote: blank, earlier: [] }
    const { book, moved } = await both(
      base,
      { ...base, quote: { ...blank, from: "North Office", note: "By courier" } },
      { ...base, quote: { ...blank, toContact: "Pier 2" } }
    )
    expect(moved).toBe(true)
    expect(book.quote.toContact).toBe("Pier 2")
    expect(book.earlier).toMatchObject([{ from: "North Office", note: "By courier" }])
  })

  it("two windows: an empty quote that was only begun isn't kept", async () => {
    const quote = { ...empty, from: "North Office", to: "Ada" }
    const begun = { ...quote, id: "r", to: "", lines: [] }
    const base = { products: [], quote, earlier: [] }
    const { book, moved } = await both(base, { ...base, quote: begun, earlier: [quote] }, { ...base, quote: { ...quote, to: "Beta" } })
    expect(moved).toBe(false)
    expect(book.quote.to).toBe("Beta")
    expect(book.earlier).toMatchObject([{ to: "Ada" }])
    // The finished one and the one still written on are two quotes from here on.
    expect(book.quote.id).not.toBe(book.earlier[0].id)
  })

  it("a text on the new quote survives opening an earlier one", async () => {
    const it = await acme()
    await it.write("Example company", "North Office")
    await it.press("Earlier")
    await it.press(/^Q-001/)
    await it.saved()
    expect(JSON.stringify(state.book)).toContain("North Office")
    expect(quote("Q-001").from).toBe("Example company")
  })

  it("a change stays that is made while a window loads the book again", async () => {
    const it = await open()
    await it.write("Example customer", "Ada")
    await it.saved()
    const { fetch } = it.window
    it.window.fetch = async (...asked: unknown[]) => {
      const answer = await fetch(...asked)
      await new Promise((done) => setTimeout(done, 300))
      return answer
    }
    it.window.dispatchEvent(new it.window.Event("focus"))
    await it.write("Example company", "North Office")
    await it.saved()
    await it.saved()
    expect(state.book.quote).toMatchObject({ from: "North Office", to: "Ada" })
  })

  it("the page stays when loading the book again fails", async () => {
    const it = await open()
    await it.write("Example customer", "Ada")
    await it.saved()
    it.window.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) })
    it.window.dispatchEvent(new it.window.Event("focus"))
    await it.saved()
    expect(it.text()).toContain("Ada")
  })

  it("the example comes beside a line of one's own, not in its place", async () => {
    const own = { ...empty, number: "Q-001", lines: [{ ...line, name: "My chair" }] }
    await put({ products: [], quote: own, earlier: [] })
    const it = await open()
    if (it.has("See an example")) await it.press("See an example")
    await it.saved()
    expect(state.book.quote.lines).toMatchObject([{ name: "My chair" }])
    // The product is gone, but its line can still be taken off.
    expect(it.has(/^More for .My chair/)).toBe(true)
  })

  it("a text still in its field goes out when the page closes", async () => {
    const it = await open()
    const field = it.window.document.querySelector("[data-slot=editable-text] button")
    field.click()
    await vi.waitFor(() => expect(it.window.document.querySelector("[data-slot=editable-text] input, [data-slot=editable-text] textarea")).not.toBeNull())
    const input = it.window.document.querySelector("[data-slot=editable-text] input, [data-slot=editable-text] textarea")
    input.focus()
    Object.getOwnPropertyDescriptor(it.window.HTMLInputElement.prototype, "value")!.set!.call(input, "North Office")
    input.dispatchEvent(new it.window.Event("input", { bubbles: true }))
    it.window.dispatchEvent(new it.window.Event("pagehide"))
    await vi.waitFor(() => expect(state?.book.quote.from).toBe("North Office"), 400)
  })
})
