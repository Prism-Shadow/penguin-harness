// @vitest-environment jsdom
/**
 * A plugin's one install control and its guide (plugin-install-guide.tsx): About, the Agents,
 * the install with the server first, then Done.
 *
 * - Given a server install under way, the card's install control says the step it is at, in its
 *   one-line words — looking up, downloading with its percent, installing, starting — over the
 *   install's staged bar; the flow says the step as a sentence under the same bar.
 * - Given a plugin not on the server whose offline archive carries Agent content, an admin's
 *   Install opens the guide on About with no bar: it says what installing on the server does;
 *   Next picks the Agents (the current one ticked) and Install hands the server install to the
 *   page; while it runs the guide shows the staged bar and the step's sentence, and says the
 *   install carries on if the guide is closed; a failure stops the bar where the server's reports
 *   stood, with the reason, Try again and the next steps (Plugin Sources, a zip import).
 * - Given the install this guide ran is complete, the guide installs on the chosen Agents and says
 *   the plugin is ready and who has it.
 * - Members can request an Agent package or an unread release, from the card or its detail.
 *   A request never runs the server install or opens the Agent step.
 * - A prepared plugin goes from About to its Agents; Back returns without installing, and only
 *   the chosen copy is added. An Agent that has it reads Installed and cannot be chosen again.
 * - Given a module the build ships that another Project's shared table lists, the detail's
 *   Disable server module is held and described by the shared tag and its hint.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentSummary, PluginIndexEntry, PluginItem } from "@prismshadow/penguin-server/api";
import {
  PluginCard,
  type PluginCardProps,
} from "@prismshadow/penguin-library-plugin/web/plugin-card";
import type { PluginRow } from "@prismshadow/penguin-library-plugin/web/plugin-groups";
import { LocaleProvider, setActiveStrings, en } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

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
  marketCard: true,
  layout: "cover",
  row: marketRow,
  status: "available",
  usage: null,
  categoryTitle: "Office",
  showCategory: true,
  targets: [{ key: "helper", agent: agent("helper"), machine: null }],
  installed: new Map(),
  canQuickStart: false,
  isAdmin: true,
  isOwner: true,
  projectId: "A",
  busy: false,
  blocked: false,
  onQuickStart: vi.fn(),
  onToggleInstall: vi.fn(async () => true),
  onUpdateOutdated: vi.fn(async () => undefined),
  onModuleApply: vi.fn(),
  onMcpChanged: vi.fn(),
  ...over,
});

const show = (p: PluginCardProps) => mount(h(LocaleProvider, null, h(PluginCard, p)));
const buttonNamed = (name: string) =>
  [...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === name);
const buttonWithText = (text: string, scope: ParentNode = document) =>
  [...scope.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
/** The market card's install control: its words, then the card's title. */
const installControl = (label: string) => buttonNamed(`${label} · computer-use`);
/** The dialog on top: the guide over the detail it may be opened from. */
const dialog = () => [...document.querySelectorAll('[role="dialog"]')].at(-1) ?? null;
/** The staged bar's segments under `scope`, each as `stage:state`. */
const stagesOf = (scope: ParentNode) =>
  [...scope.querySelectorAll("[data-stage]")].map(
    (segment) => `${segment.getAttribute("data-stage")}:${segment.getAttribute("data-state")}`,
  );

describe("the install control under way", () => {
  it("says each step the server install reaches", async () => {
    const steps: Array<[Partial<PluginCardProps>, string]> = [
      [{ stage: { stage: "checking" } }, words.stepShort.checking],
      [{ progress: { received: 40, total: 100 } }, en.plugins.downloading(40)],
      [{ stage: { stage: "installing", source: "offline" } }, words.stepShort.fromOffline],
      [{ stage: { stage: "loading" } }, words.stepShort.loading],
    ];
    for (const [step, label] of steps) {
      const page = await show(props({ busy: true, ...step }));
      expect(installControl(label), label).toBeDefined();
      // The same staged bar the flow draws, at the control's size.
      expect(installControl(label)!.querySelector('[role="progressbar"]'), label).not.toBeNull();
      await page.unmount();
    }
  });
});

/** The guide's step on show, by its name in the step trail; Done once every step is done. */
const step = () => {
  const trail = dialog()?.querySelectorAll("[data-step-state]") ?? [];
  const current = dialog()?.querySelector('[aria-current="step"]');
  if (current) return current.textContent?.replace(/^\d+/, "");
  const all = [...trail];
  return all.length > 0 && all.every((li) => li.getAttribute("data-step-state") === "done")
    ? all.at(-1)!.textContent
    : undefined;
};
const next = () => click(dialog()!.querySelector<HTMLElement>("[data-guide-next]")!);
const guide = en.plugins.guide;

