// @vitest-environment jsdom
/**
 * Unified multi-plugin bottom-right download dock & AI source-config assist:
 * 1. Opens in review/consent mode showing structured `PluginInstallReason`s (`feature`,
 *    `requester`, `requiredBy`, `update`) and clickable links with zero silent downloads.
 * 2. Uses a flat `rounded-sm` surface (no nested boxes, no secondary folding) and folds into one
 *    32px integrated progress bar showing "Downloading X/N plugins…".
 * 3. Deduplicates identical `(machineId, specifier)` items while keeping multi-machine entries
 *    grouped and downloading concurrently across machines.
 * 4. On failure, stays open, displays the error, recommends manual Plugin Sources and Agent-assisted
 *    configuration, and retries failed items only.
 * 5. While it runs, Cancel all cancels the item under way (its server rolls it back) and every
 *    queued one; a queued or running row's own cancel cancels that item alone, the rest going
 *    on. A cancelled item reads Cancelled and is counted apart; an item past its server's commit
 *    point reads Finishing… and has no cancel.
 * 6. A local market batch starts a bounded set of distinct downloads. When any finishes, the
 *    next selected plugin starts. Remote targets keep their own sequential queues.
 * 7. Cancelling a running download frees one slot. A failure on another row can be retried
 *    without restarting successes or losing the cancelled row from the summary.
 * 8. Cancel all stops every cancellable stream, including one still awaiting its first run
 *    event, and skips pending rows. A committed install still finishes.
 * 9. Leaving the page skips the remaining queue and reports the actual results of active streams.
 * 10. A manual market batch names each plugin, keeps its package in the tooltip, and shows the
 *     update and impact information once. The named stop control targets just its own row.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import {
  PluginBatchInstallModal,
  batchItemKey,
  batchOverallPercent,
  currentItemFraction,
  mergeBatchItems,
  type BatchPluginItem,
} from "../plugin-batch-install";
import { pluginSourceConfigRequest } from "../plugin-source-assist";
import {
  ApiError,
  en,
  setActiveStrings,
  type InstallStage,
} from "@prismshadow/penguin-web/internal";
import { click, mount, settle, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

beforeEach(() => {
  localStorage.setItem("penguin.lang", "en");
  setActiveStrings(en);
});
afterEach(unmountAll);

const ITEMS: BatchPluginItem[] = [
  {
    specifier: "@acme/alpha",
    title: "Alpha",
    version: "1.0.0",
    reasons: [{ kind: "feature", label: "Sandbox" }],
  },
  {
    specifier: "@acme/beta",
    title: "Beta",
    version: "2.1.0",
    reasons: [
      { kind: "requester", label: "Agent: qa-helper" },
      { kind: "requiredBy", label: "@acme/alpha" },
    ],
  },
];

describe("batch install progress math and deduplication", () => {
  it("computes unified progress across pending, running, done, and failed items", () => {
    expect(batchOverallPercent([], {})).toBe(100);
    expect(
      batchOverallPercent(ITEMS, {
        "@acme/alpha": { status: "pending", stage: null, progress: null, error: null },
        "@acme/beta": { status: "pending", stage: null, progress: null, error: null },
      }),
    ).toBe(0);
    expect(
      batchOverallPercent(ITEMS, {
        [batchItemKey(ITEMS[0]!)]: {
          status: "done",
          stage: null,
          progress: null,
          error: null,
        },
        [batchItemKey(ITEMS[1]!)]: {
          status: "running",
          stage: { stage: "installing", source: "channel" },
          progress: { received: 500, total: 1000 },
          error: null,
        },
      }),
    ).toBe(76);
    // Failed items do not inflate overall progress.
    expect(
      batchOverallPercent(ITEMS, {
        [batchItemKey(ITEMS[0]!)]: {
          status: "failed",
          stage: null,
          progress: null,
          error: "502",
        },
        [batchItemKey(ITEMS[1]!)]: {
          status: "pending",
          stage: null,
          progress: null,
          error: null,
        },
      }),
    ).toBe(0);
    expect(currentItemFraction({ stage: "checking" }, null)).toBe(0.1);
    expect(currentItemFraction({ stage: "loading" }, null)).toBe(0.94);
  });

  it("merges duplicate (machineId, specifier) items by combining reasons while keeping distinct machines separate", () => {
    const merged = mergeBatchItems([
      {
        specifier: "@acme/wsl",
        title: "WSL",
        machineId: "m1",
        reasons: [{ kind: "feature", label: "Sandbox" }],
      },
      {
        specifier: "@acme/wsl",
        title: "WSL",
        machineId: "m1",
        version: "0.2.3",
        reasons: [
          { kind: "feature", label: "Sandbox" },
          { kind: "requester", label: "Alice" },
        ],
      },
      {
        specifier: "@acme/wsl",
        title: "WSL",
        machineId: "m2",
        reasons: [{ kind: "feature", label: "Sandbox" }],
      },
    ]);

    expect(merged).toHaveLength(2);
    expect(merged[0]?.version).toBe("0.2.3");
    expect(merged[0]?.reasons).toEqual([
      { kind: "feature", label: "Sandbox" },
      { kind: "requester", label: "Alice" },
    ]);
    expect(merged[1]?.machineId).toBe("m2");
  });
});

describe("pluginSourceConfigRequest", () => {
  it("prefills a temporary workspace prompt with failed plugin specifiers and errors", () => {
    const agents = [{ agentId: "assistant" }] as AgentSummary[];
    const req = pluginSourceConfigRequest(
      [{ specifier: "@acme/beta", error: "ETIMEDOUT connecting to github.com" }],
      agents,
    );
    expect(req).not.toBeNull();
    expect(req!.agentId).toBe("assistant");
    expect(req!.workspace).toBe("");
    expect(req!.text).toContain("@acme/beta");
    expect(req!.text).toContain("ETIMEDOUT connecting to github.com");
  });
});

describe("PluginBatchInstallModal", () => {
  it("shows structured reasons and clickable links before consent with zero silent downloads, then runs sequentially", async () => {
    let releaseFirst!: () => void;
    const started: string[] = [];
    const onOpenPlugin = vi.fn();
    const onFeatureClick = vi.fn();
    const onDepClick = vi.fn();

    const items: BatchPluginItem[] = [
      {
        specifier: "@acme/alpha",
        title: "Alpha",
        version: "1.0.0",
        onOpenPlugin,
        reasons: [
          { kind: "feature", label: "Sandbox", onClick: onFeatureClick },
          { kind: "requester", label: "Alice" },
        ],
      },
      {
        specifier: "@acme/beta",
        title: "Beta",
        version: "2.1.0",
        reasons: [
          { kind: "update", from: "2.0.0", to: "2.1.0" },
          { kind: "requiredBy", label: "@acme/alpha", onClick: onDepClick },
          { kind: "requiredBy", label: "@acme/gamma" },
        ],
      },
    ];

    const runInstall = vi.fn(
      (
        item: BatchPluginItem,
        cb: {
          onProgress: (r: number, t: number | null) => void;
          onStage: (s: InstallStage) => void;
        },
      ) => {
        started.push(item.specifier);
        if (item.specifier === "@acme/alpha") {
          cb.onStage({ stage: "installing", source: "channel" });
          cb.onProgress(512 * 1024, 1024 * 1024);
          return new Promise<{ loadError?: string }>((resolve) => {
            releaseFirst = () => resolve({});
          });
        }
        cb.onStage({ stage: "loading" });
        return Promise.resolve({});
      },
    );
    const onComplete = vi.fn();

    await mount(
      h(PluginBatchInstallModal, {
        open: true,
        items,
        runInstall,
        onComplete,
        onClose: vi.fn(),
      }),
    );

    const modal = document.body.querySelector('[data-testid="batch-plugin-install-modal"]')!;
    expect(modal).not.toBeNull();
    // Outer radius uses rounded-sm (never rounded-lg).
    expect(modal.className).toContain("rounded-sm");
    expect(modal.className).not.toContain("rounded-lg");
    // Zero silent downloads before confirmation.
    expect(runInstall).not.toHaveBeenCalled();

    // Structured reasons render cleanly and links invoke callbacks.
    expect(modal.textContent).toContain("@acme/alpha");
    expect(modal.textContent).toContain("For Sandbox");
    expect(modal.textContent).toContain("Requested by Alice");
    expect(modal.textContent).toContain("Update 2.0.0 → 2.1.0");
    expect(modal.textContent).toContain("Required by @acme/alpha, @acme/gamma");

    const alphaButtons = Array.from(modal.querySelectorAll("button")).filter(
      (b) => b.textContent === "@acme/alpha",
    );
    expect(alphaButtons.length).toBeGreaterThanOrEqual(2);
    await click(alphaButtons[0]!);
    expect(onOpenPlugin).toHaveBeenCalledTimes(1);
    await click(alphaButtons[1]!);
    expect(onDepClick).toHaveBeenCalledTimes(1);

    const sandboxBtn = Array.from(modal.querySelectorAll("button")).find(
      (b) => b.textContent === "Sandbox",
    )!;
    await click(sandboxBtn);
    expect(onFeatureClick).toHaveBeenCalledTimes(1);

    // Confirm download: unified progress bar appears and shows live progress.
    const confirmBtn = modal.querySelector(
      '[data-testid="batch-install-confirm"]',
    ) as HTMLButtonElement;
    await click(confirmBtn);
    await settle();

    expect(started).toEqual(["@acme/alpha"]);
    expect(modal.textContent).toContain("Downloading 1/2 plugins…");
    const bar = modal.querySelector('[role="progressbar"]');
    expect(bar).not.toBeNull();
    expect(Number(bar!.getAttribute("aria-valuenow"))).toBeGreaterThan(0);
    expect(Number(bar!.getAttribute("aria-valuenow"))).toBeLessThan(50);

    // Finish first -> automatically runs second -> completes at 100%.
    releaseFirst();
    await settle();
    await settle();

    expect(started).toEqual(["@acme/alpha", "@acme/beta"]);
    expect(onComplete).toHaveBeenCalledWith({
      installed: ["@acme/alpha", "@acme/beta"],
      failed: [],
    });
    expect(modal.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("100");
  });

  it("folds into one 32px progress bar with clear 'Downloading X/N plugins…' wording", async () => {
    let release!: () => void;
    const runInstall = vi.fn(
      (_item: BatchPluginItem, cb: { onProgress: (r: number, t: number | null) => void }) => {
        cb.onProgress(256 * 1024, 1024 * 1024);
        return new Promise<{ loadError?: string }>((resolve) => {
          release = () => resolve({});
        });
      },
    );

    await mount(
      h(PluginBatchInstallModal, {
        open: true,
        items: ITEMS,
        runInstall,
        onClose: vi.fn(),
      }),
    );

    const modal = document.body.querySelector('[data-testid="batch-plugin-install-modal"]')!;
    expect(modal.getAttribute("aria-modal")).toBe("false");
    expect(modal.getAttribute("data-expanded")).toBe("true");

    await click(modal.querySelector('[data-testid="batch-install-confirm"]') as HTMLButtonElement);
    await settle();

    // Fold during download: body collapses into a single 32px integrated progress bar.
    await click(
      modal.querySelector('[data-testid="batch-install-toggle-fold"]') as HTMLButtonElement,
    );
    await settle();
    expect(modal.getAttribute("data-expanded")).toBe("false");
    expect(modal.querySelector('[data-testid="batch-install-body"]')).toBeNull();
    const progressEl = modal.querySelector('[role="progressbar"]');
    expect(progressEl).not.toBeNull();
    expect(progressEl!.className).toContain("h-8");
    expect(modal.textContent).toContain("Downloading 1/2 plugins…");

    // Expand again: full body and plugin list return.
    await click(
      modal.querySelector('[data-testid="batch-install-toggle-fold"]') as HTMLButtonElement,
    );
    await settle();
    expect(modal.getAttribute("data-expanded")).toBe("true");
    expect(modal.querySelector('[data-testid="batch-install-body"]')).not.toBeNull();

    release();
    await settle();
  });

  it("groups multi-machine downloads, runs machines concurrently, and retries failed items only", async () => {
    let failRemote = true;
    const started: string[] = [];
    const multiItems: BatchPluginItem[] = [
      {
        specifier: "@acme/wsl",
        title: "WSL",
        machineId: "local",
        machineLabel: "This server",
        reasons: [{ kind: "feature", label: "Sandbox" }],
      },
      {
        specifier: "@acme/bwrap",
        title: "Bwrap",
        machineId: "gpu-node-1",
        machineLabel: "gpu-node-1",
        reasons: [{ kind: "feature", label: "Sandbox" }],
      },
    ];

    const runInstall = vi.fn(async (item: BatchPluginItem) => {
      started.push(`${item.machineId}:${item.specifier}`);
      if (item.machineId === "gpu-node-1" && failRemote) {
        throw new Error("could not reach github.com");
      }
      return {};
    });
    const onOpenSources = vi.fn();
    const onConfigureWithAi = vi.fn();

    await mount(
      h(PluginBatchInstallModal, {
        open: true,
        items: multiItems,
        runInstall,
        onOpenSources,
        onConfigureWithAi,
        onClose: vi.fn(),
      }),
    );

    const modal = document.body.querySelector('[data-testid="batch-plugin-install-modal"]')!;
    expect(modal.querySelector('[data-testid="batch-machine-local"]')).not.toBeNull();
    expect(modal.querySelector('[data-testid="batch-machine-gpu-node-1"]')).not.toBeNull();

    await click(modal.querySelector('[data-testid="batch-install-confirm"]') as HTMLButtonElement);
    await settle();
    await settle();

    // Local succeeded even while gpu-node-1 failed.
    expect(started).toEqual(["local:@acme/wsl", "gpu-node-1:@acme/bwrap"]);
    const recovery = modal.querySelector('[data-testid="batch-install-failure-recovery"]');
    expect(recovery).not.toBeNull();
    expect(modal.textContent).toContain("gpu-node-1");
    expect(modal.textContent).toContain("could not reach github.com");

    await click(
      modal.querySelector('[data-testid="batch-failure-manual-config"]') as HTMLButtonElement,
    );
    expect(onOpenSources).toHaveBeenCalledTimes(1);

    await click(
      modal.querySelector('[data-testid="batch-failure-agent-config"]') as HTMLButtonElement,
    );
    expect(onConfigureWithAi).toHaveBeenCalledWith([
      {
        specifier: "@acme/bwrap",
        error: "could not reach github.com",
        machineId: "gpu-node-1",
        kind: "download",
      },
    ]);

    // Retry only retries the failed remote item, skipping already-installed local item.
    failRemote = false;
    started.length = 0;
    await click(modal.querySelector('[data-testid="batch-install-retry"]') as HTMLButtonElement);
    await settle();
    await settle();
    expect(started).toEqual(["gpu-node-1:@acme/bwrap"]);
    expect(modal.querySelector('[data-testid="batch-install-failure-recovery"]')).toBeNull();
  });

  it("handles the same specifier across two machines concurrently with divergent installed/queued/loading outcomes", async () => {
    const resolvers = new Map<string, (val: { queued?: boolean; loading?: boolean }) => void>();
    const started: string[] = [];
    const onComplete = vi.fn();

    const items: BatchPluginItem[] = [
      {
        specifier: "@acme/shared",
        title: "Shared",
        machineId: "local",
        machineLabel: "This server",
      },
      {
        specifier: "@acme/shared",
        title: "Shared",
        machineId: "gpu-node-1",
        machineLabel: "gpu-node-1",
      },
      {
        specifier: "@acme/loader",
        title: "Loader",
        machineId: "local",
        machineLabel: "This server",
      },
    ];

    const runInstall = vi.fn(
      (item: BatchPluginItem) =>
        new Promise<{ queued?: boolean; loading?: boolean }>((resolve) => {
          const key = `${item.machineId}:${item.specifier}`;
          started.push(key);
          resolvers.set(key, resolve);
        }),
    );

    await mount(
      h(PluginBatchInstallModal, {
        open: true,
        jobId: "job-multi-same",
        items,
        runInstall,
        onComplete,
        onClose: vi.fn(),
      }),
    );

    const modal = document.body.querySelector('[data-testid="batch-plugin-install-modal"]')!;
    await click(modal.querySelector('[data-testid="batch-install-confirm"]') as HTMLButtonElement);
    await settle();

    // Both machines started concurrently for the same specifier, while local's second package waits.
    expect(started).toEqual(["local:@acme/shared", "gpu-node-1:@acme/shared"]);

    // Remote acknowledges desired state as queued (NOT installed).
    resolvers.get("gpu-node-1:@acme/shared")!({ queued: true });
    await settle();
    const remoteRow = modal.querySelector(
      '[data-testid="batch-item-@acme/shared"][data-machine-id="gpu-node-1"]',
    )!;
    expect(remoteRow.getAttribute("data-status")).toBe("queued");
    expect(remoteRow.textContent).toContain("Queued on target");

    // Local first package finishes installed -> local second package starts -> finishes loading.
    resolvers.get("local:@acme/shared")!({});
    await settle();
    expect(started).toEqual([
      "local:@acme/shared",
      "gpu-node-1:@acme/shared",
      "local:@acme/loader",
    ]);
    resolvers.get("local:@acme/loader")!({ loading: true });
    await settle();
    await settle();

    expect(onComplete).toHaveBeenCalledWith({
      jobId: "job-multi-same",
      installed: ["@acme/shared"],
      queued: ["@acme/shared"],
      loading: ["@acme/loader"],
      failed: [],
    });
    expect(modal.textContent).toContain("1 installed, 1 queued, 1 loading");
  });

  it("locks a running job against parent item/jobId replacement", async () => {
    let release!: () => void;
    const onComplete = vi.fn();
    const job1Items: BatchPluginItem[] = [{ specifier: "@acme/first", title: "First" }];
    const job2Items: BatchPluginItem[] = [{ specifier: "@acme/second", title: "Second" }];

    const runInstall = vi.fn(
      () =>
        new Promise<Record<string, never>>((resolve) => {
          release = () => resolve({});
        }),
    );

    const render = (jobId: string, items: BatchPluginItem[]) =>
      mount(
        h(PluginBatchInstallModal, {
          open: true,
          jobId,
          items,
          runInstall,
          onComplete,
          onClose: vi.fn(),
        }),
      );

    await render("job-1", job1Items);
    const modal = document.body.querySelector('[data-testid="batch-plugin-install-modal"]')!;
    await click(modal.querySelector('[data-testid="batch-install-confirm"]') as HTMLButtonElement);
    await settle();

    // Parent attempts to replace items/jobId while job-1 is still running.
    await render("job-2", job2Items);
    expect(modal.querySelector('[data-testid="batch-item-@acme/first"]')).not.toBeNull();
    expect(modal.querySelector('[data-testid="batch-item-@acme/second"]')).toBeNull();

    release();
    await settle();
    await settle();
    expect(onComplete).toHaveBeenCalledWith({
      jobId: "job-1",
      installed: ["@acme/first"],
      failed: [],
    });
  });

  it("clears row bytes on loading stage while keeping aggregate high-water progress", async () => {
    let emitProgress!: (r: number, t: number | null) => void;
    let emitStage!: (s: InstallStage) => void;
    let release!: () => void;

    await mount(
      h(PluginBatchInstallModal, {
        open: true,
        items: [{ specifier: "@acme/alpha", title: "Alpha" }],
        runInstall: (_item, cbs) => {
          emitProgress = cbs.onProgress;
          emitStage = cbs.onStage;
          return new Promise((resolve) => {
            release = () => resolve({});
          });
        },
        onClose: vi.fn(),
      }),
    );

    const modal = document.body.querySelector('[data-testid="batch-plugin-install-modal"]')!;
    await click(modal.querySelector('[data-testid="batch-install-confirm"]') as HTMLButtonElement);
    await settle();

    await act(async () => {
      emitStage({ stage: "installing", source: "channel" });
      emitProgress(512 * 1024, 1024 * 1024);
    });
    const row = modal.querySelector('[data-testid="batch-item-@acme/alpha"]')!;
    expect(row.textContent).toContain("512");
    const pctBefore = Number(
      modal.querySelector('[data-testid="batch-install-progress"]')?.getAttribute("aria-valuenow"),
    );

    await act(async () => {
      emitStage({ stage: "loading" });
    });
    expect(row.textContent).not.toContain("512");
    const pctAfter = Number(
      modal.querySelector('[data-testid="batch-install-progress"]')?.getAttribute("aria-valuenow"),
    );
    expect(pctAfter).toBeGreaterThanOrEqual(pctBefore);

    release();
    await settle();
  });

  it("renders both impactNote and dontAskLabel, persists dontAskAgain on Download, and hides source recovery on load errors", async () => {
    const onConfirm = vi.fn();
    const onOpenSources = vi.fn();
    const onConfigureWithAi = vi.fn();

    await mount(
      h(PluginBatchInstallModal, {
        open: true,
        inlinePortal: true,
        impactNote: "Installing may interrupt running tasks.",
        dontAskLabel: "Don't ask again for this machine",
        items: [{ specifier: "@acme/broken", title: "Broken" }],
        runInstall: async () => ({ loadError: "ReferenceError in plugin entrypoint" }),
        onConfirm,
        onOpenSources,
        onConfigureWithAi,
        onClose: vi.fn(),
      }),
    );

    // inlinePortal renders inside the mount container (reachable inside a modal focus trap), not body root.
    const modal = document.body.querySelector('[data-testid="batch-plugin-install-modal"]')!;
    expect(modal.textContent).toContain("Installing may interrupt running tasks.");
    expect(modal.textContent).toContain("Don't ask again for this machine");

    const checkbox = modal.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(checkbox).not.toBeNull();
    await click(checkbox);
    await click(modal.querySelector('[data-testid="batch-install-confirm"]') as HTMLButtonElement);
    await settle();
    await settle();

    expect(onConfirm).toHaveBeenCalledWith({ dontAskAgain: true });
    // Pure post-download load error hides the source-config recommendation strip.
    expect(modal.querySelector('[data-testid="batch-install-failure-recovery"]')).toBeNull();
    expect(modal.querySelector('[data-testid="batch-install-retry"]')).not.toBeNull();
  });
});

describe("cancelling a batch download", () => {
  type Callbacks = {
    onProgress: (r: number, t: number | null) => void;
    onStage: (s: InstallStage) => void;
    onRun?: (run: { cancellable: boolean }) => void;
    signal?: AbortSignal;
  };
  const B = en.plugins.installModel.batch;
  const modal = () => document.body.querySelector('[data-testid="batch-plugin-install-modal"]')!;
  const row = (specifier: string) =>
    modal().querySelector<HTMLElement>(`[data-testid="batch-item-${specifier}"]`)!;
  const rowCancel = (specifier: string) =>
    modal().querySelector<HTMLButtonElement>(`[data-testid="batch-item-cancel-${specifier}"]`);

  /**
   * An install the server can cancel until `commit()`: aborting its signal rolls it back (409
   * install_cancelled); `finish()` lands it.
   */
  function serverInstalls(lateRun?: string) {
    const runs = new Map<
      string,
      {
        finish: () => void;
        fail: () => void;
        announce: () => void;
        commit: () => void;
        progress: (received: number) => void;
      }
    >();
    const runInstall = vi.fn((item: BatchPluginItem, cb: Callbacks) => {
      const announce = () => cb.onRun?.({ cancellable: true });
      if (lateRun !== item.specifier) announce();
      return new Promise<Record<string, never>>((resolve, reject) => {
        runs.set(item.specifier, {
          finish: () => resolve({}),
          fail: () => reject(new Error("Connection lost")),
          announce,
          commit: () => cb.onRun?.({ cancellable: false }),
          progress: (received) => cb.onProgress(received, 1024),
        });
        cb.signal?.addEventListener("abort", () =>
          reject(new ApiError(409, "install_cancelled", "The install was cancelled.")),
        );
      });
    });
    return {
      runInstall,
      started: () => runInstall.mock.calls.map(([item]) => item.specifier),
      finish: (specifier: string) => act(async () => runs.get(specifier)!.finish()),
      fail: (specifier: string) => act(async () => runs.get(specifier)!.fail()),
      announce: (specifier: string) => act(async () => runs.get(specifier)!.announce()),
      commit: (specifier: string) => act(async () => runs.get(specifier)!.commit()),
      progress: (specifier: string, received: number) =>
        act(async () => runs.get(specifier)!.progress(received)),
    };
  }

  const localBatch = ["alpha", "beta", "gamma", "delta", "epsilon"].map((specifier) => ({
    specifier,
    title: specifier,
    machineId: "here",
  }));

  async function startMarketBatch(server: ReturnType<typeof serverInstalls>, items = localBatch) {
    const onComplete = vi.fn();
    const onRunningChange = vi.fn();
    const { unmount } = await mount(
      h(PluginBatchInstallModal, {
        open: true,
        parallelMachineId: "here",
        items,
        runInstall: server.runInstall,
        onComplete,
        onRunningChange,
        onClose: vi.fn(),
      }),
    );
    expect(server.started()).toEqual([]);
    await click(modal().querySelector('[data-testid="batch-install-confirm"]')!);
    return { onComplete, onRunningChange, unmount };
  }

  it("fills free local slots in selection order and keeps remote submissions sequential", async () => {
    const server = serverInstalls();
    const { onComplete, onRunningChange } = await startMarketBatch(server, [
      localBatch[0]!,
      ...localBatch,
      { specifier: "one", title: "One", machineId: "remote" },
      { specifier: "two", title: "Two", machineId: "remote" },
    ]);
    expect(server.started()).toEqual(["alpha", "beta", "gamma", "one"]);
    expect(row("delta").dataset.status).toBe("pending");
    await server.progress("beta", 512);
    await server.progress("alpha", 256);
    expect(row("alpha").textContent).toContain("256");
    expect(row("beta").textContent).toContain("512");
    await server.finish("beta");
    expect(server.started()).toEqual(["alpha", "beta", "gamma", "one", "delta"]);
    await server.finish("one");
    expect(row("two").dataset.status).toBe("running");
    expect(row("epsilon").dataset.status).toBe("pending");
    for (const name of ["gamma", "epsilon", "delta", "two"]) {
      await server.finish(name);
    }
    expect(onComplete).not.toHaveBeenCalled();
    expect(onRunningChange.mock.calls).toEqual([[true]]);
    await server.finish("alpha");
    expect(onRunningChange.mock.calls).toEqual([[true], [false]]);
    expect(onComplete).toHaveBeenCalledExactlyOnceWith({
      installed: ["alpha", "beta", "gamma", "delta", "epsilon", "one", "two"],
      failed: [],
    });
  });

  it("cancels one local stream and retries only its failed neighbour", async () => {
    const server = serverInstalls();
    const { onComplete } = await startMarketBatch(server, localBatch.slice(0, 4));
    await click(rowCancel("beta")!);
    expect(row("beta").dataset.status).toBe("cancelled");
    expect(row("delta").dataset.status).toBe("running");
    await server.fail("alpha");
    await server.finish("delta");
    await server.finish("gamma");
    expect(onComplete).toHaveBeenCalledExactlyOnceWith({
      installed: ["gamma", "delta"],
      failed: [
        { specifier: "alpha", machineId: "here", kind: "download", error: "Connection lost" },
      ],
      cancelled: ["beta"],
    });
    await click(modal().querySelector('[data-testid="batch-install-retry"]')!);
    expect(server.started()).toEqual(["alpha", "beta", "gamma", "delta", "alpha"]);
    await server.finish("alpha");
    expect(onComplete).toHaveBeenLastCalledWith({
      installed: ["alpha", "gamma", "delta"],
      failed: [],
      cancelled: ["beta"],
    });
  });

  it("excludes cancelled market rows from live progress and keeps them in the final summary", async () => {
    const server = serverInstalls();
    const items = localBatch.slice(0, 4).map((item) => ({
      ...item,
      reasons: [{ kind: "requester", label: B.reasonManual, manual: true } as const],
    }));
    await startMarketBatch(server, items);
    const progress = () => modal().querySelector('[role="progressbar"]')!;
    expect(modal().textContent).toContain(B.headerRunning(3, 4));
    await click(rowCancel("delta")!);
    expect(modal().textContent).toContain(B.headerRunning(3, 3));
    await click(rowCancel("gamma")!);
    await server.progress("alpha", 256);
    await server.progress("beta", 768);
    expect(progress().getAttribute("aria-valuenow")).toBe("53");

    await click(rowCancel("beta")!);
    expect(row("beta").textContent).toContain(B.statusCancelled);
    expect(modal().textContent).toContain(B.headerRunning(1, 1));
    expect(progress().getAttribute("aria-label")).toBe(B.progressLabel(1));
    expect(progress().getAttribute("aria-valuenow")).toBe("53");
    await click(modal().querySelector('[data-testid="batch-install-toggle-fold"]')!);
    await server.progress("alpha", 896);
    expect(modal().textContent).toContain(B.foldedRunning(1, 1));
    expect(progress().getAttribute("aria-label")).toBe(B.progressLabel(1));
    expect(progress().getAttribute("aria-valuenow")).toBe("81");

    await server.finish("alpha");
    expect(modal().textContent).toContain(B.withCancelled(B.foldedCompleted(1, 0, 0, 4), 3));
    expect(progress().getAttribute("aria-valuenow")).toBe("100");
  });

  it("cancels all eligible downloads even when a stream announces cancellation support late", async () => {
    const server = serverInstalls("gamma");
    const { onComplete } = await startMarketBatch(server);
    await server.commit("alpha");
    await click(modal().querySelector('[data-testid="batch-install-cancel-all"]')!);
    expect(row("beta").dataset.status).toBe("cancelled");
    expect(row("gamma").dataset.status).toBe("running");
    expect(row("alpha").dataset.status).toBe("running");
    await server.announce("gamma");
    expect(row("gamma").dataset.status).toBe("cancelled");
    expect(onComplete).not.toHaveBeenCalled();
    await server.finish("alpha");
    expect(server.started()).toEqual(["alpha", "beta", "gamma"]);
    expect(onComplete).toHaveBeenCalledExactlyOnceWith({
      installed: ["alpha"],
      failed: [],
      cancelled: ["beta", "gamma", "delta", "epsilon"],
    });
  });

  it("skips pending rows on unmount and reports the outcomes of the active streams", async () => {
    const server = serverInstalls();
    const { onComplete, unmount } = await startMarketBatch(server);
    await unmount();
    await server.progress("alpha", 512);
    for (const name of ["gamma", "alpha", "beta"]) await server.finish(name);
    expect(server.started()).toEqual(["alpha", "beta", "gamma"]);
    expect(onComplete).toHaveBeenCalledExactlyOnceWith({
      installed: ["alpha", "beta", "gamma"],
      failed: [],
      cancelled: ["delta", "epsilon"],
    });
  });

  it("keeps manual choices identifiable through confirmation, transfer and cancellation", async () => {
    const server = serverInstalls();
    const onOpenPlugin = vi.fn();
    const request = "Chosen from the marketplace";
    const impact = "Installing reloads the server plugins.";
    const items = ITEMS.map((item) => ({
      ...item,
      onOpenPlugin,
      reasons: [
        { kind: "requester", label: request, manual: true } as const,
        { kind: "update", from: "0.9.0", to: item.version! } as const,
      ],
    }));
    await mount(
      h(PluginBatchInstallModal, {
        open: true,
        parallelMachineId: "local",
        items,
        impactNote: impact,
        runInstall: server.runInstall,
        onClose: vi.fn(),
      }),
    );
    const title = row("@acme/alpha").querySelector<HTMLButtonElement>("button")!;
    expect(title.textContent).toBe("Alpha");
    expect(title.dataset.tooltip).toBe("@acme/alpha");
    expect(modal().textContent).not.toContain(request);
    expect(modal().textContent).toContain(impact);
    expect(row("@acme/alpha").textContent).toContain("0.9.0");
    await click(title);
    expect(onOpenPlugin).toHaveBeenCalledOnce();
    expect(server.started()).toEqual([]);
    await click(modal().querySelector('[data-testid="batch-install-confirm"]')!);
    await server.progress("@acme/beta", 384);
    const stop = rowCancel("@acme/alpha")!;
    expect(stop.getAttribute("aria-label")).toContain("Alpha");
    await click(stop);
    expect(row("@acme/alpha").dataset.status).toBe("cancelled");
    expect(row("@acme/beta").textContent).toContain("384");
    await click(modal().querySelector('[data-testid="batch-install-cancel-all"]')!);
    expect(row("@acme/beta").dataset.status).toBe("cancelled");
  });

  it("cancels the item under way and every queued one with Cancel all", async () => {
    const server = serverInstalls();
    const onComplete = vi.fn();
    await mount(
      h(PluginBatchInstallModal, {
        open: true,
        items: ITEMS,
        runInstall: server.runInstall,
        onComplete,
        onClose: vi.fn(),
      }),
    );
    await click(modal().querySelector('[data-testid="batch-install-confirm"]') as HTMLElement);
    await settle();
    expect(row("@acme/alpha").dataset.status).toBe("running");
    expect(rowCancel("@acme/alpha")).not.toBeNull();
    expect(rowCancel("@acme/beta")).not.toBeNull();

    await click(modal().querySelector('[data-testid="batch-install-cancel-all"]') as HTMLElement);
    await settle();
    await settle();
    expect(row("@acme/alpha").dataset.status).toBe("cancelled");
    expect(row("@acme/beta").dataset.status).toBe("cancelled");
    expect(row("@acme/alpha").textContent).toContain(B.statusCancelled);
    // The queued one never started.
    expect(server.runInstall).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        installed: [],
        failed: [],
        cancelled: ["@acme/alpha", "@acme/beta"],
      }),
    );
    expect(modal().textContent).toContain("2 cancelled");
    expect(modal().querySelector('[data-testid="batch-install-cancel-all"]')).toBeNull();
  });

  it("cancels one queued item from its row, and the rest of the batch goes on", async () => {
    const server = serverInstalls();
    const onComplete = vi.fn();
    await mount(
      h(PluginBatchInstallModal, {
        open: true,
        items: ITEMS,
        runInstall: server.runInstall,
        onComplete,
        onClose: vi.fn(),
      }),
    );
    await click(modal().querySelector('[data-testid="batch-install-confirm"]') as HTMLElement);
    await settle();
    await click(rowCancel("@acme/beta")!);
    expect(row("@acme/beta").dataset.status).toBe("cancelled");
    expect(row("@acme/alpha").dataset.status).toBe("running");
    await server.finish("@acme/alpha");
    await settle();
    expect(row("@acme/alpha").dataset.status).toBe("done");
    expect(server.runInstall).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ installed: ["@acme/alpha"], cancelled: ["@acme/beta"] }),
    );
  });

  it("says Finishing… with no cancel for an item past its commit point, and Cancel all leaves it to land", async () => {
    const server = serverInstalls();
    await mount(
      h(PluginBatchInstallModal, {
        open: true,
        items: ITEMS,
        runInstall: server.runInstall,
        onClose: vi.fn(),
      }),
    );
    await click(modal().querySelector('[data-testid="batch-install-confirm"]') as HTMLElement);
    await settle();
    await server.commit("@acme/alpha");
    expect(row("@acme/alpha").textContent).toContain(B.statusFinishing);
    expect(rowCancel("@acme/alpha")).toBeNull();
    await click(modal().querySelector('[data-testid="batch-install-cancel-all"]') as HTMLElement);
    await server.finish("@acme/alpha");
    await settle();
    expect(row("@acme/alpha").dataset.status).toBe("done");
    expect(row("@acme/beta").dataset.status).toBe("cancelled");
    expect(server.runInstall).toHaveBeenCalledTimes(1);
  });
});
