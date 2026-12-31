/**
 * The home page in a real browser, as it was built (`dist/`), when something doesn't come.
 *
 * Given the page is open and the line drops,
 * When the reader asks for an app's code, or comes to an app that isn't loaded yet,
 * Then its own place says so and the page stays; and with the line back, it comes.
 *
 * Given a file that several apps share fails,
 * Then "Try again" brings it too, though a browser doesn't ask twice for one it was told to import.
 *
 * Given the line drops just as an app's files, already fetched, are imported,
 * Then no second try can help in this page, and the button loads the page again.
 *
 * Given the first app isn't loaded yet,
 * Then the first words and buttons are there without it, and no chart came with the page.
 *
 * Given a slow line,
 * Then the first app's files stand before the fonts, which a Chinese page has by the dozen.
 *
 * Given one app's file fails alone,
 * Then only its place says so, and "Try again" really asks for it again.
 *
 * Given a new version of the site went out while the page was open,
 * Then an app that isn't loaded yet says that the site was updated, and its button loads the page again.
 *
 * Given a page of the site doesn't come,
 * Then the site starts again only if a new version is out.
 *
 * Given the Gallery frames the Web App, which is no page of this site,
 * Then the app is shown once it has drawn something.
 *
 * Given somebody wants no motion,
 * Then the roast's curve is drawn, and falls once the flame is out.
 *
 * Given the reader jumps away from an Agent's page and straight back,
 * Then it goes on with its work.
 *
 * Given somebody uses the keyboard,
 * When a button they press goes away in the lease,
 * Then the focus goes on in the box.
 *
 * Given the pointer or a finger is over an Agent's talk that is at its end,
 * When the reader scrolls on, down or up,
 * Then the page goes on.
 *
 * Given the pointer rests on something that scrolls inside an app,
 * When the wheel goes on turning,
 * Then the page goes on after it.
 *
 * Given any width and the largest texts,
 * Then the lease's page is no higher than the window, however long its talk gets.
 *
 * Given an app isn't there yet, or doesn't come,
 * Then its place is already as high as the app will be, and nothing below it moves.
 *
 *   node --test scripts/home-page.browser.test.mjs
 *   SLOWER=12 node --test scripts/home-page.browser.test.mjs   as on a machine 12 times slower
 */
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { after, before, test } from "node:test"

import { chromium } from "@playwright/test"
import { preview } from "vite"

const SLOWER = Number(process.env.SLOWER ?? 1)
const site = path.resolve(import.meta.dirname, "..")
const assets = path.join(site, "dist/assets")
/** The built app with a text that only one app has; the sheet's copy of its code has the text too, and needs no other file. */
const fileWith = (text) => fs.readdirSync(assets).find((f) => /^app-.*\.js$/.test(f) && fs.readFileSync(path.join(assets, f), "utf8").includes(text) && needs(f).size > 1)

/** The files a built file can't do without. */
const needs = (file, all = new Set()) => {
  if (all.has(file)) return all
  all.add(file)
  for (const [, next] of fs.readFileSync(path.join(assets, file), "utf8").matchAll(/(?:from|import)\s?"\.\/([^"]+\.js)"/g)) needs(next, all)
  return all
}

/**
 * The built files are kept by the browser, as public/_headers has it on the site; Vite's own server says otherwise.
 * Not the entry: without a line a frame's page fails as a whole, but Playwright still lets its document through.
 */
const kept = {
  name: "kept",
  configurePreviewServer: ({ middlewares }) =>
    void middlewares.use((req, res, next) => {
      const write = res.writeHead
      if (/^\/assets\/(?!index-)/.test(req.url)) res.writeHead = (code, headers) => write.call(res, code, { ...headers, "Cache-Control": "public, max-age=31536000, immutable" })
      next()
    }),
}

let server, browser, origin
before(async () => {
  server = await preview({ root: site, logLevel: "silent", plugins: [kept], preview: { port: 0, host: "127.0.0.1" } })
  origin = `http://127.0.0.1:${server.httpServer.address().port}`
  browser = await chromium.launch({ channel: "chromium" })
})
after(async () => {
  await browser?.close()
  await server?.close()
})

