/**
 * Whether a plugin's guide is taking a new account through its first run (`WebAppModule.firstRunGuides`),
 * so that the app's own first-run prompt leaves the first word to it, and what is only offered
 * waits until it is through: one prompt, not two.
 *
 * A guide of a module that waits for its server module counts only while that module runs
 * (module-gate.ts). Until the server has said which ones run, a declared guide is `pending`.
 */
import { useSyncExternalStore } from "react";
import type { FirstRunGuide, FirstRunGuideStatus } from "@prismshadow/penguin-web-plugin";
import {
  contributionShown,
  isGated,
  serverModulesKnown,
  subscribeModuleGates,
} from "./module-gate";

let guides: ReadonlyArray<{ from: string; guide: FirstRunGuide }> = [];

/** WebAppModule's side: the contributed guides, with the module each came from. */
export function setFirstRunGuides(next: typeof guides): void {
  guides = next;
}

/** The most binding word of the guides: `active`, else `pending`, else `open`, else `idle`. */
export function firstRunGuideStatus(): FirstRunGuideStatus {
  let status: FirstRunGuideStatus = "idle";
  for (const { from, guide } of guides) {
    if (isGated(from) && !serverModulesKnown()) status = "pending";
    else if (contributionShown(from)) {
      const now = guide.status();
      if (now === "active") return "active";
      if (now === "pending" || (now === "open" && status === "idle")) status = now;
    }
  }
  return status;
}

function subscribe(listener: () => void): () => void {
  const stops = [
    subscribeModuleGates(listener),
    ...guides.map(({ guide }) => guide.subscribe(listener)),
  ];
  return () => stops.forEach((stop) => stop());
}

export function useFirstRunGuideStatus(): FirstRunGuideStatus {
  return useSyncExternalStore(subscribe, firstRunGuideStatus, firstRunGuideStatus);
}
