// @vitest-environment jsdom
/**
 * A plugin's one button and its install popover: one decision, then the install runs to the end.
 *
 * - Given an install under way, the button says the step it is at in its one-line words —
 *   looking up, downloading with its percent, starting, adding to the agents — busy, over the
 *   install's staged bar; a press shows the step in a sentence and that it cannot be stopped.
 * - Given an admin's Install of a plugin not on the server, the popover lists the agents with the
 *   pre-selected one ticked and says in one line where it installs; its one press starts the
 *   install with that choice — server, then agents — and closes, asking nothing else. The ticked
 *   agent can be changed before the press; closing the popover starts nothing, and nothing is
 *   added to an agent without the press.
 * - A package known to carry server modules alone asks no agents; one whose contents are unknown
 *   still lists them; enabling a module the build ships with nothing for agents starts at once.
 * - A plugin an admin put on the server and no agent has reads "Add to agent", and its popover
 *   only adds it.
 * - A member asks an admin from the popover; asking never starts an install.
 * - A stopped install's button is Retry, which runs it again at once; the card says why in place
 *   of its description, and the page's note offers the next steps.
 * - The card leads with the plugin's cover; the page opens the agents list from its count.
 * - Given a module the build ships that another Project's shared table lists, its page's Disable
 *   server module is held, saying why.
 * - Given an install under way on the plugin's page, the bar stands under its buttons with the
 *   step, the download's bytes and its log, folded.
 * - Given Uninstall on the page, the popover ticks every agent that has it and, for an admin, the
 *   server's copy when nothing else uses it; its one press starts that uninstall.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentSummary, PluginIndexEntry, PluginItem } from "@prismshadow/penguin-server/api";
import { PluginCard, type PluginCardProps } from "../src/features/plugins/plugin-card";
import type { PluginRow } from "../src/features/plugins/plugin-groups";
import type { ServerRun } from "../src/features/plugins/server-installs";
import { LocaleProvider } from "../src/state/locale";
import { setActiveStrings } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { formatBytes } from "../src/lib/format";
import { click, mount, pressEscape, run, unmountAll } from "./helpers/dom";

const words = en.plugins.installModel;

beforeEach(() => {
  localStorage.setItem("penguin.lang", "en");
  setActiveStrings(en);
});
afterEach(unmountAll);

const ENTRY: PluginIndexEntry = {
  name: "@penguinharness/computer-use",
  version: "0.2.18",
  description: "Computer use.",
  authors: ["Prism Shadow"],
  license: "Apache-2.0",
  offline: { version: "0.2.18", library: true, modules: true },
};

/** Not on the server yet: a market row, its offline archive saying it carries a Skill. */
const marketRow: PluginRow = {
  key: "module:@penguinharness/computer-use",
  name: "computer-use",
  category: "office-productivity",
  module: { specifier: ENTRY.name, entry: ENTRY, state: "none", shipped: false },
};

const LIBRARY: PluginItem = {
  name: "computer-use",
  package: ENTRY.name,
  source: "installed",
  version: "0.2.18",
  description: "Computer use.",
  skills: [{ name: "computer-use", description: "", version: "2026.11.19.1" }],
  hooks: [],
  mcpServers: [],
};

/** On the server: installed by an admin, its module listed and running. */
const installedRow: PluginRow = {
  ...marketRow,
  key: "library:computer-use",
  library: LIBRARY,
  module: { ...marketRow.module!, state: "active" },
};

const agent = (agentId: string): AgentSummary => ({ agentId }) as AgentSummary;

const props = (over: Partial<PluginCardProps> = {}): PluginCardProps => ({
  row: marketRow,
  status: "available",
  usage: null,
  categoryTitle: "Office",
  showCategory: true,
  targets: [
    { key: "writer", agent: agent("writer"), machine: null },
    { key: "helper", agent: agent("helper"), machine: null },
  ],
  defaultTargetKey: "helper",
  installed: new Map(),
  isAdmin: true,
  isOwner: true,
  projectId: "A",
  run: null,
  blocked: false,
  onInstall: vi.fn(),
  onRetry: vi.fn(),
  onQuickStart: vi.fn(),
  onToggleInstall: vi.fn(async () => true),
  onUpdateOutdated: vi.fn(async () => undefined),
  onModuleApply: vi.fn(),
  onMcpChanged: vi.fn(),
  ...over,
});

const runOf = (over: Partial<ServerRun>): ServerRun => ({
  projectId: "A",
  machineId: "self",
  specifier: ENTRY.name,
  install: true,
  update: false,
  phase: "running",
  step: "server",
  server: true,
  stages: ["check", "fetch", "start", "agents"],
  stage: null,
  progress: null,
  attach: null,
  plan: null,
  detach: null,
  failure: null,
  retry: null,
  startedAt: 0,
  uninstall: false,
  log: [],
  ...over,
});

