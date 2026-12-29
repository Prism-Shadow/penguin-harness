import * as React from "react"

/** A promise that says its value once it has it, so `React.use` reads it without a pause. */
type Kept<T> = Promise<T> & { status?: "pending" | "fulfilled" | "rejected"; value?: T; reason?: unknown }

const kept = new Map<string, Kept<unknown>>()

/** Loads a thing once and keeps it under a name. One that failed is asked for again. */
export function keep<T>(name: string, load: () => Promise<T>): Promise<T> {
  const there = kept.get(name) as Kept<T> | undefined
  if (there) return there
  const next: Kept<T> = load()
  next.status = "pending"
  next.then(
    (value) => Object.assign(next, { status: "fulfilled", value }),
    (reason) => {
      Object.assign(next, { status: "rejected", reason })
      kept.delete(name)
    }
  )
  kept.set(name, next)
  return next
}

/** What `keep` has, or a pause of the page until it has it. */
export const useKept = <T>(name: string, load: () => Promise<T>) => React.use(keep(name, load))