describe("the guide of a plugin not on the server", () => {
  it("explains the shared server copy on About, then installs on the server and the chosen Agent", async () => {
    const onInstallServer = vi.fn();
    await show(props({ onInstallServer }));
    await click(installControl(en.skills.install)!);
    expect(step()).toBe(guide.steps.about);
    expect(dialog()!.querySelector('[role="progressbar"]')).toBeNull();
    expect(dialog()!.textContent).toContain(words.prepareForAgents);
    await next();
    expect(step()).toBe(guide.steps.location);
    expect(dialog()!.querySelector<HTMLInputElement>('input[aria-label="helper"]')!.checked).toBe(
      true,
    );
    await click(buttonWithText(en.skills.install, dialog()!)!);
    expect(step()).toBe(guide.steps.installing);
    expect(onInstallServer).toHaveBeenCalledOnce();
  });

  it("distinguishes a confirmed server-only package from a listing with unknown contents", async () => {
    for (const known of [true, false]) {
      const { offline: _offline, ...published } = ENTRY;
      const entry = known
        ? { ...published, offline: { version: ENTRY.version, library: false, modules: true } }
        : published;
      const row = { ...marketRow, module: { ...marketRow.module!, entry } };
      const page = await show(props({ row }));
      await click(installControl(en.skills.install)!);
      expect(dialog()!.textContent).toContain(known ? words.prepareService : words.preparePackage);
      expect(dialog()!.textContent).toContain(known ? guide.module : guide.addsUnknown);
      // Nothing for an Agent: no location step.
      expect(dialog()!.querySelector("[data-guide-next]")).toBeNull();
      await page.unmount();
    }
  });

  it("shows the step's sentence under the staged bar while it runs, and a failure with its next steps", async () => {
    const running = await show(props({ busy: true, stage: { stage: "checking" } }));
    await click(installControl(words.stepShort.checking)!);
    expect(step()).toBe(guide.steps.installing);
    const status = dialog()!.querySelector('[role="status"]')!;
    expect(status.textContent).toContain(words.checking);
    expect(stagesOf(status)).toEqual(["check:running", "fetch:pending", "start:pending"]);
    expect(dialog()!.textContent).toContain(words.noCancel);
    expect(buttonWithText(words.background, dialog()!)).toBeDefined();
    await running.unmount();

    const reason = "@penguinharness/computer-use is not published on registry.npmjs.org yet.";
    const onInstallServer = vi.fn();
    const p = props({
      failure: {
        failure: { text: reason, report: null },
        stage: { stage: "installing", source: "channel" },
        progress: { received: 60, total: 100 },
      },
      onInstallServer,
      onOpenSources: vi.fn(),
      onImportFile: vi.fn(),
    });
    const page = await show(p);
    await click(installControl(en.skills.install)!);
    await next();
    await click(buttonWithText(en.skills.install, dialog()!)!);
    expect(onInstallServer).toHaveBeenCalledOnce();
    // The server's report of the failure lands while the guide waits on it.
    await page.rerender(h(LocaleProvider, null, h(PluginCard, { ...p, busy: false })));
    const failure = dialog()!.querySelector('[data-testid="install-failure"]')!;
    expect(failure.textContent).toContain(words.failedTitle("computer-use"));
    expect(failure.textContent).toContain(reason);
    // The bar stops in the download, where the server's last report stood.
    expect(stagesOf(dialog()!)).toEqual(["check:done", "fetch:stopped", "start:pending"]);
    await click(buttonWithText(en.common.retry, dialog()!)!);
    expect(onInstallServer).toHaveBeenCalledTimes(2);
    await click(buttonWithText(words.sourcesSettings)!);
    await click(buttonWithText(words.importFromFile)!);
    expect(p.onOpenSources).toHaveBeenCalledOnce();
    expect(p.onImportFile).toHaveBeenCalledOnce();
  });

  it.each(["archive", "published card", "published detail"])(
    "lets a member request a package from its %s",
    async (entryPoint) => {
      const onAskAdmin = vi.fn(async () => undefined);
      const onInstallServer = vi.fn();
      const { offline: _offline, ...published } = ENTRY;
      const row =
        entryPoint === "archive"
          ? marketRow
          : { ...marketRow, module: { ...marketRow.module!, entry: published } };
      await show(props({ row, isAdmin: false, onAskAdmin, onInstallServer }));
      if (entryPoint === "published detail") {
        await click(document.querySelector<HTMLElement>(".showcase-card-open")!);
        await click(buttonNamed(`${words.askAdmin} computer-use`)!);
      } else {
        await click(installControl(en.skills.install)!);
      }
      const flow = [...document.querySelectorAll('[role="dialog"]')].at(-1)!;
      expect(flow.textContent).toContain(words.askBody);
      expect(buttonWithText(words.installServer, flow)).toBeUndefined();
      await click(buttonWithText(words.askAdmin, flow)!);
      expect(onAskAdmin).toHaveBeenCalledOnce();
      expect(onInstallServer).not.toHaveBeenCalled();
      expect(flow.textContent).toContain(words.asked);
      expect(flow.querySelector("input[type=checkbox]")).toBeNull();
    },
  );
});