async function open(t, at = "/?lang=en", options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options })
  t.after(() => context.close())
  const page = await context.newPage()
  if (SLOWER > 1) await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: SLOWER })
  await page.goto(origin + at)
  await page.locator("[data-page]").first().waitFor()
  await page.evaluate(() => (window.first = true))
  return { context, page }
}
const stays = async (page) => assert.ok(await page.evaluate(() => window.first === true), "the page was loaded anew")
/** Scrolls as a hand does, until the place is on screen. */
const goTo = (page, selector) =>
  page.evaluate(async (selector) => {
    const box = document.querySelector("#site-page")
    for (let i = 0; i < 80; i++) {
      const away = document.querySelector(selector).getBoundingClientRect().top - 80
      if (Math.abs(away) < 4) break
      box.scrollTop += Math.min(500, away)
      await new Promise((done) => setTimeout(done, 40))
    }
  }, selector)

test("without a line, the code says so in its sheet and comes when the line is back", async (t) => {
  const { context, page } = await open(t)
  await context.setOffline(true)
  await page.getByRole("button", { name: "See the code" }).first().click()
  await page.getByRole("alert").getByText("The code didn’t load").waitFor()
  await page.getByRole("button", { name: "Try again" }).click()
  await page.getByText("It still didn’t load.").waitFor()
  await stays(page)
  await context.setOffline(false)
  await page.locator("[data-slot=sheet-content]").getByText("AppTitleRow").first().waitFor()
  await stays(page)
})

test("without a line, an app further down says so in its place", async (t) => {
  const { context, page } = await open(t)
  await page.locator("[data-first] [data-slot=message-scroller]").waitFor()
  await context.setOffline(true)
  await goTo(page, "[data-without-saying]")
  await page.locator("[data-without-saying] [data-not-here=app]").waitFor()
  assert.ok((await page.locator("[data-not-here=app]").count()) > 1)
  for (const words of await page.locator("[data-not-here=app]").all()) {
    const [top, title] = await words.evaluate((el) => [el, el.querySelector("[data-slot=empty-title]")].map((e) => e.getBoundingClientRect().top))
    assert.ok(title - top < 120, `what is said stands ${title - top} px down in its place`)
  }
  await stays(page)
  await context.setOffline(false)
  await page.frameLocator("[data-without-saying] iframe").getByText("Yirgacheffe").waitFor()
  // Each place asks for its own app, and they come one after the other.
  await page.waitForFunction(() => !document.querySelector("[data-not-here]"))
  await stays(page)
})

test("a file that several apps share can fail and be asked for again", async (t) => {
  const { page } = await open(t)
  await page.locator("[data-first] [data-slot=message-scroller]").waitFor()
  const own = fileWith("Return notes")
  const home = needs(fs.readdirSync(assets).find((f) => /^home-.*\.js$/.test(f) && fs.readFileSync(path.join(assets, f), "utf8").includes("data-without-saying")))
  const shared = [...needs(own)].filter((f) => f !== own && !home.has(f))
  assert.ok(shared.some((f) => /^chart/.test(f)), "the page brought the charts along, before anybody comes near one")
  const names = new RegExp(`/assets/(${shared.join("|").replaceAll(".", "\\.")})`)
  const refuse = (route) => route.abort()
  await page.route(names, refuse)
  await goTo(page, "[data-app=returns]")
  await page.locator("[data-app=returns] [data-not-here=app]").waitFor()
  await page.unroute(names, refuse)
  await page.locator("[data-app=returns]").getByRole("button", { name: "Try again" }).click()
  await page.locator("[data-app=returns]").getByText("Why did returns go up?").waitFor()
  await stays(page)
})

test("an app the browser won't import any more comes with the page loaded anew", async (t) => {
  const { page } = await open(t)
  await page.locator("[data-first] [data-slot=message-scroller]").waitFor()
  // The line drops for a moment after the files were fetched, just as they are imported.
  const refuse = (route) => (route.request().resourceType() === "script" ? route.abort() : route.continue())
  await page.route("**/assets/chart*", refuse)
  await goTo(page, "[data-app=returns]")
  const again = page.waitForEvent("load")
  await page.locator("[data-app=returns]").getByRole("button", { name: "Load the page" }).click()
  await page.unroute("**/assets/chart*", refuse)
  await again
  // The browser says "load" before the page has drawn itself.
  await page.locator("[data-app=returns]").waitFor({ state: "attached" })
  await goTo(page, "[data-app=returns]")
  await page.locator("[data-app=returns]").getByText("Why did returns go up?").waitFor()
})

