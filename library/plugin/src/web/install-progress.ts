/**
 * A server install as one bar. Its stages are what a person can tell apart, and only the ones that
 * will happen. The bar shows an amount only where the server measured one, and never moves back.
 */
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import { formatBytes, S } from "@prismshadow/penguin-web/internal";

export type InstallStep = "check" | "fetch" | "start" | "agents";

/** The order the steps run in, whatever a plan leaves out. */
const ORDER: readonly InstallStep[] = ["check", "fetch", "start", "agents"];

/** The download is the one stage with an amount, so it gets the room to show it. */
export const STEP_WEIGHT: Readonly<Record<InstallStep, number>> = {
  check: 1,
  fetch: 3,
  start: 1,
  agents: 1,
};

export interface DownloadProgress {
  received: number;
  total: number | null;
}

/** What the server's step is for the reader, as far as the plan needs it. */
export type PlanServer = "install" | "enable" | "none";

export function installPlan(input: {
  server: PlanServer;
  /** The install is written for another machine, which fetches the package itself. */
  remote?: boolean;
  /** Whether the package carries a server part to start; null while nobody has read it. */
  modules?: boolean | null;
  /** The reader chooses Agents at the end. */
  agents: boolean;
}): InstallStep[] {
  const plan: InstallStep[] = [];
  if (input.server === "enable" || (input.server === "install" && input.remote === true)) {
    plan.push("start");
  } else if (input.server === "install") {
    plan.push("check", "fetch");
    if (input.modules !== false) plan.push("start");
  }
  if (input.agents) plan.push("agents");
  return plan;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Where a report stands: the step, and how far through it (0 to 1) when the server says. */
export interface InstallReading {
  step: InstallStep;
  value: number | null;
}

/** The server's report as a reading; null before it has said anything. */
export function installReading(
  stage: InstallStage | null | undefined,
  progress: DownloadProgress | null | undefined,
): InstallReading | null {
  if (progress != null) {
    const { received, total } = progress;
    const known =
      total !== null && Number.isFinite(total) && total > 0 && Number.isFinite(received);
    return { step: "fetch", value: known ? clamp01(received / total) : null };
  }
  if (stage == null) return null;
  if (stage.stage === "checking") return { step: "check", value: null };
  if (stage.stage === "loading") return { step: "start", value: null };
  return { step: "fetch", value: null };
}

/** A bar's place: the plan's index under way, and the amount within it when known. */
export interface BarPlace {
  current: number;
  value: number | null;
}

/** A step the plan leaves out stands on the next one it has. */
export function placeOf(plan: readonly InstallStep[], reading: InstallReading | null): BarPlace {
  if (reading === null) return { current: 0, value: null };
  const exact = plan.indexOf(reading.step);
  if (exact !== -1) return { current: exact, value: reading.value };
  const rank = ORDER.indexOf(reading.step);
  const next = plan.findIndex((step) => ORDER.indexOf(step) > rank);
  return { current: next === -1 ? Math.max(0, plan.length - 1) : next, value: null };
}

/** The further of two places: a later stage wins, then the larger amount in the same stage. */
export function furthest(prev: BarPlace | null, next: BarPlace): BarPlace {
  if (prev === null || next.current > prev.current) return next;
  if (next.current < prev.current) return prev;
  if (next.value === null) return prev;
  return prev.value === null || next.value > prev.value ? next : prev;
}

/** The last whole percent reached. 0.29 times 100 is a hair under 29, so the hair is added back. */
const wholePercent = (share: number): number => Math.floor(share * 100 + 1e-9);

/** A place short of the Agents' stage, which only the person completes. */
export function serverPlace(plan: readonly InstallStep[], place: BarPlace): BarPlace {
  const last = Math.max(0, plan.length - (plan.includes("agents") ? 2 : 1));
  return place.current > last ? { current: last, value: null } : place;
}

/** `short` is for a row's control, with the per cent in the words. */
export function installStepWords(
  progress: DownloadProgress | null | undefined,
  stage: InstallStage | null | undefined,
  short = false,
): string {
  const words = S.plugins.installModel;
  if (progress != null) {
    if (!short) return words.downloadingNow;
    const share = installReading(null, progress)?.value ?? null;
    return S.plugins.downloading(share === null ? null : wholePercent(share));
  }
  const said = short ? words.stepShort : words;
  if (stage?.stage === "checking") return said.checking;
  if (stage?.stage === "loading") return said.loading;
  if (stage?.stage === "installing" && stage.source === "offline") return said.fromOffline;
  if (stage?.stage === "installing" && stage.source === "channel" && !short) {
    return words.downloadingNow;
  }
  if (stage == null && !short) return words.starting;
  return said.installing;
}

/** The amount beside the sentence: the percent of a known total, else the bytes so far. */
export function installAmount(progress: DownloadProgress | null | undefined): string | null {
  if (progress == null) return null;
  const share = installReading(null, progress)?.value ?? null;
  if (share !== null) return `${wholePercent(share)}%`;
  const { received } = progress;
  return Number.isFinite(received) && received > 0 ? formatBytes(received) : null;
}
