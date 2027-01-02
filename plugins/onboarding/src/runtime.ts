import { fileURLToPath } from "node:url";

export interface OnboardingStatus {
  phase: "installing" | "error" | "booting" | "ready";
  fetched: number;
  total: number;
  name: string;
  registry: string;
  homePath: string;
  error?: string;
  failedAt?: "installing" | "booting";
}

export function createApplication(
  release: Pick<OnboardingStatus, "registry" | "homePath" | "total">,
) {
  let state: OnboardingStatus = { ...release, name: "", phase: "installing", fetched: 0 };
  let retry: (() => void) | undefined;
  let closed = false;
  return {
    dir: fileURLToPath(new URL("../workbenches/onboarding/", import.meta.url)),
    getState: () => state,
    async setState(next: unknown) {
      if ((next as { action?: unknown } | null)?.action !== "retry" || !retry) {
        throw Object.assign(new Error("Retry unavailable"), { code: "retry_unavailable" });
      }
      retry();
      retry = undefined;
    },
    async step(name: string | null, work: () => Promise<void>) {
      const phase = name ? "installing" : "booting";
      const fetched = state.fetched + 1;
      while (!closed) {
        state = { ...release, name: name || "PenguinHarness", phase, fetched };
        try {
          await work();
          return;
        } catch (err) {
          if (closed) return;
          state = { ...state, phase: "error", failedAt: phase, error: String(err) };
          await new Promise<void>((resolve) => {
            retry = resolve;
          });
        }
      }
    },
    close() {
      closed = true;
      retry?.();
    },
  };
}
