/**
 * What the Storage pages hold while the reader is on another page: the last usage, a review's list,
 * filters and choice. Settings keeps it (`SettingsPageProps.kept`), so back and forward find a
 * review as it was left, and the page comes back whole instead of measuring its way in again.
 */
import { useCallback, useState } from "react";
import { toastApiError, type SettingsPageProps } from "@prismshadow/penguin-web-plugin";
import { createStorageStore, type StorageStore } from "./storage-state";
import { S } from "./strings";

type Kept = SettingsPageProps["kept"];

/**
 * The thing kept under `name`, made the first time it is asked for. The page on screen holds on to
 * it even after a review that is done has taken it out of `kept`.
 */
export function useKept<T>(kept: Kept, name: string, make: () => T): T {
  const [thing] = useState<T>(() => {
    if (!kept.has(name)) kept.set(name, make());
    return kept.get(name) as T;
  });
  return thing;
}

/** A state whose value is there again when its page is. */
export function useKeptState<T>(kept: Kept, name: string, initial: T): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => (kept.has(name) ? (kept.get(name) as T) : initial));
  const set = useCallback(
    (next: T) => {
      kept.set(name, next);
      setValue(next);
    },
    [kept, name],
  );
  return [value, set];
}

/** Reports what a store of these pages could not do. */
export const reportFailure = (reason: string, err: unknown) =>
  toastApiError(err, { text: S.storage.actionFailed(reason) });

/** The store made last. Someone else signing in empties `kept`, so the page then makes a new one. */
let current: StorageStore | null = null;

/** The usage, which the page draws and the chats review names its Agents from. */
export function useUsageStore(kept: Kept): StorageStore {
  return useKept(kept, "usage", () => (current = createStorageStore(reportFailure)));
}

/**
 * The same usage for the plugin's second part, which Settings gives a `kept` of its own. The first
 * part stands above it on the page, reads the usage and stops reading: this one only draws it.
 */
export function useSharedUsageStore(): StorageStore {
  const [store] = useState(() => current ?? createStorageStore(reportFailure));
  return store;
}
