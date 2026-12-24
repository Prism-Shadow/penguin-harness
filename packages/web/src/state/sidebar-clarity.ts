/**
 * The sidebar's transparency over the macOS material: a value of this device, kept in its storage
 * and never in the account (what is behind the window differs by computer). The pre-paint script
 * puts it on <html> before the first frame; the kit's theme-pack.css mixes the sidebar's tint and
 * quiet ink by it. A value on <html> restyles the whole page, which takes longer than a frame has,
 * so what is changed later goes to the two elements that wear it, through a stylesheet of its own:
 * they may be drawn anew. It is not the background picture's transparency (state/background.tsx),
 * and never on together with a picture.
 */
import { useSyncExternalStore } from "react";
import {
  DEFAULT_SIDEBAR_CLARITY,
  SIDEBAR_CLARITY_KEY,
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

/** What is set; read at the first use, when the pre-paint script has just painted the same. */
let current: number | undefined;
const now = () => (current ??= stored());
const listeners = new Set<() => void>();

let sheet: HTMLStyleElement | undefined;
let inkTimer: ReturnType<typeof setTimeout> | undefined;
/** How long after the last change the ink follows: a held arrow key changes it many times. */
const INK_REST_MS = 150;

/** Tint and ink as the stylesheet has them. */
function paint(tint: number, ink: number): void {
  if (sheet === undefined) {
    sheet = document.createElement("style");
    sheet.setAttribute("data-sidebar-clarity", "");
  }
  sheet.textContent =
    `.pk-app-shell{--sidebar-held:${sidebarClarityValue(tint)}}` +
    `[data-slot="sidebar"]{--sidebar-clarity:${sidebarClarityValue(ink)}}`;
  if (!sheet.isConnected) document.head.append(sheet);
}

const PART = "data-ink-part";
const INK = "--sidebar-clarity";
/** Elements restyled in one frame: 50 take about a millisecond. */
const PER_FRAME = 50;

/** The sidebar's rows and blocks, in groups that a frame can restyle. */
function inkGroups(): HTMLElement[][] {
  const groups: HTMLElement[][] = [];
  let room = 0;
  const cut = (el: Element) => {
    const size = el.querySelectorAll("*").length + 1;
    // A row stays whole: its colours are its own.
    if (size > PER_FRAME && el.children.length > 0 && !el.matches("[data-sidebar=menu-button]")) {
      for (const child of el.children) cut(child);
    } else if (el instanceof HTMLElement) {
      if (size > room) {
        groups.push([]);
        room = PER_FRAME;
      }
      groups.at(-1)!.push(el);
      room -= size;
    }
  };
  for (const sidebar of document.querySelectorAll('[data-slot="sidebar"]')) cut(sidebar);
  return groups;
}

let walk = 0;
let marked: HTMLElement[] = [];

function unmark(): void {
  for (const el of marked) {
    el.removeAttribute(PART);
    el.style.removeProperty(INK);
  }
  marked = [];
}

/**
 * Gives the sidebar's text its ink, some rows a frame: the whole column takes longer than a frame
 * has. Once every row has it, the sidebar takes it too, which changes nothing below, and the rows
 * give their marks back.
 */
function ink(clarity: number): void {
  cancelAnimationFrame(walk);
  const groups = document.hidden ? [] : inkGroups();
  const step = () => {
    const group = groups.shift();
    if (group === undefined) {
      inked = clarity;
      paint(clarity, clarity);
      walk = requestAnimationFrame(unmark);
      return;
    }
    for (const el of group) {
      el.style.setProperty(INK, sidebarClarityValue(clarity));
      el.setAttribute(PART, "");
      marked.push(el);
    }
    walk = requestAnimationFrame(step);
  };
  step();
}

let inked: number | undefined;

function take(clarity: number): void {
  inked ??= now();
  if (clarity === now()) return;
  current = clarity;
  paint(clarity, inked);
  clearTimeout(inkTimer);
  inkTimer = setTimeout(() => ink(clarity), INK_REST_MS);
  for (const listener of listeners) listener();
}

/** Keeps this window on what another window of the app sets, for as long as it is open. */
export function followSidebarClarity(): () => void {
  now();
  const onStorage = (event: StorageEvent) => {
    // A null key is storage emptied as a whole.
    if (event.key === SIDEBAR_CLARITY_KEY || event.key === null) take(stored());
  };
  window.addEventListener("storage", onStorage);
  take(stored());
  return () => window.removeEventListener("storage", onStorage);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The value set on this device, 0 (opaque) to 100. */
export function useSidebarClarity(): number {
  return useSyncExternalStore(subscribe, now);
}

/** Sets and keeps it. Throws, with nothing changed, when the browser cannot store it. */
export function setSidebarClarity(clarity: number): void {
  if (clarity === DEFAULT_SIDEBAR_CLARITY) localStorage.removeItem(SIDEBAR_CLARITY_KEY);
  else localStorage.setItem(SIDEBAR_CLARITY_KEY, String(clarity));
  take(clarity);
}

const HELD = "--sidebar-held";

/**
 * The sidebar as it would be at this value, without setting it; null shows what is set again. The
 * quiet ink follows once the value is set.
 */
export function showSidebarClarity(clarity: number | null): void {
  const shell = document.querySelector<HTMLElement>(".pk-app-shell");
  if (clarity === null) shell?.style.removeProperty(HELD);
  else shell?.style.setProperty(HELD, sidebarClarityValue(clarity));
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
