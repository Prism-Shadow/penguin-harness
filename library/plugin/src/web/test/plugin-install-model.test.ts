// @vitest-environment jsdom
/**
 * A plugin's one install control and its guide (plugin-install-guide.tsx): About, the Agents,
 * then the install as one run — the server first, the library reading it, each Agent, its apps —
 * that ends on Open.
 *
 * - Given a server install under way, the card's install control says the step it is at, in its
 *   one-line words — looking up, downloading with its percent, installing, starting — over the
 *   install's staged bar; the flow says the step as a sentence under the same bar.
 * - Given a plugin not on the server whose offline archive carries Agent content, an admin's
 *   Install opens the guide on About with no bar: it says what installing on the server does;
 *   Next picks the Agents (the current one ticked) and Install hands the server install to the
 *   page; while it runs the guide shows its step line, and says the install carries on if the
 *   guide is closed; a failure marks the step it stopped at with the reason, Retry and the next
 *   steps (Plugin Sources, a zip import).
 * - Given a market package nobody has read, with a workbench: one Install runs the server's part,
 *   waits for the library to read it, adds it to the chosen Agent and loads its app, and ends on
 *   Open — no second Install. A step that fails in the middle says why, and Retry picks the run
 *   up there without running the server's part again. The run's log is folded until asked.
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
import { click, mount, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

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
/** Every step of the trail is done: the run ended well. */
const trailDone = () => {
  const all = [...(dialog()?.querySelectorAll("[data-step-state]") ?? [])];
  return all.length > 0 && all.every((li) => li.getAttribute("data-step-state") === "done");
};
/** The run's step line, each step as `key:state`. */
const runSteps = () =>
  [...(dialog()?.querySelectorAll("li[data-step]") ?? [])].map(
    (li) => `${li.getAttribute("data-step")}:${li.getAttribute("data-state")}`,
  );
