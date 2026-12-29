import { useSyncExternalStore } from "react"

/** The document's answer to a query; undefined on a server. */
export const media = (query: string) =>
  typeof window === "undefined" ? undefined : window.matchMedia?.(query)

export function onMedia(query: string, changed: () => void): () => void {
  const list = media(query)
  list?.addEventListener("change", changed)
  return () => list?.removeEventListener("change", changed)
}

/** A hook that says whether `query` matches; `read` where something else is asked at its change. */
export function mediaHook(query: string, read = () => media(query)?.matches ?? false): () => boolean {
  const subscribe = (changed: () => void) => onMedia(query, changed)
  return () => useSyncExternalStore(subscribe, read, () => false)
}
