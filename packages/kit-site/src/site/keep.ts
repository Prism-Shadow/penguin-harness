import * as React from "react"

/** A promise that says its value once it has it, so `React.use` reads it without a pause. */
type Kept<T> = Promise<T> & { status?: "pending" | "fulfilled" | "rejected"; value?: T; reason?: unknown }

const kept = new Map<string, Kept<unknown>>()

/**
 * Loads a thing once and keeps it under a name. Somebody who asks for one that failed has it loaded again;
 * a page that is only drawn again (`useKept`) has not asked.
 */
export function keep<T>(name: string, load: () => Promise<T>): Promise<T> {
  const there = kept.get(name) as Kept<T> | undefined
  if (there && there.status !== "rejected") return there
  const next: Kept<T> = load()
  next.status = "pending"
  next.then(
    (value) => Object.assign(next, { status: "fulfilled", value }),
    (reason) => Object.assign(next, { status: "rejected", reason })
  )
  kept.set(name, next)
  return next
}

/** What failed is asked for again by the next page that needs it. */
export function forgetFailed() {
  for (const [name, one] of kept) if (one.status === "rejected") kept.delete(name)
}

/**
 * What `keep` has, or a pause of the page until it has it. One that failed stays failed however often the
 * page is drawn: with a new try each time the page would wait for ever, and nobody would hear of it.
 */
export const useKept = <T>(name: string, load: () => Promise<T>) => React.use((kept.get(name) as Kept<T> | undefined) ?? keep(name, load))