test("the first words and buttons don't wait for the app beside them", async (t) => {
  const page = await browser.newPage()
  t.after(() => page.close())
  let come
  const held = new Promise((done) => (come = done))
  await page.route(`**/${fileWith("Checkout alarm")}*`, async (route) => (await held, route.continue()))
  await page.goto(`${origin}/?lang=en`)
  await page.getByRole("link", { name: "Download PenguinHarness" }).first().waitFor()
  assert.equal(await page.locator("[data-first] [data-slot=message-scroller]").count(), 0)
  come()
  await page.locator("[data-first] [data-slot=message-scroller]").waitFor()
})

test("the first app's files are asked for before the fonts", async (t) => {
  const page = await browser.newPage()
  t.after(() => page.close())
  const asked = []
  page.on("request", (request) => asked.push(request.url().split("/").at(-1)))
  await page.goto(`${origin}/?lang=zh`)
  await page.locator("[data-first] [data-slot=message-scroller]").waitFor()
  const font = asked.findIndex((name) => /^misans.*woff2$/.test(name))
  const late = [...needs(fileWith("Checkout alarm"))].filter((name) => asked.indexOf(name) > font)
  assert.ok(font > 0, "no font was asked for")
  assert.deepEqual(late, [], "these wait behind the fonts of a Chinese page")
})

test("one file that fails takes only its own place, and is asked for again", async (t) => {
  const { page } = await open(t)
  const file = fileWith("Climb it again")
  let asked = 0
  const refuse = (route) => (asked++, route.abort())
  await page.route(`**/${file}*`, refuse)
  await goTo(page, "[data-app=wall]")
  await page.locator("[data-not-here=app]").waitFor()
  await page.getByRole("button", { name: "Try again" }).click()
  await page.getByText("It still didn’t load.").waitFor()
  assert.ok(asked > 1, "the second try asked for nothing")
  await page.unroute(`**/${file}*`, refuse)
  await page.getByRole("button", { name: "Try again" }).click()
  await page.getByRole("button", { name: "Climb it again" }).waitFor()
  await stays(page)
})

/** The site answers as a new version does: another entry script, and no file of the old one. */
const NEW = { contentType: "text/html", body: "<!doctype html><script type=module src=/assets/another.js></script>" }

test("after a new version, an app that isn't loaded yet says so and loads the page again", async (t) => {
  const { page } = await open(t)
  await page.route(`**/${fileWith("Climb it again")}*`, (route) => route.fulfill({ status: 404 }))
  await page.route(`${origin}/`, (route) => route.fulfill(NEW))
  await goTo(page, "[data-app=wall]")
  await page.getByText("The site was updated").waitFor()
  const again = page.waitForEvent("load")
  await page.getByRole("button", { name: "Load the page" }).click()
  await again
})

test("the Gallery shows the Web App in its frame", async (t) => {
  assert.ok(fs.existsSync(path.join(site, "dist/app/index.html")), "the framed app isn't built: node scripts/build-app.mjs")
  const { page } = await open(t, "/gallery/chat?lang=en", { viewport: { width: 1440, height: 900 } })
  await page.frameLocator("[data-gallery-frame]").locator("#root textarea, #root [contenteditable]").first().waitFor()
  const frame = page.locator("[data-gallery-frame]")
  await page.waitForFunction((el) => getComputedStyle(el).opacity === "1", await frame.elementHandle())
  // Each place asks for its own app, and they come one after the other.
  await page.waitForFunction(() => !document.querySelector("[data-not-here]"))
})

test("a page of the site that doesn't come starts the site again only after a new version", async (t) => {
  for (const isNew of [false, true]) {
    const { page } = await open(t)
    await page.route("**/assets/docs-page-*.js", (route) => route.abort())
    if (isNew) await page.route(`${origin}/`, (route) => route.fulfill(NEW))
    const again = isNew ? page.waitForEvent("load") : undefined
    await page.getByRole("link", { name: "Docs", exact: true }).click()
    if (isNew) await again
    else {
      await page.getByRole("heading", { name: "This page didn’t load" }).waitFor()
      await page.waitForTimeout(500)
      await stays(page)
    }
  }
})

