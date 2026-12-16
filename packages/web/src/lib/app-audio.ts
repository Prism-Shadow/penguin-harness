/**
 * Which running apps make sound and which the viewer muted, as a browser keeps it for its tabs:
 * the sidebar's app rows and a docked app's tab show a speaker while an app sounds, and a crossed
 * speaker while it is muted, sounding or not.
 *
 * - **Sound** is what the app's frames report (frame-audio.ts): an app sounds while any of its
 *   frames — its window, its full page — says so, and a frame that goes away stops counting.
 * - **The mute** is per app and per account, in `ui_prefs.mutedApps`: Project id → the app keys
 *   muted there (the sidebar's keys: `<agentId>/<workbenchId>`, a machine's prefixed
 *   `<machineId>:`, a system app's `system_agent/<page key>`). A noisy game stays muted when it
 *   is closed and opened again, after a reload and in another browser, until it is unmuted.
 *
 * The account's map is read once per page load, when an app's frame or speaker first needs it.
 * `PUT /me/prefs` merges only at the top level, so the whole map is written, composed from the
 * last read or write, and the writes are serialized. A toggle takes effect in this tab at once
 * and is written once the map has been read; until then every app reads as unmuted, and a map
 * that could not be read is never written, since it would unmute every other app.
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { createStore } from "zustand/vanilla";
import { useStore } from "zustand/react";
import * as api from "../api/endpoints";
import { createReadStore } from "./read-store";

/** The `ui_prefs` key the whole map is stored under. */
export const MUTED_APPS_PREFS_KEY = "mutedApps";

/** Project id → the keys of the apps muted in it. */
export type MutedApps = Record<string, string[]>;

/** What an app's tab shows: its speaker while it sounds, the crossed one while it is muted. */
export type AppAudioState = "playing" | "muted";

/** The map out of the free-form prefs blob; anything malformed reads as nothing muted. */
export function parseMutedApps(raw: unknown): MutedApps {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const out: MutedApps = {};
  for (const [projectId, keys] of Object.entries(raw)) {
    if (!Array.isArray(keys)) continue;
    const strings = keys.filter((key): key is string => typeof key === "string");
    if (strings.length > 0) out[projectId] = strings;
  }
  return out;
}

/** The map with one app muted or not (pure; the same map when nothing changes). */
export function withAppMuted(
  map: MutedApps,
  projectId: string,
  appKey: string,
  muted: boolean,
): MutedApps {
  const keys = map[projectId] ?? [];
  if (keys.includes(appKey) === muted) return map;
  const next = muted ? [...keys, appKey] : keys.filter((key) => key !== appKey);
  const rest = Object.fromEntries(Object.entries(map).filter(([id]) => id !== projectId));
  return next.length > 0 ? { ...rest, [projectId]: next } : rest;
}

/** One app across Projects: an app key names an app only within its Project. */
const appId = (projectId: string, appKey: string) => `${projectId}\n${appKey}`;

/** The account's map, as read or last written; its value is null until read. */
const account = createReadStore<MutedApps>({ what: "reading the muted apps failed" });
const ACCOUNT_KEY = MUTED_APPS_PREFS_KEY;
const storedMap = (): MutedApps | null => account.get(ACCOUNT_KEY).value;

const readAccount = async (): Promise<MutedApps> =>
  parseMutedApps((await api.getPrefs()).prefs[MUTED_APPS_PREFS_KEY]);

/** Reads the account's map unless this page load has it; a failed read is tried on the next use. */
function readMutedApps(): Promise<void> {
  if (storedMap() !== null) return Promise.resolve();
  return account.read(ACCOUNT_KEY, readAccount);
}

interface LiveState {
  /** Mutes toggled in this tab and not yet written, by app id: newer than the account's map. */
  local: Readonly<Record<string, boolean>>;
  /** The apps one of whose frames sounds, by app id. */
  sounding: ReadonlySet<string>;
}

const live = createStore<LiveState>(() => ({ local: {}, sounding: new Set() }));

function mutedIn(
  stored: MutedApps | null,
  local: LiveState["local"],
  projectId: string,
  appKey: string,
): boolean {
  const toggled = local[appId(projectId, appKey)];
  if (toggled !== undefined) return toggled;
  return stored?.[projectId]?.includes(appKey) ?? false;
}

