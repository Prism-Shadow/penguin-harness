/**
 * The restore steps' order and what they hand the shell, apart from how they are drawn:
 *
 * - the pages a chosen backup asks for: its summary; the passphrase when it carries secrets; the
 *   paths when it names Workspaces outside the data root; then the confirmation;
 * - the request: the passphrase, or "skip the secrets"; and each Workspace's new place, where an
 *   emptied field maps it nowhere;
 * - the run's steps for the step list: stopping the server, unpacking, putting secrets and paths
 *   back (the restore's `secrets`, `paths`, `external` and `report` steps, one line), replacing
 *   the data root and starting the server again.
 */
import type { RestorePlanView } from "../types";
import type { RestoreRunState, RestoreStartRequest, RestoreStep } from "./restore-bridge";

export type RestorePage = "summary" | "passphrase" | "mapping" | "confirm";

export function restorePages(plan: RestorePlanView): RestorePage[] {
  return [
    "summary",
    ...(plan.secrets ? (["passphrase"] as const) : []),
    ...(plan.workspaces.length > 0 ? (["mapping"] as const) : []),
    "confirm",
  ];
}

export interface RestoreAnswers {
  passphrase: string;
  skipSecrets: boolean;
  /** Each Workspace's new place as typed, by its old path. */
  places: Readonly<Record<string, string>>;
}

/** The answers as the steps open on a plan: the suggested places, no passphrase. */
export function initialAnswers(plan: RestorePlanView): RestoreAnswers {
  return {
    passphrase: "",
    skipSecrets: false,
    places: Object.fromEntries(plan.workspaces.map((ws) => [ws.from, ws.suggested ?? ""])),
  };
}

/** The passphrase page lets the person on once there is a passphrase or the secrets are skipped. */
export function passphraseDone(answers: RestoreAnswers): boolean {
  return answers.skipSecrets || answers.passphrase !== "";
}

export function startRequestOf(
  plan: RestorePlanView,
  answers: RestoreAnswers,
): RestoreStartRequest {
  const map: Record<string, string | null> = {};
  for (const ws of plan.workspaces) {
    const place = (answers.places[ws.from] ?? "").trim();
    map[ws.from] = place === "" ? null : place;
  }
  return {
    ...(plan.secrets
      ? answers.skipSecrets
        ? { skipSecrets: true }
        : { passphrase: answers.passphrase }
      : {}),
    ...(plan.workspaces.length > 0 ? { map } : {}),
  };
}

export type RunLine = "stopping" | "unpack" | "rewrite" | "replace" | "starting";

export const RUN_LINES: readonly RunLine[] = [
  "stopping",
  "unpack",
  "rewrite",
  "replace",
  "starting",
];

const LINE_OF_STEP: Readonly<Record<RestoreStep, RunLine>> = {
  unpack: "unpack",
  secrets: "rewrite",
  paths: "rewrite",
  external: "rewrite",
  report: "rewrite",
  replace: "replace",
};

/** The line the run is on; null before it starts and after it ends. */
export function runLine(state: RestoreRunState): RunLine | null {
  switch (state.phase) {
    case "stopping":
      return "stopping";
    case "restoring":
      return LINE_OF_STEP[state.step];
    case "starting":
      return "starting";
    default:
      return null;
  }
}

/** Each line's state for the step list, given the line under way (or the one a failure hit). */
export function runLineStates(
  current: RunLine | null,
  failed: boolean,
): Record<RunLine, "done" | "current" | "failed" | "pending"> {
  const at = current === null ? -1 : RUN_LINES.indexOf(current);
  const out = {} as Record<RunLine, "done" | "current" | "failed" | "pending">;
  RUN_LINES.forEach((line, i) => {
    out[line] = i < at ? "done" : i === at ? (failed ? "failed" : "current") : "pending";
  });
  return out;
}