test("without motion the roast's curve is drawn, and falls when the flame is out", async (t) => {
  const { page } = await open(t, "/?lang=en", { reducedMotion: "reduce" })
  await goTo(page, "[data-without-saying]")
  const app = page.frameLocator("[data-without-saying] iframe")
  await app.locator("[data-batch]").waitFor()
  const height = () => app.locator("[data-batch]").evaluate((path) => path.getBoundingClientRect().height)
  assert.ok((await height()) > 50)
  await goTo(page, "[data-step=error]")
  await app.getByText("The flame is out").waitFor()
  assert.match(await app.getByText("° a minute").textContent(), /^−/)
  assert.ok((await height()) > 50)
})

test("an Agent's page that was out of sight for a moment goes on", async (t) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  t.after(() => context.close())
  const page = await context.newPage()
  // On a busy machine the browser tells both in one call: what was, then what is.
  await page.addInitScript(() => {
    const Real = window.IntersectionObserver
    window.IntersectionObserver = class extends Real {
      constructor(tell, options) {
        super((entries, eye) => tell(entries.flatMap((e) => [{ target: e.target, isIntersecting: !e.isIntersecting, intersectionRatio: 1 - e.intersectionRatio, intersectionRect: e.intersectionRect, rootBounds: e.rootBounds }, e]), eye), options)
      }
    }
  })
  await page.goto(`${origin}/?lang=en`)
  await page.locator("[data-first] [data-slot=tool]").nth(1).waitFor({ timeout: 15_000 })
})

test("whoever looks at the lease's letter again by keyboard goes on in the box under it", async (t) => {
  const { page } = await open(t, "/?lang=en", { reducedMotion: "reduce" })
  await goTo(page, "[data-app=lease] > :last-child")
  const lease = page.locator("[data-app=lease]")
  await lease.locator("[data-decision=deny]").press("Enter")
  await lease.getByRole("button", { name: "Look at the letter again" }).press("Enter")
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Add a line to the letter")
})

/** A finger is moved point by point: on Linux the browser's own made-up finger goes down and never moves, on any page. */
async function scrollAt(cdp, how, x, y, far) {
  if (how === "mouse") return cdp.send("Input.synthesizeScrollGesture", { x, y, yDistance: far, gestureSourceType: how, speed: 1200 })
  const touch = (type, ...touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints })
  await touch("touchStart", { x, y })
  for (let part = 1; part <= 25; part++) {
    await touch("touchMove", { x, y: y + (far * part) / 25 })
    await new Promise((done) => setTimeout(done, 12))
  }
  await touch("touchEnd")
}

const TALKS = ["[data-first] > :last-child", "[data-app=lease] > :last-child", "[data-app=returns] > :last-child"]
const TALK = "[data-slot=message-scroller-viewport]"

for (const [how, viewport] of [["mouse", { width: 1440, height: 900 }], ["touch", { width: 390, height: 844 }], ["mouse", { width: 1280, height: 640 }]])
  test(`the page scrolls on over an Agent's talk: ${how}, ${viewport.width}`, async (t) => {
    const { context, page } = await open(t, "/?lang=en", { viewport, reducedMotion: "reduce", hasTouch: how === "touch" })
    const cdp = await context.newCDPSession(page)
    const top = () => page.evaluate(() => document.querySelector("#site-page").scrollTop)
    for (const app of TALKS) {
      await goTo(page, app)
      const talk = page.locator(app).locator(TALK)
      await talk.waitFor()
      for (const way of [-1, 1]) {
        await goTo(page, app)
        // At its end, or at its beginning.
        await talk.evaluate((el, way) => (el.scrollTop = way < 0 ? el.scrollHeight : 0), way)
        await page.waitForTimeout(300)
        const box = await talk.boundingBox()
        const before = await top()
        if (way > 0 && before < 100) continue
        await scrollAt(cdp, how, box.x + box.width / 2, Math.min(viewport.height - 60, box.y + box.height / 2), way * 250)
        await page.waitForTimeout(200)
        const moved = (await top()) - before
        assert.ok(moved * -way > 150, `${app}, ${way < 0 ? "down" : "up"}: the page moved ${moved} px`)
      }
    }
  })