let saving: Promise<void> = Promise.resolve();

/** Mutes an app, or unmutes it: in this tab at once, and in the account once written. */
export function setAppMuted(projectId: string, appKey: string, muted: boolean): void {
  const id = appId(projectId, appKey);
  live.setState((s) => ({ local: { ...s.local, [id]: muted } }));
  saving = saving
    .then(async () => {
      await readMutedApps();
      const stored = storedMap();
      // Never write a map that was not read: it would unmute every other app.
      if (stored === null) return;
      const next = withAppMuted(stored, projectId, appKey, muted);
      if (next !== stored) {
        await api.putPrefs({ [MUTED_APPS_PREFS_KEY]: next });
        account.accept(ACCOUNT_KEY, next);
      }
      // Written: the account's map says it now, unless a later toggle in this tab is waiting.
      live.setState((s) => {
        if (s.local[id] !== muted) return s;
        return { local: Object.fromEntries(Object.entries(s.local).filter(([key]) => key !== id)) };
      });
    })
    // A lost write costs only persistence: the app stays muted in this tab.
    .catch(() => undefined);
}

/** Whether an app is muted now, read outside React (a frame asking for its mute). */
export function isAppMuted(projectId: string, appKey: string): boolean {
  return mutedIn(storedMap(), live.getState().local, projectId, appKey);
}

/** Calls `listener` whenever whether `appKey` is muted changes. */
export function subscribeAppMuted(
  projectId: string,
  appKey: string,
  listener: (muted: boolean) => void,
): () => void {
  let last = isAppMuted(projectId, appKey);
  const check = () => {
    const now = isAppMuted(projectId, appKey);
    if (now === last) return;
    last = now;
    listener(now);
  };
  const stopLive = live.subscribe(check);
  const stopAccount = account.subscribe(ACCOUNT_KEY, check);
  return () => {
    stopLive();
    stopAccount();
  };
}

/** The frames reporting, each with the app it belongs to and what it said last. */
const frames = new Map<object, { id: string; audible: boolean }>();

function publishSounding(): void {
  const next = new Set<string>();
  for (const frame of frames.values()) if (frame.audible) next.add(frame.id);
  const now = live.getState().sounding;
  if (next.size === now.size && [...next].every((id) => now.has(id))) return;
  live.setState({ sounding: next });
}

/** What one frame of an app (`frame`, any stable object) says about its sound. */
export function reportFrameSound(
  frame: object,
  projectId: string,
  appKey: string,
  audible: boolean,
): void {
  frames.set(frame, { id: appId(projectId, appKey), audible });
  publishSounding();
}

/** The frame is gone: it no longer counts for its app. */
export function forgetFrameSound(frame: object): void {
  if (frames.delete(frame)) publishSounding();
}

/** Reads the account's mutes on mount while `enabled`: what a frame or a speaker needs first. */
export function useMutedAppsRead(enabled = true): void {
  useEffect(() => {
    if (enabled) void readMutedApps();
  }, [enabled]);
}

const subscribeAccount = (listener: () => void) => account.subscribe(ACCOUNT_KEY, listener);
const accountState = () => account.get(ACCOUNT_KEY);

/**
 * The audio state of each app of `projectId`, by app key: null while an app is silent and not
 * muted, and for every app without a Project. `enabled` says whether any app is listed, so a
 * surface with none asks the account nothing.
 */
export function useAppAudioOf(
  projectId: string | null,
  enabled: boolean,
): (appKey: string) => AppAudioState | null {
  useMutedAppsRead(enabled);
  const stored = useSyncExternalStore(subscribeAccount, accountState, accountState).value;
  const local = useStore(live, (s) => s.local);
  const sounding = useStore(live, (s) => s.sounding);
  return useCallback(
    (appKey: string) => {
      if (projectId === null) return null;
      if (mutedIn(stored, local, projectId, appKey)) return "muted";
      return sounding.has(appId(projectId, appKey)) ? "playing" : null;
    },
    [projectId, stored, local, sounding],
  );
}