const show = (p: PluginCardProps) => mount(h(LocaleProvider, null, h(PluginCard, p)));
const buttonNamed = (name: string) =>
  [...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === name);
const buttonWithText = (text: string, scope: ParentNode = document) =>
  [...scope.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
/** The plugin's one button: its words, then the plugin's title. */
const installControl = (label: string) => buttonNamed(`${label} · computer-use`);
const popover = () => document.querySelector("[data-install-popover]");
/** The popover's agents, each as `name:ticked`. */
const agentRows = () => [
  ...(popover()?.querySelectorAll('[data-testid="install-agents"] label') ?? []),
];
const agentsListed = () =>
  agentRows().map(
    (row) =>
      `${row.querySelector("span.flex-1")!.textContent}:${row.querySelector("input")!.checked}`,
  );
const tick = (name: string) =>
  agentRows()
    .find((row) => row.querySelector("span.flex-1")!.textContent === name)!
    .querySelector("input")!;
/** The staged bar's segments under `scope`, each as `stage:state`. */
const stagesOf = (scope: ParentNode) =>
  [...scope.querySelectorAll("[data-stage]")].map(
    (segment) => `${segment.getAttribute("data-stage")}:${segment.getAttribute("data-state")}`,
  );

describe("the button under way", () => {
  it("says each step the install reaches, over the install's staged bar", async () => {
    const steps: Array<[Partial<ServerRun>, string]> = [
      [{ stage: { stage: "checking" } }, words.stepShort.checking],
      [{ progress: { received: 40, total: 100 } }, en.plugins.downloading(40)],
      [{ stage: { stage: "installing", source: "offline" } }, words.stepShort.fromOffline],
      [{ stage: { stage: "loading" } }, words.stepShort.loading],
      [{ step: "agents", attach: { added: 0, total: 1 } }, words.stepShort.adding],
    ];
    for (const [step, label] of steps) {
      const page = await show(props({ run: runOf(step) }));
      expect(installControl(label), label).toBeDefined();
      expect(installControl(label)!.getAttribute("aria-busy"), label).toBe("true");
      expect(installControl(label)!.querySelector('[role="progressbar"]'), label).not.toBeNull();
      await page.unmount();
    }
  });

  it("says the step in a sentence when pressed, and that it carries on", async () => {
    await show(props({ run: runOf({ stage: { stage: "checking" } }) }));
    await click(installControl(words.stepShort.checking)!);
    expect(popover()!.getAttribute("data-install-popover")).toBe("running");
    expect(popover()!.textContent).toContain(words.checking);
    expect(popover()!.textContent).toContain(words.noCancel);
    expect(stagesOf(popover()!)).toEqual([
      "check:running",
      "fetch:pending",
      "start:pending",
      "agents:pending",
    ]);
  });

  it("stands under the page's buttons with the step, the bytes and its log, folded", async () => {
    const progress = { received: 12_300_000, total: 45_600_000 };
    const log = [
      { at: 0, level: "info" as const, text: "Resolved @penguinharness/computer-use" },
      { at: 1, level: "info" as const, text: "Downloading 45600000 bytes" },
    ];
    await show(props({ surface: "page", run: runOf({ progress, log }) }));
    const status = document.querySelector('[data-testid="plugin-run"]')!;
    expect(status.querySelector('[data-testid="plugin-run-bytes"]')!.textContent).toBe(
      `${formatBytes(progress.received)} / ${formatBytes(progress.total)}`,
    );
    expect(status.textContent).toContain(words.downloadingNow);
    const fold = buttonWithText(words.showLog, status)!;
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    await click(fold);
    expect(status.querySelector('[role="log"]')!.textContent).toContain(
      "Downloading 45600000 bytes",
    );
  });
});

describe("an uninstall", () => {
  it("ticks every agent that has it and the server's copy no one else uses, then starts with that", async () => {
    const holders = {
      package: ENTRY.name,
      plugin: "computer-use",
      onServer: true,
      shipped: false,
      shared: [],
      agents: [
        { projectId: "A", projectName: "A", agentId: "writer", agentName: "writer" },
        { projectId: "A", projectName: "A", agentId: "helper", agentName: "helper" },
      ],
    };
    const p = props({
      row: installedRow,
      status: "installed",
      surface: "page",
      usage: { usedBy: ["writer", "helper"], behind: [] },
      onUninstall: vi.fn(),
      loadHolders: vi.fn(async () => holders),
    });
    await show(p);
    await click(document.querySelector('[data-action="uninstall"]')!);
    await run(async () => {});
    expect(popover()!.getAttribute("data-install-popover")).toBe("uninstall");
    const server = popover()!.querySelector<HTMLInputElement>('[data-testid="uninstall-server"]')!;
    expect(server.checked).toBe(true);
    await click(buttonWithText(en.skills.uninstall, popover()!)!);
    expect(p.onUninstall).toHaveBeenCalledWith({
      targets: [
        expect.objectContaining({ key: "writer" }),
        expect.objectContaining({ key: "helper" }),
      ],
      server: true,
      stages: ["agents", "server"],
    });
    expect(popover()).toBeNull();
  });
});

describe("an install of a plugin not on the server", () => {
  it("asks once, with the pre-selected agent ticked, then starts with that choice and asks nothing else", async () => {
    const p = props();
    await show(p);
    await click(installControl(en.skills.install)!);
    expect(popover()!.querySelector('[role="progressbar"]')).toBeNull();
    // The pre-selected agent comes first, ticked; the others are there to tick.
    expect(agentsListed()).toEqual(["helper:true", "writer:false"]);
    expect(popover()!.textContent).toContain(words.whereServer);
    await click(buttonWithText(en.skills.install, popover()!)!);
    expect(p.onInstall).toHaveBeenCalledOnce();
    expect(p.onInstall).toHaveBeenCalledWith(
      expect.objectContaining({
        server: true,
        targets: [expect.objectContaining({ key: "helper", agentId: "helper", machineId: null })],
        stages: ["check", "fetch", "start", "agents"],
      }),
    );
    expect(popover()).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(p.onToggleInstall).not.toHaveBeenCalled();
  });

  it("lets the pre-selected agent be changed before the press", async () => {
    const p = props();
    await show(p);
    await click(installControl(en.skills.install)!);
    await click(tick("helper"));
    await click(tick("writer"));
    await click(buttonWithText(en.skills.install, popover()!)!);
    expect(p.onInstall).toHaveBeenCalledWith(
      expect.objectContaining({ targets: [expect.objectContaining({ key: "writer" })] }),
    );
  });

  it("starts nothing and adds to no agent when it is closed", async () => {
    const p = props();
    await show(p);
    await click(installControl(en.skills.install)!);
    await pressEscape();
    expect(popover()).toBeNull();
    expect(p.onInstall).not.toHaveBeenCalled();
    expect(p.onToggleInstall).not.toHaveBeenCalled();
  });

  it("asks no agents for a package of server modules alone, and lists them when its contents are unknown", async () => {
    for (const known of [true, false]) {
      const { offline: _offline, ...published } = ENTRY;
      const entry = known
        ? { ...published, offline: { version: ENTRY.version, library: false, modules: true } }
        : published;
      const row = { ...marketRow, module: { ...marketRow.module!, entry } };
      const p = props({ row });
      const page = await show(p);
      await click(installControl(en.skills.install)!);
      expect(popover()!.querySelector('[data-testid="install-agents"]') !== null).toBe(!known);
      await click(buttonWithText(en.skills.install, popover()!)!);
      expect(p.onInstall).toHaveBeenCalledWith(
        expect.objectContaining({ server: true, targets: known ? [] : [expect.anything()] }),
      );
      await page.unmount();
    }
  });

  it("starts enabling a shipped module with nothing for agents at once", async () => {
    const shipped: PluginRow = {
      key: "module:@penguinharness/sandbox-bwrap",
      name: "sandbox-bwrap",
      category: "sandbox",
      module: {
        specifier: "@penguinharness/sandbox-bwrap",
        entry: undefined,
        state: "none",
        shipped: true,
      },
    };
    const p = props({ row: shipped });
    await show(p);
    await click(buttonNamed(`${en.skills.install} · sandbox-bwrap`)!);
    expect(popover()).toBeNull();
    expect(p.onInstall).toHaveBeenCalledWith(
      expect.objectContaining({ server: true, targets: [], stages: ["start"] }),
    );
  });

  it.each(["card", "page"] as const)(
    "lets a member ask an admin from the plugin's %s, which starts nothing",
    async (surface) => {
      const onAskAdmin = vi.fn(async () => undefined);
      const p = props({ surface, isAdmin: false, onAskAdmin });
      await show(p);
      await click(installControl(en.skills.install)!);
      expect(popover()!.textContent).toContain(words.askBody);
      await click(buttonWithText(words.askAdmin, popover()!)!);
      expect(onAskAdmin).toHaveBeenCalledOnce();
      expect(popover()!.textContent).toContain(words.asked);
      expect(p.onInstall).not.toHaveBeenCalled();
    },
  );
});

describe("a stopped install", () => {
  const reason = "@penguinharness/computer-use is not published on registry.npmjs.org yet.";
  const stopped = runOf({
    phase: "failed",
    stage: { stage: "installing", source: "channel" },
    progress: { received: 60, total: 100 },
    failure: {
      failure: { text: reason, report: null },
      stage: { stage: "installing", source: "channel" },
      progress: { received: 60, total: 100 },
    },
  });

  it("reads Retry, says why in place of the description, and runs again at once", async () => {
    const p = props({ run: stopped });
    await show(p);
    const retry = installControl(en.common.retry)!;
    // The bar stays where the server's last report stood.
    expect(stagesOf(retry)).toEqual([
      "check:done",
      "fetch:stopped",
      "start:pending",
      "agents:pending",
    ]);
    expect(document.querySelector('[data-store="alert"]')!.textContent).toContain(reason);
    await click(retry);
    expect(p.onRetry).toHaveBeenCalledOnce();
    expect(popover()).toBeNull();
  });

  it("offers the next steps on the plugin's page", async () => {
    const p = props({
      run: stopped,
      surface: "page",
      onOpenSources: vi.fn(),
      onImportFile: vi.fn(),
      onDismissFailure: vi.fn(),
    });
    await show(p);
    const note = document.querySelector('[data-testid="install-failure"]')!;
    expect(note.textContent).toContain(reason);
    await click(buttonWithText(words.sourcesSettings, note)!);
    await click(buttonWithText(words.importFromFile, note)!);
    await click(buttonWithText(words.dismiss, note)!);
    expect(p.onOpenSources).toHaveBeenCalledOnce();
    expect(p.onImportFile).toHaveBeenCalledOnce();
    expect(p.onDismissFailure).toHaveBeenCalledOnce();
  });
});

describe("a plugin on the server", () => {
  it("that no agent has reads Add to agent, and its popover only adds it", async () => {
    const p = props({ row: installedRow, status: "installed", usage: { usedBy: [], behind: [] } });
    await show(p);
    await click(installControl(words.addToAgents)!);
    expect(popover()!.getAttribute("data-install-popover")).toBe("add");
    expect(popover()!.textContent).not.toContain(words.whereServer);
    await click(buttonWithText(words.add, popover()!)!);
    expect(p.onInstall).toHaveBeenCalledWith(
      expect.objectContaining({
        server: false,
        targets: [expect.objectContaining({ key: "helper" })],
        stages: ["agents"],
      }),
    );
  });

  it("lists every agent on its page's count, where one more is added", async () => {
    const p = props({
      row: installedRow,
      status: "installed",
      surface: "page",
      usage: { usedBy: ["writer"], behind: [] },
    });
    await show(p);
    await click(buttonWithText(en.plugins.marketAgentInstalls(1))!);
    expect(document.querySelector('[data-testid="plugin-agents"]')).not.toBeNull();
    await click(buttonNamed(words.addToAgent("helper"))!);
    expect(p.onToggleInstall).toHaveBeenCalledWith("helper", LIBRARY, true);
  });
});

describe("the market's card", () => {
  it("leads with the plugin's cover, its version in the corner", async () => {
    await show(props());
    const cover = document.querySelector('[data-store="cover"]')!;
    expect(cover.querySelector('[data-part="cover"]')).not.toBeNull();
    expect(document.querySelector(".showcase-card-version")!.textContent).toBe("v0.2.18");
  });

  it("dims its cover under the install ring while an install runs", async () => {
    await show(props({ run: runOf({ stage: { stage: "checking" } }) }));
    const overlay = document.querySelector('[data-store="cover"] [data-store="install"]');
    expect(overlay!.getAttribute("data-state")).toBe("running");
  });
});

describe("a shipped module another Project shares", () => {
  it("holds its page's Disable server module, saying why", async () => {
    const shared: PluginRow = {
      key: "module:@penguinharness/sandbox-bwrap",
      name: "sandbox-bwrap",
      category: "sandbox",
      module: {
        specifier: "@penguinharness/sandbox-bwrap",
        entry: undefined,
        state: "active",
        shipped: true,
        shared: true,
        removeBlocked: en.plugins.sharedHint,
      },
    };
    await show(props({ row: shared, status: "installed", surface: "page" }));
    await click(buttonNamed(en.plugins.moreActions("sandbox-bwrap"))!);
    const disable = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
      (item) => item.textContent?.includes(words.disableModule),
    )!;
    expect(disable.disabled || disable.getAttribute("aria-disabled") === "true").toBe(true);
    expect(disable.textContent).toContain(en.plugins.sharedHint);
  });
});
