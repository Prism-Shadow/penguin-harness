/**
 * The forms with edits that aren't saved yet, and the saves under way. Every way of leaving one asks
 * here first, so an app has one question and one card for it (components/unsaved-changes.tsx).
 *
 * A `scope` names the surface that is left as one: closing a dialog must not discard a draft on the
 * page under it. Without a scope, every form is meant, as when a route changes or the page unloads.
 * While a save runs in a scope, leaving that scope does nothing: it would offer to discard edits the
 * request is about to store.
 */
export interface UnsavedRegistry {
  /** Notes a form with edits; the handle is what `clearUnsaved` takes. */
  markUnsaved: (scope: string | null, discard: (() => void) | null) => symbol
  clearUnsaved: (id: symbol) => void
  hasUnsaved: (scope?: string) => boolean
  /** Forgets the forms first, then resets each: a leave that follows finds nothing to ask about. */
  discardUnsaved: (scope?: string) => void
  /** Notes a save under way; the handle is what `clearSaving` takes. */
  markSaving: (scope: string) => symbol
  clearSaving: (id: symbol) => void
  isSaving: (scope?: string) => boolean
  /** Asks, and resolves with `true` to discard. Two that ask at once share one card and its answer. */
  confirmDiscard: () => Promise<boolean>
}

type Entry = { id: symbol; scope: string | null; discard: (() => void) | null }

let forms: readonly Entry[] = []
let saves: readonly { id: symbol; scope: string }[] = []
let question: { answer: Promise<boolean>; settle: (discard: boolean) => void } | null = null
/** The mounted prompts, which can draw the card; the first of them does. */
let prompts: readonly object[] = []
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((listener) => listener())

const inScope = (entry: { scope: string | null }, scope: string | undefined) => scope === undefined || entry.scope === scope

const own: UnsavedRegistry = {
  markUnsaved(scope, discard) {
    const id = Symbol("unsaved")
    forms = [...forms, { id, scope, discard }]
    changed()
    return id
  },
  clearUnsaved(id) {
    if (!forms.some((form) => form.id === id)) return
    forms = forms.filter((form) => form.id !== id)
    changed()
  },
  hasUnsaved: (scope) => forms.some((form) => inScope(form, scope)),
  discardUnsaved(scope) {
    const dropped = forms.filter((form) => inScope(form, scope))
    if (dropped.length === 0) return
    forms = forms.filter((form) => !inScope(form, scope))
    changed()
    for (const form of dropped) form.discard?.()
  },
  markSaving(scope) {
    const id = Symbol("saving")
    saves = [...saves, { id, scope }]
    return id
  },
  clearSaving(id) {
    saves = saves.filter((save) => save.id !== id)
  },
  isSaving: (scope) => saves.some((save) => inScope(save, scope)),
  confirmDiscard() {
    if (question !== null) return question.answer
    // Nobody can ask: a leave that silently never happened would keep the person where they are.
    if (prompts.length === 0) return Promise.resolve(true)
    let settle: (discard: boolean) => void = () => {}
    const answer = new Promise<boolean>((resolve) => (settle = resolve))
    question = { answer, settle }
    changed()
    return answer
  },
}

let registry = own

/**
 * Lets the kit's forms join a registry an app has already, so that forms on either side are found by
 * a leave on the other. Call it once, before anything mounts; that app draws its own card then.
 */
export function joinUnsavedRegistry(other: UnsavedRegistry | null): void {
  registry = other ?? own
}

export const markUnsaved: UnsavedRegistry["markUnsaved"] = (scope, discard) => registry.markUnsaved(scope, discard)
export const clearUnsaved: UnsavedRegistry["clearUnsaved"] = (id) => registry.clearUnsaved(id)
export const markSaving: UnsavedRegistry["markSaving"] = (scope) => registry.markSaving(scope)
export const clearSaving: UnsavedRegistry["clearSaving"] = (id) => registry.clearSaving(id)
/** Whether a form has edits that aren't saved: in `scope`, or anywhere. */
export const hasUnsaved: UnsavedRegistry["hasUnsaved"] = (scope) => registry.hasUnsaved(scope)
/** Resets every form with edits, in `scope` or anywhere, without asking. */
export const discardUnsaved: UnsavedRegistry["discardUnsaved"] = (scope) => registry.discardUnsaved(scope)
/** Asks whether to discard, for a leave of the app's own making (a route blocker). */
export const confirmDiscard: UnsavedRegistry["confirmDiscard"] = () => registry.confirmDiscard()

/**
 * Leaves a surface: runs `action` at once when nothing in `scope` has edits, otherwise asks, and on
 * "discard" resets the forms before it runs. While a save runs in `scope` it does nothing. Resolves
 * with whether `action` ran.
 */
export async function guardLeave(action: () => void, scope?: string): Promise<boolean> {
  if (scope !== undefined && registry.isSaving(scope)) return false
  if (registry.hasUnsaved(scope)) {
    if (!(await registry.confirmDiscard())) return false
    registry.discardUnsaved(scope)
  }
  action()
  return true
}

/** For the prompt: whether the question is up and it is the one to draw it, or two would lie over each other. */
export const isAsking = (prompt: object) => question !== null && prompts[0] === prompt
export function watchUnsaved(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function answerDiscard(discard: boolean): void {
  const asked = question
  if (asked === null) return
  question = null
  changed()
  asked.settle(discard)
}

/** A prompt that goes while it asks answers "keep editing": nothing waits for a card that is gone. */
export function registerPrompt(prompt: object): () => void {
  prompts = [...prompts, prompt]
  return () => {
    prompts = prompts.filter((other) => other !== prompt)
    if (prompts.length === 0) answerDiscard(false)
    else changed()
  }
}

/** Has the browser ask before the page unloads, exactly as long as a form has edits. */
export function watchUnload(target: Pick<EventTarget, "addEventListener" | "removeEventListener">): () => void {
  const onBeforeUnload = (event: Event) => {
    event.preventDefault()
    // Some browsers still read this one.
    ;(event as BeforeUnloadEvent).returnValue = ""
  }
  let installed = false
  const sync = (dirty: boolean) => {
    if (dirty === installed) return
    installed = dirty
    if (dirty) target.addEventListener("beforeunload", onBeforeUnload)
    else target.removeEventListener("beforeunload", onBeforeUnload)
  }
  sync(forms.length > 0)
  const stop = watchUnsaved(() => sync(forms.length > 0))
  return () => {
    stop()
    sync(false)
  }
}

const isPlain = (value: object) => [Object.prototype, null].includes(Object.getPrototypeOf(value))

/**
 * Whether two form values are the same: arrays by element, sets by member, maps by entry, dates by
 * their time, plain objects by key, a missing key equal to `undefined`. Anything else, a `File` for
 * one, is the same only as itself: it has no keys that would tell two of them apart.
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b))
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, i) => sameValue(value, b[i]))
  if (a instanceof Set || b instanceof Set)
    return a instanceof Set && b instanceof Set && a.size === b.size && [...a].every((value) => b.has(value))
  if (a instanceof Map || b instanceof Map)
    return (
      a instanceof Map && b instanceof Map && a.size === b.size && [...a].every(([key, value]) => b.has(key) && sameValue(value, b.get(key)))
    )
  if (a instanceof Date && b instanceof Date) return Object.is(a.getTime(), b.getTime())
  if (!isPlain(a) || !isPlain(b)) return false
  const [left, right] = [a as Record<string, unknown>, b as Record<string, unknown>]
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((key) => sameValue(left[key], right[key]))
}
