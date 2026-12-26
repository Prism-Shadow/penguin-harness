/**
 * The wait after an action, before its effect is measured: until the page has gone quiet — loaded,
 * and `quietMs` (250 ms) without a DOM change — with no navigation of the tab under way, capped at
 * `capMs` (3 s). It replaces a fixed second: a page that reacts at once is measured at once, and
 * one still rendering is given the time it takes, up to the cap.
 *
 * A navigation the action started is told by the tab's Page events (`frameStartedLoading` and
 * `frameStoppedLoading`, relayed while an action runs): while the top frame loads, the old
 * document may still answer, quiet, and measuring it would report a page about to be replaced.
 * Such an action waits for the load instead and reports a reload.
 */
import type { BrowserDriver } from "./driver.js";
import { quietScript } from "./page-scripts/wait.js";

/** The Page events the navigation watch reads. */
export const NAVIGATION_EVENTS = ["Page.frameStartedLoading", "Page.frameStoppedLoading"] as const;

export interface QuietTiming {
  quietMs: number;
  capMs: number;
  /** How long a navigation under way is waited out. */
  reloadWaitMs: number;
}

/**
 * The frames of one tab that started loading and have not stopped, from its Page events; asks the
 * frame tree, once, which of them is the top frame.
 */
export class NavigationWatch {
  private readonly loading = new Set<string>();
  private topFrameId: string | null = null;

  constructor(
    private readonly driver: BrowserDriver,
    private readonly tabId: number,
  ) {}

  /** Feeds one of the tab's CDP events. */
  onEvent(method: string, params: Record<string, unknown>): void {
    const frameId = typeof params.frameId === "string" ? params.frameId : null;
    if (frameId === null) return;
    if (method === "Page.frameStartedLoading") this.loading.add(frameId);
    else if (method === "Page.frameStoppedLoading") this.loading.delete(frameId);
  }

  /** Whether the tab's top frame is loading a new document now. */
  async topFrameLoading(): Promise<boolean> {
    if (this.loading.size === 0) return false;
    if (this.topFrameId === null) {
      try {
        const tree = (await this.driver.cdp(this.tabId, "Page.getFrameTree", {}, 3_000)) as {
          frameTree?: { frame?: { id?: unknown } };
        };
        const id = tree.frameTree?.frame?.id;
        if (typeof id === "string") this.topFrameId = id;
      } catch {
        // Unknown: a loading frame may be the top one.
        return true;
      }
    }
    return this.topFrameId === null || this.loading.has(this.topFrameId);
  }
}

/**
 * Waits for the page to go quiet (see the module doc). Resolves `{ reloaded: true }` when the tab
 * navigated meanwhile (its load has then been waited out), else `{ reloaded: false }`.
 */
export async function waitQuiet(
  driver: BrowserDriver,
  tabId: number,
  navigation: NavigationWatch | null,
  timing: QuietTiming,
): Promise<{ reloaded: boolean }> {
  const navigating = async () => navigation !== null && (await navigation.topFrameLoading());
  if (!(await navigating())) {
    let reloaded = false;
    try {
      const outcome = await driver.evaluateLibrary(
        tabId,
        quietScript({ quietMs: timing.quietMs, capMs: timing.capMs }),
        { timeoutMs: timing.capMs + 2_000 },
      );
      reloaded = "reloaded" in outcome;
    } catch {
      // A page too busy to answer is measured as it is.
    }
    if (!reloaded && !(await navigating())) return { reloaded: false };
  }
  await driver.waitForLoad(tabId, timing.reloadWaitMs);
  return { reloaded: true };
}
