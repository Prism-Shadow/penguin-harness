/**
 * The Storage page's usage (Settings › Storage): what the data root holds, as the server last
 * measured it, and whether a measurement is under way.
 *
 * - The page reads the usage when it opens, and again after a cleanup (the server measures what
 *   the cleanup touched); Refresh asks the server to measure again.
 * - While a measurement is under way, a bounded read waits for the shared result.
 *   The numbers on screen stay until
 *   a new answer replaces them. A failed read keeps them too and asks again after a longer pause.
 * - Only the newest request's answer lands: a read that a Refresh overtook is dropped, and its
 *   poll with it. Closing the page stops the polling.
 * - Whether this is the desktop app's own window, which alone may show a folder in the file
 *   manager, is read once when the page opens, from `/api/me` (the usage rides the API socket,
 *   which cannot tell the session's kind).
 *
 * A vanilla store with its async actions, so its behaviour runs in Node against the fetch fake.
 */
import { createStore } from "zustand/vanilla";
import type { StorageFreeable, StorageRevealRequest, StorageUsage } from "../types";
import { apiErrorText } from "@prismshadow/penguin-web-plugin";
import * as api from "./api";

/** How often the page asks again while a measurement is under way. */
export const STORAGE_POLL_MS = 1500;

/** How long the page waits before asking again after a failed read while measuring. */
export const STORAGE_POLL_RETRY_MS = 6000;

export interface StorageState {
  /** The last answer; null until the first one. */
  usage: StorageUsage | null;
  /** Why the first read failed; null once one answered. */
  loadError: string | null;
  /** A Refresh is on its way: its button waits. */
  refreshing: boolean;
  /** This window may show a folder in the file manager: the desktop app's own. */
  canReveal: boolean;
  /** What can be freed, as last answered; null until the first answer. */
  freeable: StorageFreeable | null;
  /** The last read of it failed: no amount is on its way. */
  freeableFailed: boolean;
}

export interface StorageStoreState extends StorageState {
  /** Reads the usage (the page opening, after a cleanup). */
  load: () => Promise<void>;
  /** Reads whether this window may show a folder (the page opening); a failure leaves it off. */
  loadSessionKind: () => Promise<void>;
  /**
   * Reads what can be freed by the last measurement. The amounts before it stay until it answers; a
   * failure is quiet, since the rows work without an amount.
   */
  loadFreeable: () => Promise<void>;
  /** Asks the server to measure again. */
  refresh: () => Promise<void>;
  /** Shows a Project's folder, or the data root, in the desktop's file manager. */
  reveal: (body: StorageRevealRequest) => Promise<void>;
  /** Stops the polling (the page is closing). */
  dispose: () => void;
}

export function createStorageStore(
  onError: (message: string, error: unknown) => void = () => undefined,
) {
  /** Invalidates the answers of requests a newer one replaced. */
  let gen = 0;
  let freeableGen = 0;
  let canStartFirstMeasurement = true;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const stopPolling = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  return createStore<StorageStoreState>((set, get) => {
    const schedule = (ms: number) => {
      stopPolling();
      timer = setTimeout(() => {
        timer = null;
        void ask(() => api.getStorageUsage(true), true);
      }, ms);
    };

    /**
     * Sends one request and lands its answer if nothing newer was sent meanwhile, then polls while
     * the answer says a measurement is under way. A poll's failure is quiet and asks again later;
     * a failure the reader asked for (a Refresh) is reported.
     */
    const ask = async (request: () => Promise<StorageUsage>, polling: boolean) => {
      const g = ++gen;
      const started = Date.now();
      stopPolling();
      if (!polling) set({ loadError: null });
      try {
        let usage = await request();
        if (g !== gen) return;
        // An in-flight first measurement can end without a snapshot when its module is replaced.
        // Ask the current module once. Further failures stay visible for an explicit retry.
        if (
          canStartFirstMeasurement &&
          usage.measuredAt === null &&
          !usage.measuring &&
          !usage.error
        ) {
          canStartFirstMeasurement = false;
          usage = await api.refreshStorageUsage();
          if (g !== gen) return;
        }
        if (usage.measuredAt !== null) canStartFirstMeasurement = false;
        set({ usage, loadError: null });
        // First wait immediately. Space repeated reads if a server answers before the wait expires.
        if (usage.measuring)
          schedule(polling ? Math.max(0, STORAGE_POLL_MS - (Date.now() - started)) : 0);
      } catch (err) {
        if (g !== gen) return;
        if (get().usage?.measuredAt == null) set({ loadError: apiErrorText(err) });
        else if (!polling) onError(apiErrorText(err), err);
        if (get().usage?.measuring === true) schedule(STORAGE_POLL_RETRY_MS);
      }
    };

    return {
      usage: null,
      loadError: null,
      refreshing: false,
      canReveal: false,
      freeable: null,
      freeableFailed: false,

      load: () => ask(() => api.getStorageUsage(), false),

      loadSessionKind: () =>
        api.getSessionKind().then(
          (kind) => set({ canReveal: kind === "desktop" }),
          () => undefined,
        ),

      loadFreeable: async () => {
        const g = ++freeableGen;
        try {
          const freeable = await api.getStorageFreeable();
          if (g === freeableGen) set({ freeable, freeableFailed: false });
        } catch {
          if (g === freeableGen) set({ freeableFailed: true });
        }
      },

      refresh: async () => {
        canStartFirstMeasurement = false;
        set({ refreshing: true });
        try {
          await ask(() => api.refreshStorageUsage(), false);
        } finally {
          set({ refreshing: false });
        }
      },

      reveal: async (body) => {
        try {
          await api.revealStorageFolder(body);
        } catch (err) {
          onError(apiErrorText(err), err);
        }
      },

      // Not final: a page mounted again (React's development double mount) reads again.
      dispose: () => {
        gen += 1;
        freeableGen += 1;
        canStartFirstMeasurement = true;
        stopPolling();
      },
    };
  });
}

export type StorageStore = ReturnType<typeof createStorageStore>;