describe("the install this guide ran, once the server has the plugin", () => {
  it("installs on the chosen Agent, then says the plugin is ready and who has it", async () => {
    const before = props({ onInstallServer: vi.fn() });
    const page = await show(before);
    await click(installControl(en.skills.install)!);
    await next();
    await click(buttonWithText(en.skills.install, dialog()!)!);
    // The server runs the install, then its answer lands: the card now carries the library plugin.
    await page.rerender(h(LocaleProvider, null, h(PluginCard, { ...before, busy: true })));
    const after = {
      ...before,
      row: installedRow,
      status: "installed" as const,
      usage: { usedBy: [], behind: [] },
    };
    await page.rerender(h(LocaleProvider, null, h(PluginCard, after)));
    await vi.waitFor(() => expect(step()).toBe(guide.steps.done));
    expect(before.onToggleInstall).toHaveBeenCalledWith("helper", LIBRARY, true);
    expect(dialog()!.textContent).toContain(words.doneTitle("computer-use"));
    expect(dialog()!.textContent).toContain(words.doneAgents("helper"));
  });
});

describe("a plugin on the server", () => {
  it("goes from About to the Agents and adds only the chosen copy", async () => {
    const other = { key: "writer", agent: agent("writer"), machine: null };
    const p = props({
      row: installedRow,
      status: "installed",
      usage: { usedBy: [], behind: [] },
      targets: [{ key: "helper", agent: agent("helper"), machine: null }, other],
      currentAgentId: "helper",
    });
    await show(p);
    await click(installControl(en.skills.install)!);
    expect(dialog()!.textContent).toContain(guide.skills(1));
    await next();
    expect(dialog()!.querySelector('[role="progressbar"]')).toBeNull();
    expect(dialog()!.querySelector<HTMLInputElement>('input[aria-label="helper"]')!.checked).toBe(
      true,
    );
    expect(dialog()!.querySelector<HTMLInputElement>('input[aria-label="writer"]')!.checked).toBe(
      false,
    );
    await click(buttonWithText(guide.back, dialog()!)!);
    expect(step()).toBe(guide.steps.about);
    expect(p.onToggleInstall).not.toHaveBeenCalled();
    await next();
    await click(buttonWithText(en.skills.install, dialog()!)!);
    await vi.waitFor(() => expect(step()).toBe(guide.steps.done));
    expect(p.onToggleInstall).toHaveBeenCalledOnce();
    expect(p.onToggleInstall).toHaveBeenCalledWith("helper", LIBRARY, true);
  });

  it("marks an Agent that has it as installed, not to choose again", async () => {
    await show(
      props({
        row: installedRow,
        status: "installed",
        usage: { usedBy: ["helper"], behind: [] },
        targets: [
          { key: "helper", agent: agent("helper"), machine: null },
          { key: "writer", agent: agent("writer"), machine: null },
        ],
        layout: "cover",
        onOpenChat: vi.fn(),
      }),
    );
    await click(document.querySelector<HTMLElement>(".showcase-card-open")!);
    await click(buttonNamed(`${words.installAgent} computer-use`)!);
    await next();
    const helper = dialog()!.querySelector<HTMLInputElement>('input[aria-label="helper"]')!;
    expect(helper.disabled).toBe(true);
    expect(dialog()!.textContent).toContain(guide.alreadyInstalled);
  });
});

