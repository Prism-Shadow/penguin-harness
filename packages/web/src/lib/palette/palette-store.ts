/**
 * The search palette's open state and its sources, as a module-level store: anything may open the
 * panel — ⌘K, ⌘⇧P, the sidebar's Search row, a page — without a provider between them.
 *
 * Two hosts draw the panel. The shell's (web-app/palette/shell-palette.tsx), inside the signed-in
 * layout, has the Project, its Sessions and its machines, and draws every source. The root's
 * (rescue/palette.tsx), beside the route tree, draws commands only, and only while no shell host
 * is mounted: before sign-in, on a bare page, or over the rescue panel when the shell crashed.
 */
import { useEffect, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import type { PaletteOpenOptions, PaletteSource, PaletteTab } from "./palette-types";

export interface PaletteState {
  open: boolean;
  tab: PaletteTab;
  query: string;
  /** Bumped by each opening that names a tab or text, so the panel starts over on it. */
  opening: number;
}

let state: PaletteState = { open: false, tab: "all", query: "", opening: 0 };
/** What had focus when the panel opened: where closing it returns. */
let trigger: HTMLElement | null = null;
const listeners = new Set<() => void>();
/** Closed, and still fading from the screen with the keyboard in its field. */
let leaving = false;
export const paletteLeaving = () => leaving;
const afterwards = new Set<() => void>();
/** Puts the caret in the drawn panel's field; null while no panel is drawn. */
let takeCaret: (() => void) | null = null;

function set(next: PaletteState): void {
  state = next;
  for (const fn of [...listeners]) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/**
 * Opens the panel on `scope` (a filter tab, `all` by default) with `query` typed: the sidebar's
 * Search row, a page. It never closes the panel. Called while the panel is open, it starts over
 * on the tab or text this call names, or, naming neither, only puts the caret back in the field.
 */
export function openPalette(options: PaletteOpenOptions = {}): void {
  if (state.open && options.scope === undefined && options.query === undefined) {
    takeCaret?.();
    return;
  }
  if (!state.open && typeof document !== "undefined") {
    const active = document.activeElement;
    // Reopened from a row's action, the panel's own field had the focus as it closed: keep the
    // element that opened the panel the first time.
    const ownField = active instanceof HTMLElement && active.closest("[cmdk-root]") !== null;
    if (!ownField)
      trigger = active instanceof HTMLElement && active !== document.body ? active : null;
  }
  leaving = false;
  afterwards.clear();
  // Drawn, and its field focused, before the press that asked for it is over. Left to itself the
  // dialog moves the focus some frames later, and the keys until then are the composer's: the
  // first letters land in the draft, and an Enter sends it.
  flushSync(() =>
    set({
      open: true,
      tab: options.scope ?? "all",
      query: options.query ?? "",
      opening: state.opening + 1,
    }),
  );
  // Not as the field mounts: the dialog notes what had the focus then, to give it back.
  takeCaret?.();
}

/** The drawn panel's field, by how it takes the caret. Returns the way to withdraw it. */
export function hostPaletteField(focus: () => void): () => void {
  takeCaret = focus;
  return () => {
    if (takeCaret === focus) takeCaret = null;
  };
}

export function closePalette(): void {
  if (!state.open) return;
  leaving = true;
  set({ ...state, open: false });
}

/**
 * Closes the panel unused (Escape, its chord, a press beside it): the caret is back where it was
 * before the press is over. Left until the panel has faded, the letters typed meanwhile would be
 * lost in its field. A chosen row closes it with `closePalette`: what is typed then is for the
 * page the row leads to, which takes the caret itself.
 */
export function dismissPalette(): void {
  // The dialog holds the focus for as long as it is drawn open.
  flushSync(closePalette);
  paletteTrigger()?.focus();
}

/** The closed panel has left the screen: whoever waited for the keyboard has it now. */
export function paletteGone(): void {
  if (!leaving) return;
  leaving = false;
  const waiting = [...afterwards];
  afterwards.clear();
  for (const fn of waiting) fn();
}

/**
 * Runs `fn` at once, or, while a closed panel is still on its way out, when it has gone: a page
 * the palette opened comes on screen under the fading panel, whose field still has the caret.
 * Opening the panel again drops the wait. Returns the way to call it off.
 */
export function afterPalette(fn: () => void): () => void {
  if (!leaving) {
    fn();
    return () => undefined;
  }
  afterwards.add(fn);
  return () => void afterwards.delete(fn);
}

/** A chord's toggle: opens on `options`, or closes the panel when it is already open. */
export function togglePalette(options: PaletteOpenOptions = {}): void {
  if (state.open) dismissPalette();
  else openPalette(options);
}

export function paletteState(): PaletteState {
  return state;
}

export function usePaletteState(): PaletteState {
  return useSyncExternalStore(subscribe, paletteState, paletteState);
}

/** The element to give focus back to once the panel has closed, when it is still on the page. */
export function paletteTrigger(): HTMLElement | null {
  return trigger !== null && trigger.isConnected ? trigger : null;
}

// ---------------------------------------------------------------------------------------------
// The shell host

let shellHosts = 0;

/** Whether a shell host is mounted; the root host stands down while one is. */
export function useShellPaletteHosted(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => shellHosts > 0,
    () => false,
  );
}

/** Marks the shell host mounted for the caller's lifetime. */
export function useHostShellPalette(): void {
  useEffect(() => {
    shellHosts += 1;
    for (const fn of [...listeners]) fn();
    return () => {
      shellHosts -= 1;
      for (const fn of [...listeners]) fn();
    };
  }, []);
}

// ---------------------------------------------------------------------------------------------
// Sources other modules add (settings, the App Center)

let added: readonly PaletteSource[] = [];

/** Adds a source to the shell's panel until the returned function is called. */
export function registerPaletteSource(source: PaletteSource): () => void {
  added = [...added.filter((s) => s.id !== source.id), source];
  for (const fn of [...listeners]) fn();
  return () => {
    if (!added.includes(source)) return;
    added = added.filter((s) => s !== source);
    for (const fn of [...listeners]) fn();
  };
}

export function addedPaletteSources(): readonly PaletteSource[] {
  return added;
}

export function useAddedPaletteSources(): readonly PaletteSource[] {
  return useSyncExternalStore(subscribe, addedPaletteSources, addedPaletteSources);
}
