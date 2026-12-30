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

/**
 * An `import()` that can be tried again. Chromium keeps a failed one for the life of the page and fails
 * the same address without asking, so the next try goes to the file by another.
 */
async function ask<T>(load: Load<T>): Promise<T> {
  const at = failedAt.get(load)
  try {
    const value = at ? ((await import(/* @vite-ignore */ `${at}${at.includes("?") ? "&" : "?"}again=${++time}`)) as T) : await load()
    here.set(load, value)
    return value
  } catch (error) {
    const address = /https?:\/\/\S+/.exec(String(error))?.[0].replace(/[?&]again=\d+$/, "")
    if (address) failedAt.set(load, address)
    throw error
  }
}

/** Why a part didn't come. "new": the site has a new version, which has no such file. */
export type Failed = "new" | "other"

/** A part of a page that comes in a file of its own: what is in it, or that it didn't come and why, and a way to ask again. */
export function useAsked<T>(load: Load<T> | undefined) {
  const [, told] = React.useReducer((n: number) => n + 1, 0)
  const failed = React.useRef<{ load: Load<T>; why: Failed }>(undefined)
  const again = React.useCallback(async () => {
    if (!load) return
    await ask(load).then(
      () => (failed.current = undefined),
      async () => (failed.current = { load, why: (await askSite()) === "new" ? "new" : "other" })
    )
    told()
  }, [load])
  React.useEffect(() => {
    if (load && !here.has(load)) void again()
  }, [load, again])
  return { value: load && (here.get(load) as T | undefined), failed: failed.current && failed.current.load === load ? failed.current.why : undefined, again }
}