const quiet = expect.objectContaining({ quiet: true });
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

  it("asks where only when the package may carry something for Agents", async () => {
    for (const known of [true, false]) {
      const { offline: _offline, ...published } = ENTRY;
      const entry = known
        ? { ...published, offline: { version: ENTRY.version, library: false, modules: true } }
        : published;
      const row = { ...marketRow, module: { ...marketRow.module!, entry } };
      const page = await show(props({ row }));
      await click(installControl(en.skills.install)!);
      expect(dialog()!.textContent).toContain(
        known ? words.prepareService : words.prepareForAgents,
      );
      expect(dialog()!.textContent).toContain(known ? guide.module : guide.addsUnknown);
      // Server modules alone: no location step. Not read yet: it may have Agent content, so ask.
      expect(dialog()!.querySelector("[data-guide-next]") === null).toBe(known);
      await page.unmount();
    }
  });

  it("shows the server's step while it runs, and a failure at its step with the next steps", async () => {
    const running = await show(props({ busy: true, stage: { stage: "checking" } }));
    await click(installControl(words.stepShort.checking)!);
    expect(step()).toBe(guide.steps.installing);
    expect(runSteps()).toEqual(["fetch:current", "modules:pending"]);
    expect(dialog()!.textContent).toContain(words.noCancel);
    expect(buttonWithText(words.background, dialog()!)).toBeDefined();
    await running.unmount();

    const reason = "@penguinharness/computer-use is not published on registry.example.com yet.";
    const failure = {
      failure: { text: reason, report: null },
      stage: { stage: "installing" as const, source: "channel" as const },
      progress: { received: 60, total: 100 },
    };
    const onInstallServer = vi.fn(async () => ({ ok: false as const, failure }));
    const p = props({ onInstallServer, onOpenSources: vi.fn(), onImportFile: vi.fn() });
    await show(p);
    await click(installControl(en.skills.install)!);
    await next();
    await click(buttonWithText(en.skills.install, dialog()!)!);
    expect(onInstallServer).toHaveBeenCalledOnce();
    // The download is where it stopped: its step says why, the Agent's has not started.
    await waitFor(() => runSteps()[0] === "fetch:failed");
    expect(runSteps()).toEqual(["fetch:failed", "modules:pending", "agent:helper:pending"]);
    expect(dialog()!.querySelector('li[data-step="fetch"]')!.textContent).toContain(reason);
    expect(dialog()!.textContent).toContain(words.failedTitle("computer-use"));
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

/** A server install the test settles by hand. */
function deferredInstall() {
  let settle: (ok: boolean) => void = () => undefined;
  const fn = vi.fn(
    () =>
      new Promise<
        | { ok: true; response: null }
        | { ok: false; failure: NonNullable<PluginCardProps["failure"]> }
      >((resolve) => {
        settle = (ok) =>
          resolve(
            ok
              ? { ok: true, response: null }
              : {
                  ok: false,
                  failure: { failure: { text: "no", report: null }, stage: null, progress: null },
                },
          );
      }),
  );
  return { fn, settle: (ok: boolean) => settle(ok) };
}

describe("the install this guide ran, once the server has the plugin", () => {
  it("installs on the chosen Agent, then says the plugin is ready and who has it", async () => {
    const server = deferredInstall();
    const before = props({ onInstallServer: server.fn });
    const page = await show(before);
    await click(installControl(en.skills.install)!);
    await next();
    await click(buttonWithText(en.skills.install, dialog()!)!);
    // The server's answer lands, then the library is read: the card now carries the plugin.
    server.settle(true);
    const after = {
      ...before,
      row: installedRow,
      status: "installed" as const,
      usage: { usedBy: [], behind: [] },
    };
    await page.rerender(h(LocaleProvider, null, h(PluginCard, after)));
    await vi.waitFor(() => expect(trailDone()).toBe(true));
    expect(before.onToggleInstall).toHaveBeenCalledWith("helper", LIBRARY, true, quiet);
    expect(dialog()!.textContent).toContain(words.doneTitle("computer-use"));
    expect(dialog()!.textContent).toContain(words.doneAgents("helper"));
  });
});

describe("the install as one run", () => {
  /** A market package nobody has read yet, whose index entry says it has a workbench. */
  const { offline: _offline, ...published } = ENTRY;
  const flashRow: PluginRow = {
    ...marketRow,
    module: { ...marketRow.module!, entry: { ...published, keywords: ["workbench"] } },
  };
  const FLASH: PluginItem = {
    ...LIBRARY,
    modules: false,
    workbenches: [{ name: "flashcards", version: "2026.12.01.1" }],
  };
  const flashInstalled: PluginRow = { ...installedRow, library: FLASH };
  /** The server's workbench route: the app loads clean, or with `error`. */
  const workbenchRoute = (error: string | null) =>
    stubFetch((request) =>
      json(
        request.path.endsWith("/reload")
          ? { workbench: { id: "flashcards", error: null } }
          : { workbenches: [{ id: "flashcards", error }], enabled: true },
      ),
    );

  it("takes a workbench plugin from one Install to Open, with no second Install", async () => {
    const fetch = workbenchRoute(null);
    const server = deferredInstall();
    const p = props({ row: flashRow, onInstallServer: server.fn, onOpenApp: vi.fn() });
    const page = await show(p);
    await click(installControl(en.skills.install)!);
    // Not read yet, so the guide asks where it goes.
    await next();
    await click(buttonWithText(en.skills.install, dialog()!)!);
    expect(runSteps()).toEqual(["fetch:current", "agent:helper:pending", "apps:pending"]);
    server.settle(true);
    const installs = new Map([
      [
        "helper",
        {
          skills: new Map([["computer-use", "2026.11.19.1"]]),
          workbenches: new Map([["flashcards", { plugin: "computer-use", version: "1" }]]),
          hooks: new Map(),
          mcp: new Map(),
        },
      ],
    ]);
    await page.rerender(
      h(LocaleProvider, null, h(PluginCard, { ...p, row: flashInstalled, status: "installed" })),
    );
    await vi.waitFor(() => expect(trailDone()).toBe(true));
    expect(runSteps()).toEqual(["fetch:done", "agent:helper:done", "apps:done"]);
    expect(server.fn).toHaveBeenCalledOnce();
    expect(p.onToggleInstall).toHaveBeenCalledOnce();
    expect(p.onToggleInstall).toHaveBeenCalledWith("helper", FLASH, true, quiet);
    // The app was loaded on the Agent it went to.
    expect(fetch.requests.map((r) => `${r.method} ${r.path}?${r.query}`)).toEqual([
      "GET /api/projects/A/agents/helper/workbenches?id=flashcards",
    ]);
    // Open opens the app with that Agent.
    await page.rerender(
      h(
        LocaleProvider,
        null,
        h(PluginCard, {
          ...p,
          row: flashInstalled,
          status: "installed",
          usage: { usedBy: ["helper"], behind: [] },
          installed: installs,
        }),
      ),
    );
    await click(buttonWithText(en.plugins.openApp, dialog()!)!);
    expect(p.onOpenApp).toHaveBeenCalledOnce();
  });

  it("stops at a step that fails in the middle, and Retry picks up there", async () => {
    workbenchRoute(null);
    const server = deferredInstall();
    let calls = 0;
    const onToggleInstall = vi.fn(
      async (
        _key: string,
        _plugin: PluginItem,
        _on: boolean,
        report?: { quiet: true; onError: (why: string) => void },
      ) => {
        calls += 1;
        if (calls === 1) {
          report?.onError("The Agent's folder is read-only.");
          return false;
        }
        return true;
      },
    );
    const p = props({ row: flashRow, onInstallServer: server.fn, onToggleInstall });
    const page = await show(p);
    await click(installControl(en.skills.install)!);
    await next();
    await click(buttonWithText(en.skills.install, dialog()!)!);
    server.settle(true);
    const after = { ...p, row: flashInstalled, status: "installed" as const };
    await page.rerender(h(LocaleProvider, null, h(PluginCard, after)));
    await vi.waitFor(() => expect(runSteps()).toContain("agent:helper:failed"));
    expect(runSteps()).toEqual(["fetch:done", "agent:helper:failed", "apps:pending"]);
    expect(dialog()!.querySelector('li[data-step="agent:helper"]')!.textContent).toContain(
      "The Agent's folder is read-only.",
    );
    // No server next steps for an Agent's failure: only Retry.
    expect(dialog()!.querySelector('[data-testid="install-failure"]')).toBeNull();
    await click(buttonWithText(en.common.retry, dialog()!)!);
    await vi.waitFor(() => expect(trailDone()).toBe(true));
    // The server's part is not run again; the Agent's is.
    expect(server.fn).toHaveBeenCalledOnce();
    expect(onToggleInstall).toHaveBeenCalledTimes(2);
  });

  it("keeps the run's log folded until asked, the server's own lines in it", async () => {
    workbenchRoute(null);
    const server = deferredInstall();
    const serverLog = [
      { at: Date.now(), text: "Installed computer-use 0.2.18 into this server's plugin library." },
    ];
    const p = props({ row: flashRow, onInstallServer: server.fn });
    const page = await show(p);
    await click(installControl(en.skills.install)!);
    await next();
    await click(buttonWithText(en.skills.install, dialog()!)!);
    const fold = () => dialog()!.querySelector("[data-log-fold]")!;
    expect(fold().getAttribute("data-log-fold")).toBe("closed");
    expect(fold().querySelector('[role="log"]')!.closest("[hidden]")).not.toBeNull();
    // The server's lines arrive while its install runs.
    await page.rerender(h(LocaleProvider, null, h(PluginCard, { ...p, serverLog })));
    server.settle(true);
    await page.rerender(
      h(LocaleProvider, null, h(PluginCard, { ...p, serverLog, row: flashInstalled })),
    );
    await vi.waitFor(() => expect(trailDone()).toBe(true));
    expect(fold().getAttribute("data-log-fold")).toBe("closed");
    await click(buttonWithText(en.plugins.run.showLog, dialog()!)!);
    expect(fold().getAttribute("data-log-fold")).toBe("open");
    const log = fold().querySelector('[role="log"]')!.textContent!;
    expect(log).toContain("into this server's plugin library");
    expect(log).toContain(en.plugins.run.log.agentDone("helper"));
    expect(log).toContain(en.plugins.run.log.done);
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
    await vi.waitFor(() => expect(trailDone()).toBe(true));
    expect(p.onToggleInstall).toHaveBeenCalledOnce();
    expect(p.onToggleInstall).toHaveBeenCalledWith("helper", LIBRARY, true, quiet);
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
