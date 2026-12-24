/**
 * The sidebar's transparency over the macOS material: a value of this device, kept in its storage
 * and never in the account (what is behind the window differs by computer). It lives on <html> as
 * one property that the kit's theme-pack.css mixes the sidebar's tint and quiet ink by; the
 * pre-paint script sets it before the first frame. It is not the background picture's
 * transparency (state/background.tsx), and never on together with a picture.
 */
import { useSyncExternalStore } from "react";
import {
  DEFAULT_SIDEBAR_CLARITY,
  SIDEBAR_CLARITY_KEY,
  SIDEBAR_CLARITY_PROPERTY,
  readSidebarClarity,
  sidebarClarityValue,
} from "@prismshadow/penguin-ui/boot";

export { DEFAULT_SIDEBAR_CLARITY } from "@prismshadow/penguin-ui/boot";

const root = () => document.documentElement;

function stored(): number {
  try {
    return readSidebarClarity(localStorage);
  } catch {
    return DEFAULT_SIDEBAR_CLARITY;
  }
}

let current: number | undefined;
const listeners = new Set<() => void>();

function paint(clarity: number): void {
  if (clarity === DEFAULT_SIDEBAR_CLARITY) root().style.removeProperty(SIDEBAR_CLARITY_PROPERTY);
  else root().style.setProperty(SIDEBAR_CLARITY_PROPERTY, sidebarClarityValue(clarity));
}

function take(clarity: number): void {
  current = clarity;
  paint(clarity);
  for (const listener of listeners) listener();
}

const HELD = "--sidebar-held";

/**
 * The sidebar as it would be at this value, without setting it; null shows what is set again. Only
 * the window's shell is told, which lays the tint: a value on <html> restyles the whole page, which
 * takes longer than a frame of a drag has. The quiet ink follows once the value is set.
 */
export function showSidebarClarity(clarity: number | null): void {
  const shell = document.querySelector<HTMLElement>(".pk-app-shell");
  if (clarity === null) shell?.style.removeProperty(HELD);
  else shell?.style.setProperty(HELD, sidebarClarityValue(clarity));
}

const onStorage = (event: StorageEvent) => {
  // Another window of the app; a null key is storage emptied as a whole.
  if (event.key === SIDEBAR_CLARITY_KEY || event.key === null) take(stored());
};

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

/** The value set on this device, 0 (opaque) to 100. */
export function useSidebarClarity(): number {
  return useSyncExternalStore(subscribe, () => (current ??= stored()));
}

/** Sets and keeps it. Throws, with nothing changed, when the browser cannot store it. */
export function setSidebarClarity(clarity: number): void {
  if (clarity === DEFAULT_SIDEBAR_CLARITY) localStorage.removeItem(SIDEBAR_CLARITY_KEY);
  else localStorage.setItem(SIDEBAR_CLARITY_KEY, String(clarity));
  take(clarity);
}

const MARK = "data-vibrancy";

function subscribeMaterial(listener: () => void): () => void {
  const seen = new MutationObserver(listener);
  seen.observe(root(), { attributes: true, attributeFilter: [MARK] });
  return () => seen.disconnect();
}

/** Whether the macOS material lies behind the sidebar now (web-app/window-material.ts). */
export function useSidebarMaterial(): boolean {
  return useSyncExternalStore(subscribeMaterial, () => root().hasAttribute(MARK));
}