describe("the guide's Agents of one name", () => {
  it("tells namesakes apart by their ids, and one Agent's machines by the machine", async () => {
    const named = (agentId: string) => ({ agentId, name: "On-call" }) as AgentSummary;
    await show(
      props({
        row: installedRow,
        status: "installed",
        targets: [
          { key: "alpha", agent: named("alpha"), machine: null },
          { key: "beta", agent: named("beta"), machine: null },
          { key: "writer", agent: agent("writer"), machine: null },
          {
            key: "writer@gpu",
            agent: agent("writer"),
            machine: { machineId: "gpu", label: "gpu" },
          } as PluginCardProps["targets"][number],
        ],
      }),
    );
    await click(installControl(en.skills.install)!);
    await next();
    const names = [...dialog()!.querySelectorAll('input[type="checkbox"]')].map((box) =>
      box.getAttribute("aria-label"),
    );
    // The same Agent on another machine is no namesake: its machine tells it apart.
    expect(names).toEqual([
      "On-call alpha",
      "On-call beta",
      "writer",
      `writer ${en.chat.machineTag("gpu")}`,
    ]);
    expect(dialog()!.textContent).toContain("alpha");
  });
});

describe("the detail of a plugin an admin put on the server", () => {
  it("offers an admin its removal from the server, which the page confirms", async () => {
    const onServerUninstall = vi.fn();
    await show(props({ row: installedRow, status: "installed", onServerUninstall }));
    await click(document.querySelector<HTMLElement>(".showcase-card-open")!);
    await click(buttonNamed(`${words.uninstallServer} computer-use`)!);
    expect(onServerUninstall).toHaveBeenCalledTimes(1);
  });

  it("offers a member no removal from the server", async () => {
    await show(
      props({ row: installedRow, status: "installed", isAdmin: false, onServerUninstall: vi.fn() }),
    );
    await click(document.querySelector<HTMLElement>(".showcase-card-open")!);
    expect(buttonNamed(`${words.uninstallServer} computer-use`)).toBeUndefined();
  });
});

describe("a shipped Skill with a Project server module", () => {
  const row = (state: NonNullable<PluginRow["module"]>["state"]): PluginRow => ({
    ...installedRow,
    library: { ...LIBRARY, source: "builtin", modules: true },
    module: { ...installedRow.module!, shipped: true, state },
  });
  it("enables the server module once, then installs on the chosen Agents", async () => {
    const apply = vi.fn();
    await show(props({ row: row("none"), onInstallServer: apply }));
    await click(installControl(en.skills.install)!);
    expect(dialog()!.querySelector('[role="progressbar"]')).toBeNull();
    await next();
    await click(buttonWithText(en.skills.install, dialog()!)!);
    expect(apply).toHaveBeenCalledOnce();
  });
  it("enables the server module even when every Agent already has the Skill", async () => {
    const apply = vi.fn();
    await show(
      props({
        row: row("none"),
        onInstallServer: apply,
        usage: { usedBy: ["helper"], behind: [] },
        onOpenChat: vi.fn(),
      }),
    );
    // The row offers Open (an Agent has the Skill); the detail's Install opens the guide.
    await click(document.querySelector<HTMLElement>(".showcase-card-open")!);
    await click(buttonNamed(`${en.skills.install} computer-use`)!);
    await next();
    await click(buttonWithText(en.skills.install, dialog()!)!);
    expect(apply).toHaveBeenCalledOnce();
  });
  it("keeps the member's Agent install and shows that the Project module is off", async () => {
    await show(props({ row: row("none"), isAdmin: false }));
    await click(installControl(en.skills.install)!);
    expect(dialog()!.textContent).toContain(words.projectServiceOff);
    expect(buttonWithText(words.enableNow, dialog()!)).toBeUndefined();
    await next();
    expect(step()).toBe(guide.steps.location);
  });
  it("shows a module-loading failure even when the package already carries a Skill", async () => {
    const failed = row("failed");
    failed.module!.error = "The module did not load.";
    await show(props({ row: failed, status: "failed" }));
    await click(installControl(en.skills.install)!);
    expect(dialog()!.textContent).toContain("The module did not load.");
    expect(dialog()!.querySelector('[role="progressbar"]')).toBeNull();
  });
});

describe("a shipped module another Project shares", () => {
  it("holds the detail's Disable server module, described by the shared tag and its hint", async () => {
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
    await show(props({ row: shared, status: "installed", layout: "row", marketCard: false }));
    await click(document.querySelector<HTMLElement>("[data-plugin] button")!);
    const disable = buttonNamed(`${words.disableModule} sandbox-bwrap`)!;
    expect(disable.disabled).toBe(true);
    const ids = disable.getAttribute("aria-describedby")!.split(" ");
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual([
      en.plugins.sharedTag,
      en.plugins.sharedHint,
    ]);
  });
});
