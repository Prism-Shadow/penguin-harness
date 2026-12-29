import assert from "node:assert/strict"
import { afterEach, test } from "node:test"

import { copyText } from "../../src/site/copy-text.ts"

/** Safari's rule: a write counts only while the press is being answered, before anything was awaited. */
function press(run, { items = true } = {}) {
  let within = true
  let on = null
  const allowed = () => within || Promise.reject(new Error("NotAllowedError"))
  globalThis.ClipboardItem = items ? class { constructor(parts) { this.parts = parts } } : undefined
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      clipboard: {
        write: async ([item]) => {
          await allowed()
          on = await (await item.parts["text/plain"]).text()
        },
      },
    },
  })
  const later = async (text) => {
    try {
      await allowed()
      on = text
      return true
    } catch {
      return false
    }
  }
  const answer = run(later)
  within = false
  return answer.then((ok) => ({ ok, on }))
}
const loaded = (text) => new Promise((done) => setTimeout(done, 5, text))
const own = Object.getOwnPropertyDescriptor(globalThis, "navigator")
afterEach(() => {
  delete globalThis.ClipboardItem
  if (own) Object.defineProperty(globalThis, "navigator", own)
})

test("a text that is loaded after the press is copied under Safari's rule", async () => {
  assert.deepEqual(await press((later) => copyText(loaded("code"), later)), { ok: true, on: "code" })
})

test("a browser without ClipboardItem gets the text once it is there", async () => {
  let got
  const result = await press(() => copyText(loaded("code"), async (text) => ((got = text), true)), { items: false })
  assert.equal(result.ok, true)
  assert.equal(got, "code")
})

test("a text that does not load is not said to be copied", async () => {
  const failed = new Promise((_, no) => setTimeout(no, 5, new Error("offline")))
  assert.deepEqual(await press((later) => copyText(failed, later)), { ok: false, on: null })
})
