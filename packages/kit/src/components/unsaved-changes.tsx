"use client"

import * as React from "react"
import {
  answerDiscard,
  clearSaving,
  clearUnsaved,
  guardLeave,
  isAsking,
  markSaving,
  markUnsaved,
  registerPrompt,
  sameValue,
  watchUnload,
  watchUnsaved,
} from "../lib/unsaved-changes"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./alert-dialog"
import { useKitStrings } from "./kit-provider"

interface UnsavedChangesOptions {
  /** The surface the edits belong to. Without one, only a route change or an unload leaves the form. */
  scope?: string
  /** What "discard" runs: the form's reset. */
  discard?: () => void
}

/** Counts a form of your own as having edits while `dirty` is true. `useFormDraft` does it by itself. */
function useUnsavedChanges(dirty: boolean, { scope, discard }: UnsavedChangesOptions = {}): void {
  const latest = React.useRef(discard)
  latest.current = discard
  React.useEffect(() => {
    if (!dirty) return
    const id = markUnsaved(scope ?? null, () => latest.current?.())
    return () => clearUnsaved(id)
  }, [dirty, scope])
}

/** Holds every leave of `scope` while `saving` is true, for a save the dialog around it can't see. */
function useSaving(saving: boolean, scope: string): void {
  React.useEffect(() => {
    if (!saving) return
    const id = markSaving(scope)
    return () => clearSaving(id)
  }, [saving, scope])
}

interface FormDraftOptions<T> {
  /** The surface the form belongs to; forms that are left together share it. A form gets its own by default. */
  scope?: string
  /** What Save would send, from a draft (trimmed, parsed): typing the stored value back is no edit then. */
  normalize?: (value: T) => unknown
}

interface FormDraft<T> {
  /** What the controls show and edit. */
  draft: T
  setDraft: React.Dispatch<React.SetStateAction<T>>
  /** Merges fields into an object. */
  patch: (partial: Partial<T>) => void
  /** The stored value the draft is compared with. */
  baseline: T
  dirty: boolean
  /** Back to the stored value. */
  reset: () => void
  /** Makes a value the stored one and the draft. */
  adopt: (next: T) => void
  /**
   * Runs a save. `send` gets the draft and resolves with the stored value, or null if nothing was
   * stored. What the person changed meanwhile stays, as an edit, whatever it is and whenever the page
   * takes the new value over. If `send` throws, so does `save`, and nothing changes.
   */
  save: (send: (draft: T) => Promise<T | null>) => Promise<void>
  /** For `useGuardedClose`. */
  scope: string
}

/**
 * A form's draft beside the value it was loaded from. When `initial` changes (compared by value), a
 * form without edits follows it, and one with edits keeps the person's text. A failed save changes
 * nothing.
 */
function useFormDraft<T>(initial: T, options: FormDraftOptions<T> = {}): FormDraft<T> {
  const ownScope = React.useId()
  const scope = options.scope ?? `form${ownScope}`
  const normalize = options.normalize ?? ((value: T) => value)
  const [state, setState] = React.useState(() => ({ draft: initial, baseline: initial, seen: initial, saves: 0 }))

  // Taken over while rendering: no frame shows the old stored value beside the new one.
  let current = state
  if (!sameValue(initial, state.seen)) {
    // While a save runs, the old value typed back is an edit too, not a form without one.
    const clean = state.saves === 0 && sameValue(normalize(state.draft), normalize(state.baseline))
    current = { ...state, draft: clean ? initial : state.draft, baseline: initial, seen: initial }
    setState(current)
  }
  const latest = React.useRef(current.draft)
  latest.current = current.draft
  const dirty = current.saves > 0 || !sameValue(normalize(current.draft), normalize(current.baseline))

  const setDraft = React.useCallback<React.Dispatch<React.SetStateAction<T>>>(
    (next) => setState((s) => ({ ...s, draft: typeof next === "function" ? (next as (prev: T) => T)(s.draft) : next })),
    []
  )
  const patch = React.useCallback(
    (partial: Partial<T>) => setState((s) => ({ ...s, draft: Object.assign({}, s.draft, partial) })),
    []
  )
  const reset = React.useCallback(() => setState((s) => ({ ...s, draft: s.baseline })), [])
  // `seen` stays: a caller that never loads again must not have its old value read as a new one.
  const adopt = React.useCallback((next: T) => setState((s) => ({ ...s, draft: next, baseline: next })), [])
  const save = React.useCallback(async (send: (draft: T) => Promise<T | null>) => {
    const sent = latest.current
    let answer: T | null = null
    setState((s) => ({ ...s, saves: s.saves + 1 }))
    try {
      answer = await send(sent)
    } finally {
      const stored = answer
      setState((s) => ({
        ...s,
        saves: s.saves - 1,
        ...(stored !== null && { draft: sameValue(s.draft, sent) ? stored : s.draft, baseline: stored }),
      }))
    }
  }, [])

  useUnsavedChanges(dirty, { scope, discard: reset })
  return { draft: current.draft, baseline: current.baseline, setDraft, patch, dirty, reset, adopt, save, scope }
}

/**
 * A dialog's close that asks first while a form in `scope` has edits, and does nothing while a save
 * runs there. Give it to the dialog's `onOpenChange` and to its Cancel button; after a save, call the
 * plain close. `locked` holds it for a save of the dialog's own.
 */
function useGuardedClose(onClose: () => void, scope: string, { locked = false }: { locked?: boolean } = {}): () => void {
  const latest = React.useRef({ onClose, locked })
  latest.current = { onClose, locked }
  return React.useCallback(() => {
    if (!latest.current.locked) void guardLeave(() => latest.current.onClose(), scope)
  }, [scope])
}

/**
 * The one question about edits that aren't saved, asked for every leave, and the browser's own before
 * the page unloads. Mount it once, at the root of the app; of two, the first asks. Escape and the
 * cancel button keep editing.
 */
function UnsavedChangesPrompt() {
  const t = useKitStrings()
  const own = React.useRef({}).current
  const asking = React.useSyncExternalStore(watchUnsaved, () => isAsking(own), () => false)
  React.useEffect(() => registerPrompt(own), [own])
  React.useEffect(() => watchUnload(window), [])
  // The dialog that asked is no parent of this one, and would act on the same Escape.
  React.useEffect(() => {
    if (!asking) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return
      event.preventDefault()
      event.stopImmediatePropagation()
      answerDiscard(false)
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [asking])
  return (
    <AlertDialog open={asking} onOpenChange={(open) => !open && answerDiscard(false)}>
      <AlertDialogContent data-unsaved-prompt="">
        <AlertDialogHeader>
          <AlertDialogTitle>{t.discardTitle}</AlertDialogTitle>
          <AlertDialogDescription>{t.discardBody}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t.keepEditing}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => answerDiscard(true)}>
            {t.discardChanges}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export {
  UnsavedChangesPrompt,
  useFormDraft,
  useGuardedClose,
  useSaving,
  useUnsavedChanges,
  type FormDraft,
  type FormDraftOptions,
  type UnsavedChangesOptions,
}
export {
  confirmDiscard,
  discardUnsaved,
  guardLeave,
  hasUnsaved,
  joinUnsavedRegistry,
  type UnsavedRegistry,
} from "../lib/unsaved-changes"