for (const [width, height, text] of [[768, 1024, 16], [1440, 900, 16], [1280, 720, 20], [390, 844, 24]])
  test(`the wheel gets past whatever scrolls in an app: ${width}, text ${text}`, async (t) => {
    const { page } = await open(t, "/?lang=en", { viewport: { width, height } })
    // With motion: a list that is a fraction of a pixel too long then keeps the wheel for good.
    await page.evaluate((text) => (document.documentElement.style.fontSize = `${text}px`), text)
    const top = () => page.evaluate(() => document.querySelector("#site-page").scrollTop)
    for (const place of ["[data-first] > :last-child", ...["florist", "lease", "wall", "returns"].map((app) => `[data-app=${app}] > :last-child`)]) {
      await goTo(page, place)
      await page.locator(place).getByRole("button").first().waitFor()
      await page.waitForTimeout(500)
      const inner = await page.locator(place).evaluateHandle((el) => [...el.querySelectorAll("*")].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight))
      for (const [, box] of await inner.getProperties()) {
        const scroller = box.asElement()
        await scroller.evaluate((e) => e.scrollIntoView({ block: "center" }))
        const at = await scroller.boundingBox()
        await page.mouse.move(at.x + at.width / 2, Math.min(at.y + at.height / 2, height - 20))
        await page.waitForTimeout(700)
        const before = await top()
        let turns = 0
        while ((await top()) < before + 40 && turns++ < 20) (await page.mouse.wheel(0, 400), await page.waitForTimeout(150))
        assert.ok(turns < 20, `${place}: the page stands still over ${await scroller.evaluate((e) => `${e.tagName} ${e.className}`.slice(0, 80))}`)
      }
    }
  })

test("the lease's page has a height at every width and text size", async (t) => {
  for (const [width, text] of [[390, 16], [800, 16], [943, 16], [1000, 16], [1071, 16], [1152, 16], [1280, 20], [1440, 24], [1440, 16]]) {
    const { context, page } = await open(t, "/?lang=en", { viewport: { width, height: 900 }, reducedMotion: "reduce" })
    await page.evaluate((text) => (document.documentElement.style.fontSize = `${text}px`), text)
    const place = page.locator(TALKS[1])
    await goTo(page, TALKS[1])
    await place.locator(TALK).waitFor()
    // On a phone and in a tablet the paper stands over the talk, each with its own height.
    const { height } = await place.boundingBox()
    assert.ok(height < 66 * text, `${width} px, text ${text}: ${height} px high`)
    await context.close()
  }
})

test("an app's place is as high before the app is there as after", async (t) => {
  for (const [width, lang] of [[390, "zh"], [390, "en"], [600, "en"], [768, "zh"], [1000, "en"], [1440, "zh"]]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: "reduce" })
    t.after(() => context.close())
    const page = await context.newPage()
    let come
    const held = new Promise((done) => (come = done))
    await page.route(/\/assets\/app-[\w-]{8}\.js/, async (route) => (await held, route.continue()))
    await page.goto(`${origin}/?lang=${lang}`)
    await page.locator("[data-page=home]").waitFor()
    const places = ["[data-first] > :last-child", ...["florist", "lease", "wall", "returns"].map((app) => `[data-app=${app}] > :last-child`), "[data-without-saying] > :nth-child(2)"]
    const measure = async () => {
      const all = []
      for (const place of places) {
        await goTo(page, place)
        await page.waitForTimeout(150)
        // An app that needs more than its place would run into what follows.
        all.push(await page.locator(place).evaluate((el) => Math.max(el.offsetHeight, el.scrollHeight)))
      }
      return all
    }
    const before = await measure()
    come()
    for (const place of places.slice(0, 5)) {
      await goTo(page, place)
      await page.locator(place).getByRole("button").first().waitFor()
    }
    const after = await measure()
    assert.ok(before.every((height, i) => height > 400 && Math.abs(height - after[i]) <= 1), `${width} ${lang}: ${before.join(" ")} before, ${after.join(" ")} after`)
    await context.close()
  }
})
