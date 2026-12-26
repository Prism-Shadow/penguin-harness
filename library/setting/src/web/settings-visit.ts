/**
 * What a visit to Settings remembers: the address it was opened from, how far the history reaches
 * ahead, where each history entry was scrolled to, and which folds were left open. It is kept in the
 * tab (`sessionStorage`), so a reload goes on with the same visit: 「返回应用」 still leads back,
 * forward still works, and a page comes back where it was, as tall as it was.
 *
 * The history's own entries (React Router's index and key in `history.state`) survive a reload by
 * themselves; what is ahead of the current one does not show there, so the furthest index is kept
 * with the key of the entry it was seen from. Arriving at another entry instead (an address typed
 * in the tab) makes a new history, with nothing ahead.
 */

import type { FullScreenEntry } from "@prismshadow/penguin-web/internal";

const KEY = "penguin.settingsVisit";
/** Entries whose scroll position is kept: far more than anyone steps back through. */
const ENTRIES = 60;

export interface SettingsArrival {
  /** The whole address: path, query and hash. */
  path: string;
  /** Whether it is outside Settings: what leaving returns to. */
  outside: boolean;
  /** An app was in full screen there: what the entry says of it. */
  fullScreen?: FullScreenEntry | null;
  /** The history entry's key and its index (React Router's). */
  entry: string;
  index: number;
  /** Whether it is a new entry, which drops everything ahead of it. */
  push: boolean;
}

export interface SettingsVisit {
  arrive(arrival: SettingsArrival): void;
  /** The last address outside Settings. */
  returnPath(): string;
  /** The app in full screen there, if one was: leaving Settings leads back to exactly that. */
  returnFullScreen(): FullScreenEntry | null;
  /** Whether the history has an entry behind and ahead of the one on screen. */
  history(): { canBack: boolean; canForward: boolean };
  /** `address` is the page's path and hash. */
  keepScroll(address: string, entry: string, top: number): void;
  /** Where the page was scrolled to when this entry was last on screen; undefined for a new one. */
  scrollTop(address: string, entry: string): number | undefined;
  /** Whether the fold was left open. */
  foldOpen(id: string): boolean;
  keepFold(id: string, open: boolean): void;
  /** Writes the visit to the tab's storage; an arrival writes by itself. */
  save(): void;
  subscribe(listener: () => void): () => void;
}

interface Kept {
  returnPath: string;
  returnFullScreen: FullScreenEntry | null;
  entry: string;
  end: number;
  scroll: [string, number][];
  folds: string[];
}

/** The kept full screen, as an entry's state takes it: texts only. */
function parseFullScreen(value: unknown): FullScreenEntry | null {
  if (typeof value !== "object" || value === null) return null;
  const { state, mask } = value as Record<string, unknown>;
  if (typeof state !== "object" || state === null) return null;
  const said = Object.entries(state).filter(([, text]) => typeof text === "string");
  if (said.length === 0) return null;
  const inApp = typeof mask === "string" && /^\/(?!\/)/.test(mask);
  return { state: Object.fromEntries(said), ...(inApp ? { mask } : {}) };
}

/** The kept copy, part by part: what this build cannot read is left out. */
function parse(raw: string | null): Partial<Kept> {
  if (raw === null) return {};
  const value: unknown = JSON.parse(raw);
  if (typeof value !== "object" || value === null) return {};
  const { returnPath, returnFullScreen, entry, end, scroll, folds } = value as Record<
    string,
    unknown
  >;
  return {
    returnFullScreen: parseFullScreen(returnFullScreen),
    ...(typeof returnPath === "string" && /^\/(?!\/)/.test(returnPath) ? { returnPath } : {}),
    ...(typeof entry === "string" && Number.isInteger(end) ? { entry, end: end as number } : {}),
    ...(Array.isArray(scroll)
      ? {
          scroll: scroll.filter(
            (e): e is [string, number] =>
              Array.isArray(e) && typeof e[0] === "string" && Number.isFinite(e[1]),
          ),
        }
      : {}),
    ...(Array.isArray(folds) ? { folds: folds.filter((id) => typeof id === "string") } : {}),
  };
}

/**
 * A key names a position at one address: an entry the browser made (the tab's first, an address
 * edited in it) has none of its own.
 */
const place = (address: string, entry: string) => `${entry} ${address}`;

export function createSettingsVisit(
  storage: () => Pick<Storage, "getItem" | "setItem">,
): SettingsVisit {
  let kept: Partial<Kept> = {};
  try {
    kept = parse(storage().getItem(KEY));
  } catch {
    // Storage refused, or a copy that is not ours: the visit starts here.
  }
  let returnPath = kept.returnPath ?? "/";
  let returnFullScreen = kept.returnPath === undefined ? null : (kept.returnFullScreen ?? null);
  const scroll = new Map(kept.scroll ?? []);
  const folds = new Set(kept.folds ?? []);
  let entry = "";
  let at = 0;
  let end = 0;
  let reach = { canBack: false, canForward: false };
  const listeners = new Set<() => void>();

  const save = () => {
    try {
      const value: Kept = {
        returnPath,
        returnFullScreen,
        entry,
        end,
        scroll: [...scroll],
        folds: [...folds],
      };
      storage().setItem(KEY, JSON.stringify(value));
    } catch {
      // Storage refused or full: the visit goes on in memory.
    }
  };

  return {
    arrive(arrival) {
      if (arrival.outside) {
        returnPath = arrival.path;
        returnFullScreen = arrival.fullScreen ?? null;
      }
      // The first arrival after a load goes on from the entry the tab left from.
      if (entry === "" && kept.entry === arrival.entry) end = kept.end ?? 0;
      ({ entry, index: at } = arrival);
      end = arrival.push ? at : Math.max(end, at);
      const next = { canBack: at > 0, canForward: at < end };
      if (next.canBack !== reach.canBack || next.canForward !== reach.canForward) {
        reach = next;
        for (const listener of listeners) listener();
      }
      save();
    },
    returnPath: () => returnPath,
    returnFullScreen: () => returnFullScreen,
    history: () => reach,
    keepScroll(address, key, top) {
      const name = place(address, key);
      scroll.delete(name);
      scroll.set(name, top);
      for (const oldest of scroll.keys()) {
        if (scroll.size <= ENTRIES) break;
        scroll.delete(oldest);
      }
    },
    scrollTop: (address, key) => scroll.get(place(address, key)),
    foldOpen: (id) => folds.has(id),
    keepFold(id, open) {
      if (open) folds.add(id);
      else folds.delete(id);
    },
    save,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** This tab's visit. */
export const settingsVisit = createSettingsVisit(() => window.sessionStorage);
