/**
 * The sidebar's transparency over the macOS material: a value of this device, kept in its storage
 * and never in the account (what is behind the window differs by computer). The pre-paint script
 * puts it on <html> before the first frame; the kit's theme-pack.css mixes the sidebar's tint and
 * quiet ink by it. A value on <html> restyles the whole page, which takes longer than a frame has,
 * so what is changed later goes to the two elements that wear it. It is not the background picture's transparency (state/background.tsx),
 * and never on together with a picture.
 */
import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import {
  DEFAULT_SIDEBAR_CLARITY,
  SIDEBAR_CLARITY_KEY,
  readSidebarClarity,
  sidebarClarityValue,
} from "@prismshadow/penguin-kit/boot";

export { DEFAULT_SIDEBAR_CLARITY } from "@prismshadow/penguin-kit/boot";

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
const settings = new Set<() => void>();

let inkTimer: ReturnType<typeof setTimeout> | undefined;
/** How long after the last change the ink follows: a held arrow key changes it many times. */
const INK_REST_MS = 150;

const HELD = "--sidebar-held";
const INK = "--sidebar-clarity";
const SIDEBAR = '[data-slot="sidebar"]';
const SHELL = ".pk-app-shell";

function wear(selector: string, name: string, clarity: number): void {
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    el.style.setProperty(name, sidebarClarityValue(clarity));
  }
}

let sheet: HTMLStyleElement | undefined;

/** The same value for a shell or a sidebar that is drawn anew. It costs a frame of its own. */
function keepForLater(clarity: number): void {
  if (sheet === undefined) {
    sheet = document.createElement("style");
    sheet.setAttribute("data-sidebar-clarity", "");
  }
  const value = sidebarClarityValue(clarity);
  sheet.textContent = `${SHELL}{${HELD}:${value}}${SIDEBAR}{${INK}:${value}}`;
  if (!sheet.isConnected) document.head.append(sheet);
}

const PART = "data-ink-part";
/** Elements restyled in one frame: 50 take about a millisecond. */
const PER_FRAME = 50;

/** The texts and icons in view that have a colour of their own: the ones an ink can be seen on. */
function inkInView(): HTMLElement[] {
  const seen = new Set<HTMLElement>();
  const colour = (el: Element) => getComputedStyle(el).color;
  const look = (el: Element, around: string) => {
    for (const child of el.children) {
      // First, and with nothing asked of what lies inside: a long list has its styles worked out
      // only for the rows near the window.
      const { top, bottom } = child.getBoundingClientRect();
      if (bottom < 0 || top >= innerHeight) continue;
      const own = colour(child);
      if (own === around || child.querySelectorAll("*").length >= PER_FRAME / 2) {
        look(child, own);
        continue;
      }
      // The current row mixes its ink itself.
      const row = child.closest<HTMLElement>("[data-sidebar=menu-button][data-active]");
      if (row !== null) seen.add(row);
      else if (child instanceof HTMLElement) seen.add(child);
      else if (child.parentElement !== null) seen.add(child.parentElement);
    }
  };
  for (const sidebar of document.querySelectorAll(SIDEBAR)) look(sidebar, colour(sidebar));
  return [...seen];
}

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
  for (const sidebar of document.querySelectorAll(SIDEBAR)) {
    for (const child of sidebar.children) cut(child);
  }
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
 * Gives the sidebar's text its ink: what is seen of it in one frame, so that no colour travels
 * through the rows, and then everything else some rows a frame, since the whole column takes
 * longer than a frame has. Once every row has it, the sidebar takes it too, which changes nothing below, and the rows
 * give their marks back.
 */
