/**
 * The guide as this window last read it: one store for the panel, the Settings page and the
 * first-run seam, so a change made in one shows in the others.
 *
 * An answer is kept only while it is the latest asked for: a slow read never undoes what the
 * reader did after it was sent.
 */
import { useSyncExternalStore } from "react";
import { toastApiError, type FirstRunGuide } from "@prismshadow/penguin-web-plugin";
import type { GuidePatch, GuideResponse } from "../types";
import { getGettingStarted, patchGettingStarted } from "./api";

export interface GuideSnapshot {
  /** Null until the first answer. */
  guide: GuideResponse | null;
  /** The first read failed: there is no guide to wait for. */
  failed: boolean;
  /** Shown again from Settings in this window: it does not end by itself, all its steps done. */
  reopened: boolean;
}

const EMPTY: GuideSnapshot = { guide: null, failed: false, reopened: false };
let now = EMPTY;
let asked = 0;
const listeners = new Set<() => void>();

function set(next: Partial<GuideSnapshot>): void {
  now = { ...now, ...next };
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useGuide = (): GuideSnapshot =>
  useSyncExternalStore(
    subscribe,
    () => now,
    () => now,
  );

/** Forgets the account's guide (another account signed in, the layer went away). */
export function resetGuide(): void {
  asked += 1;
  set(EMPTY);
}

/** Reads the guide; a failed read leaves what is on screen, and is tried again with the next one. */
export async function loadGuide(projectId: string | null, steps = false): Promise<void> {
  const mine = ++asked;
  try {
    const guide = await getGettingStarted(projectId, steps);
    if (mine === asked) set({ guide, failed: false });
  } catch {
    if (mine === asked && now.guide === null) set({ failed: true });
  }
}

/** Makes one change: shown at once, then as the server answers it, and put back when it refuses. */
export async function changeGuide(projectId: string | null, patch: GuidePatch): Promise<void> {
  const before = now;
  if (before.guide === null) return;
  const mine = ++asked;
  set(
    "view" in patch
      ? {
          guide: { ...before.guide, view: patch.view },
          reopened: before.reopened && (patch.view === "open" || patch.view === "folded"),
        }
      : {
          guide: {
            ...before.guide,
            steps: before.guide.steps.map((step) =>
              step.id === patch.skip && step.state === "todo"
                ? { ...step, state: "skipped" as const }
                : step,
            ),
          },
        },
  );
  try {
    const guide = await patchGettingStarted(projectId, patch);
    if (mine === asked) set({ guide });
  } catch (err) {
    if (mine === asked) set(before);
    toastApiError(err);
  }
}

/** Shows the guide from Settings, whatever stands in it: one with nothing left to do stays too. */
export async function reopenGuide(projectId: string | null): Promise<void> {
  set({ reopened: true });
  await changeGuide(projectId, { view: "open" });
}

/** On screen while there is something left to do: the panel or its pill. */
export const isShown = (guide: GuideResponse): boolean =>
  guide.view === "open" || guide.view === "folded";

/** On screen the guide is `open`, and `active` while the model is still to set up. */
export const firstRunGuide: FirstRunGuide = {
  status: () => {
    if (now.guide === null) return now.failed ? "idle" : "pending";
    if (!isShown(now.guide)) return "idle";
    return now.guide.steps.some(
      (step) => step.id === "model" && step.state === "todo" && step.needs === undefined,
    )
      ? "active"
      : "open";
  },
  subscribe,
};
