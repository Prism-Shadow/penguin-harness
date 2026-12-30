import * as React from "react"

/**
 * Whether the site answers, and whether it is still the version this page is of: after a new one went
 * out, the files of the old one are gone.
 */
export async function askSite(): Promise<"same" | "new" | "away"> {
  try {
    const answer = await fetch(import.meta.env.BASE_URL, { cache: "no-store", signal: AbortSignal.timeout(5000) })
    if (!answer.ok) return "away"
    const entry = document.querySelector('script[type="module"][src]')?.getAttribute("src")
    return entry && !(await answer.text()).includes(entry) ? "new" : "same"
  } catch {
    return "away"
  }
}

type Load<T> = () => Promise<T>
const here = new WeakMap<Load<unknown>, unknown>()
/** Where each file that failed was asked for. */
const failedAt = new WeakMap<Load<unknown>, string>()
let time = 0

const files = new Map<string, Promise<string[]>>()
/** Fetches a built file, once, before what waits in the browser's queue; tells which files it imports. */
function needsOf(address: string) {
  const asked =
    files.get(address) ??
    fetch(address, { priority: "high" }).then(async (answer) => {
      if (!answer.ok) throw new Error(`${address} ${answer.status}`)
      return [...(await answer.text()).matchAll(/(?:from|import)\s?"(\.\/[^"]+\.js)"/g)].map(([, file]) => new URL(file, address).href)
    })
  files.set(address, asked)
  asked.catch(() => files.delete(address))
  return asked
}

/**
 * Fetches a built file and the files it can't do without, the ones the page has left out. Chromium keeps a
 * file that failed as an `import` for the life of the page, also for the others that share it: so a file is
 * imported only once all of them are here. They then come from the browser's store.
 */
async function bring(address: string, asked = new Set<string>()): Promise<void> {
  if (asked.has(address)) return
  asked.add(address)
  const needs = await needsOf(address)
  const has = new Set(performance.getEntriesByType("resource").flatMap((file) => ((file as PerformanceResourceTiming).responseStatus === 0 ? [] : [file.name])))
  await Promise.all(needs.filter((file) => files.has(file) || !has.has(file)).map((file) => bring(file, asked)))
}

/** The file a built `() => import("./file.js")` asks for; in development there is no such file. */
const fileOf = (load: Load<unknown>) => (import.meta.env.PROD ? /import\("(\.\/[^"]+\.js)"\)/.exec(String(load))?.[1] : undefined)

/** Fetches built files before they are asked for: `names`, with a space between them. Whether they came is found out later. */
export function fetchEarly(names: string) {
  if (import.meta.env.PROD) for (const name of names.split(" ")) needsOf(new URL(name, import.meta.url).href).catch(() => {})
}

/**
 * An `import()` that can be tried again. Where one fails after all, the next try goes to the file by
 * another address, since the same one isn't asked for again.
 */
async function ask<T>(load: Load<T>): Promise<T> {
  const file = fileOf(load)
  if (file) await bring(new URL(file, import.meta.url).href)
  for (let tried = false; ; tried = true) {
    const at = failedAt.get(load)
    try {
      const value = at ? ((await import(/* @vite-ignore */ `${at}${at.includes("?") ? "&" : "?"}again=${++time}`)) as T) : await load()
      here.set(load, value)
      return value
    } catch (error) {
      const address = /https?:\/\/\S+/.exec(String(error))?.[0].replace(/[?&]again=\d+$/, "")
      if (address) failedAt.set(load, address)
      if (!file || tried) throw file ? new Stuck(String(error)) : error
    }
  }
}

/** All its files are here, and still the browser won't import them: it holds on to a failure, until the page is loaded anew. */
class Stuck extends Error {}

/** How often the line came back. */
let back = 0
if (typeof window !== "undefined") window.addEventListener("online", () => back++)

/** Why a part didn't come. "new": the site has a new version, which has no such file. "stuck": it can come only to a page loaded anew. */
export type Failed = "new" | "stuck" | "other"

/** A part of a page that comes in a file of its own: what is in it, or that it didn't come and why, and a way to ask again. */
export function useAsked<T>(load: Load<T> | undefined) {
  const [, told] = React.useReducer((n: number) => n + 1, 0)
  const failed = React.useRef<{ load: Load<T>; why: Failed }>(undefined)
  const again = React.useCallback(async () => {
    if (!load) return
    // The line can come back while a try still fails: nobody would hear of it later, so it is tried again.
    for (let before = -1; before !== back; ) {
      before = back
      await ask(load).then(
        () => ((failed.current = undefined), (before = back)),
        async (error) => {
          const site = await askSite()
          failed.current = { load, why: site === "new" ? "new" : site === "same" && error instanceof Stuck ? "stuck" : "other" }
        }
      )
    }
    told()
  }, [load])
  React.useEffect(() => {
    if (load && !here.has(load)) void again()
  }, [load, again])
  return { value: load && (here.get(load) as T | undefined), failed: failed.current && failed.current.load === load ? failed.current.why : undefined, again }
}
