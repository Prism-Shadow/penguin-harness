/**
 * How the account sends, set under Settings › Chat & notifications and read by every open message box: where a
 * message goes while a run is under way, and whether pictures go as they were picked.
 */
import { createStore, useStore } from "zustand";
import { watchCached, writeCached } from "./account-sync/cache";
import { STEER_MODE_KEY, UPLOAD_ORIGINAL_KEY } from "./account-sync/prefs";

/**
 * Mid-run send mode: steer (delivered into the run with its next request), follow-up (queued
 * until the run ends) or interrupt (the run is stopped, and the message sent right after the turn
 * it cut).
 */
export type SteerMode = "steer" | "followup" | "interrupt";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, value: string): void {
  try {
    writeCached(key, value);
  } catch {
    // Storage refused: the choice holds in this tab and is not kept.
  }
}

/** Anything but an explicit follow-up or interrupt is steer, the default. */
function readSteerMode(): SteerMode {
  const mode = read(STEER_MODE_KEY);
  return mode === "followup" || mode === "interrupt" ? mode : "steer";
}

const steerMode = createStore<SteerMode>(readSteerMode);
const uploadOriginal = createStore<boolean>(() => read(UPLOAD_ORIGINAL_KEY) === "1");
// Chosen in another window, it holds in this one's open message boxes as well.
watchCached(STEER_MODE_KEY, () => steerMode.setState(readSteerMode(), true));
watchCached(UPLOAD_ORIGINAL_KEY, () =>
  uploadOriginal.setState(read(UPLOAD_ORIGINAL_KEY) === "1", true),
);

export const useSteerMode = (): SteerMode => useStore(steerMode);
export const steerModeNow = (): SteerMode => steerMode.getState();

export function setSteerMode(mode: SteerMode): void {
  steerMode.setState(mode, true);
  keep(STEER_MODE_KEY, mode);
}

export const useUploadOriginal = (): boolean => useStore(uploadOriginal);

export function setUploadOriginal(on: boolean): void {
  uploadOriginal.setState(on, true);
  keep(UPLOAD_ORIGINAL_KEY, on ? "1" : "0");
}
