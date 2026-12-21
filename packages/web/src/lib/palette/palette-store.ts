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
import type { PaletteOpenOptions, PaletteSource, PaletteTab } from "./palette-types";

export interface PaletteState {
  open: boolean;
  tab: PaletteTab;
  query: string;
  /** Bumped by each opening, so the panel starts over even when it was already open. */
  opening: number;
}

let state: PaletteState = { open: false, tab: "all", query: "", opening: 0 };
/** What had focus when the panel opened: where closing it returns. */
let trigger: HTMLElement | null = null;
const listeners = new Set<() => void>();

function set(next: PaletteState): void {
  state = next;
  for (const fn of [...listeners]) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/**
 * Opens the panel on `scope` (a filter tab, `all` by default) with `query` typed. Called while it
 * is open, it starts over on what this call names.
 */
export function openPalette(options: PaletteOpenOptions = {}): void {
  if (!state.open && typeof document !== "undefined") {
    const active = document.activeElement;
    trigger = active instanceof HTMLElement && active !== document.body ? active : null;
  }
  set({
    open: true,
    tab: options.scope ?? "all",
    query: options.query ?? "",
    opening: state.opening + 1,
  });
}

export function closePalette(): void {
  if (state.open) set({ ...state, open: false });
}

/** A chord's toggle: opens on `options`, or closes the panel when it is already open. */
export function togglePalette(options: PaletteOpenOptions = {}): void {
  if (state.open) closePalette();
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