function ink(clarity: number): void {
  cancelAnimationFrame(walk);
  if (document.hidden) {
    // No frame comes, and nobody sees a long one.
    wear(SIDEBAR, INK, clarity);
    unmark();
    keepForLater(clarity);
    return;
  }
  const groups = [inkInView(), ...inkGroups()];
  const step = () => {
    const group = groups.shift();
    if (group === undefined) {
      wear(SIDEBAR, INK, clarity);
      walk = requestAnimationFrame(() => {
        unmark();
        walk = requestAnimationFrame(() => keepForLater(clarity));
      });
      return;
    }
    for (const el of group) {
      el.style.setProperty(INK, sidebarClarityValue(clarity));
      el.setAttribute(PART, "");
      marked.push(el);
    }
    walk = requestAnimationFrame(step);
  };
  // What it read above has taken its share of this frame.
  walk = requestAnimationFrame(step);
}

function take(clarity: number): void {
  if (clarity === now()) return;
  current = clarity;
  wear(SHELL, HELD, clarity);
  clearTimeout(inkTimer);
  inkTimer = setTimeout(() => ink(clarity), INK_REST_MS);
  for (const listener of listeners) listener();
}

/** Keeps this window on what another window of the app sets, for as long as it is open. */
export function followSidebarClarity(): () => void {
  now();
  const onStorage = (event: StorageEvent) => {
    // A null key is storage emptied as a whole.
    if (event.key !== SIDEBAR_CLARITY_KEY && event.key !== null) return;
    for (const heard of settings) heard();
    take(stored());
  };
  window.addEventListener("storage", onStorage);
  take(stored());
  return () => window.removeEventListener("storage", onStorage);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The value set on this device, 0 (opaque) to 100; {@link DEFAULT_SIDEBAR_CLARITY} is the theme's own tint. */
export function useSidebarClarity(): number {
  return useSyncExternalStore(subscribe, now);
}

/**
 * Calls back whenever it is set, here or in another window, also to the value it has: what a
 * slider still waits to set is then out of date.
 */
export function onSidebarClaritySet(heard: () => void): () => void {
  settings.add(heard);
  return () => settings.delete(heard);
}

/** Sets and keeps it. Throws, with nothing changed, when the browser cannot store it. */
export function setSidebarClarity(clarity: number): void {
  if (clarity === DEFAULT_SIDEBAR_CLARITY) localStorage.removeItem(SIDEBAR_CLARITY_KEY);
  else localStorage.setItem(SIDEBAR_CLARITY_KEY, String(clarity));
  for (const heard of settings) heard();
  take(clarity);
}

/**
 * The sidebar as it would be at this value, without setting it; null shows what is set again. The
 * quiet ink follows once the value is set.
 */
export function showSidebarClarity(clarity: number | null): void {
  wear(SHELL, HELD, clarity ?? now());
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

/** From here on a tint cannot be told from an opaque sidebar. */
const NEARLY_OPAQUE = 0.9;

function tintIsNearlyOpaque(): boolean {
  const probe = document.createElement("i");
  probe.style.cssText = "position:absolute;visibility:hidden;transition:none";
  probe.style.color = getComputedStyle(root()).getPropertyValue("--sidebar-vibrant");
  document.body.append(probe);
  // `rgba(r, g, b, a)` or `color(srgb r g b / a)`; an opaque colour names no alpha.
  const alpha = getComputedStyle(probe).color.match(/(?:\/|^rgba\(.*,)\s*([\d.]+)\)$/)?.[1];
  probe.remove();
  return Number(alpha ?? 1) >= NEARLY_OPAQUE;
}

/**
 * Whether the shown theme's own tint already hides the desktop, so that the values below the
 * default change nothing one sees. Follows the theme, its mode and a theme being edited.
 */
export function useSidebarNearlyOpaque(): boolean {
  const [nearly, setNearly] = useState(tintIsNearlyOpaque);
  useLayoutEffect(() => {
    const read = () => setNearly(tintIsNearlyOpaque());
    read();
    const seen = new MutationObserver(read);
    // An own theme's colours are in the root's style.
    seen.observe(root(), {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme", "data-theme-base"],
    });
    return () => seen.disconnect();
  }, []);
  return nearly;
}
