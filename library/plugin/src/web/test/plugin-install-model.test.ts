// @vitest-environment jsdom
/**
 * A plugin's one install control and its guide (plugin-install-guide.tsx): one page with the
 * plugin and where it goes, then the install as one run — the server first, the library reading
 * it, the Agent, its apps — that ends on Open.
 *
 * - Given a plugin whose state is still loading, its card neither claims it is installed nor
 *   offers an action. When the state arrives the card offers Install.
 * - Given a server install under way, the card's install control says the step it is at, in its
 *   one-line words — looking up, downloading with its percent, installing, starting.
 *   The guide tracks the current step, shows a percentage only with a known download size
 *   and replaces progress with the outcome when the server finishes.
 * - Given a plugin not on the server whose offline archive carries Agent content, an admin's
 *   Install opens the guide with no bar and no explanation, its location the one Agent there is,
 *   and its Install hands the server install to the page; while it runs the guide shows its step
 *   line, and offers to carry on in the background; a failure marks the step it stopped at with
 *   the reason, Retry and the next steps (Plugin Sources, a zip import).
 * - Given a market package nobody has read, with a workbench: one Install runs the server's part,
 *   waits for the library to read it, adds it to the chosen Agent and loads its app, and ends on
 *   Open — no second Install. A step that fails in the middle says why, and Retry picks the run
 *   up there without running the server's part again. The run's log is folded until asked.
 * - Cancelling an install: during the server's download the server is asked to
 *   cancel and, once it has rolled back, the guide says the install was cancelled, the step it
 *   stopped at marked, the log ending 「Cancelled」; going back and installing again runs a fresh
 *   install to its end. During the app's build the app in flight finishes, then what the run did
 *   is undone newest first — the plugin off the Agent (its data kept), the package out of the
 *   library — each said in the log. Past the server's commit point Cancel is the plain words
 *   「Finishing…」 and the install ends well; a server that never says it can cancel offers none.
 * - Members can request an Agent package or an unread release, from the card or its detail.
 *   A request never runs the server install or opens the Agent step.
 * - During a download the market row, card and detail show the reported fraction on the plugin
 *   icon. A screenshot cover returns once the install ends.
 * - When an Agent is still accepting a plugin in the background, reopening the guide shows that
 *   same step and never starts another install.
 * - A prepared plugin installs on one Agent, the current one to start with; another is chosen
 *   from the location's list, and only that copy is added. An Agent that has it reads Installed
 *   and cannot be chosen.
 * - Given an admin uninstalling the last Agent's copy with the library's removal ticked, the
 *   uninstall dialog stays on top to its end, and the lists are read again only once it closes.
 * - Uninstall on a downloaded package asks the page to confirm server removal. Members have no
 *   such action. A shared built-in module holds project removal with the shared tag and its hint.
 * - Install on a built-in service explains the Project change before starting. An existing Skill
 *   can still be added to an Agent by a member without changing the service.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentSummary, PluginIndexEntry, PluginItem } from "@prismshadow/penguin-server/api";
import {
  PluginCard,
  type PluginCardProps,
  type QuietWrite,
} from "@prismshadow/penguin-library-plugin/web/plugin-card";
import type { PluginRow } from "@prismshadow/penguin-library-plugin/web/plugin-groups";
import { ICONS } from "@prismshadow/penguin-ui";
import { LocaleProvider, setActiveStrings, en } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const words = en.plugins.installModel;
const removal = en.plugins.uninstallRun;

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
const buttonNamed = (name: string, scope: ParentNode = document) =>
  [...scope.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === name);
const buttonWithText = (text: string, scope: ParentNode = document) =>
  [...scope.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
/** The install action in the market, separate from any action on its detail. */
const installControl = (label: string) => {
  const card = document.querySelector("article[data-plugin='computer-use']")!;
  return label === en.skills.install
    ? buttonNamed(en.plugins.market.installNamed("computer-use"), card)
    : buttonNamed(`${label} · computer-use`, card);
};
/** The dialog on top: the guide over the detail it may be opened from. */
const dialog = () => [...document.querySelectorAll('[role="dialog"]')].at(-1) ?? null;

describe("the install control under way", () => {
  it("waits for the plugin's status before showing an action or an installed state", async () => {
    const card = await show(props({ pending: true }));
    const item = document.querySelector("article[data-plugin='computer-use']")!;
    expect(item.textContent).not.toContain(en.plugins.market.installed);
    expect(item.querySelectorAll("button")).toHaveLength(1);
    await card.rerender(h(LocaleProvider, null, h(PluginCard, props())));
    expect(installControl(en.skills.install)?.disabled).toBe(false);
  });

  it("names each active step and shows only a known download percentage in the button", async () => {
    const steps: Array<[Partial<PluginCardProps>, string, string]> = [
      [{ stage: { stage: "checking" } }, words.stepShort.checking, ""],
      [{ progress: { received: 40, total: null } }, en.plugins.downloading(null), ""],
      [{ progress: { received: 0, total: 100 } }, en.plugins.downloading(0), "0%"],
      [{ progress: { received: 40, total: 100 } }, en.plugins.downloading(40), "40%"],
      [{ stage: { stage: "installing", source: "offline" } }, words.stepShort.fromOffline, ""],
      [{ stage: { stage: "loading" } }, words.stepShort.loading, ""],
    ];
    for (const [step, label, amount] of steps) {
      const page = await show(props({ busy: true, ...step }));
      const action = installControl(label)!;
      expect(action.disabled).toBe(false);
      expect(action.getAttribute("aria-busy")).toBe("true");
      expect(action.getAttribute("data-tooltip")).toContain(label);
      expect(action.textContent).toBe(amount);
      if (!amount) expect(action.querySelector("svg")).not.toBeNull();
      await page.unmount();
    }
  });
});

/** The guide's page on show: the plugin with its location, or the run. */
const page = () => dialog()?.querySelector("[data-guide-page]")?.getAttribute("data-guide-page");
/** The run's step line, each step as `key:state`. */
const runSteps = () =>
  [...(dialog()?.querySelectorAll("li[data-step]") ?? [])].map(
    (li) => `${li.getAttribute("data-step")}:${li.getAttribute("data-state")}`,
  );
/** Every step of the run is done: it ended well. */
const trailDone = () => {
  const all = runSteps();
  return all.length > 0 && all.every((s) => s.endsWith(":done"));
};
/** The guide's Install, on its first page. */
const install = () => click(dialog()!.querySelector<HTMLElement>("[data-guide-install]")!);
/** Opens the location's list of Agents. */
const change = () => click(dialog()!.querySelector<HTMLElement>("[data-guide-change]")!);
/** The location's choice for an Agent, by the name it reads out. */
const choice = (name: string) =>
  dialog()!.querySelector<HTMLInputElement>(`input[type="radio"][aria-label="${name}"]`);
const quiet = expect.objectContaining({ quiet: true });
const guide = en.plugins.guide;
const progressBar = () => dialog()!.querySelector('[role="progressbar"]');

describe("the guide of a plugin not on the server", () => {
  it("shows the plugin and its one Agent on one page, and one Install runs the server's part", async () => {
    const onInstallServer = vi.fn();
    await show(props({ onInstallServer }));
    await click(installControl(en.skills.install)!);
    expect(page()).toBe("about");
    expect(dialog()!.querySelector('[role="progressbar"]')).toBeNull();
    expect(dialog()!.querySelector("[data-guide-location]")!.textContent).toContain("helper");
    await change();
    expect(choice("helper")!.checked).toBe(true);
    await install();
    expect(page()).toBe("installing");
    expect(onInstallServer).toHaveBeenCalledOnce();
  });

  it("asks where only when the package may carry something for Agents", async () => {
    for (const known of [true, false]) {
      const { offline: _offline, ...published } = ENTRY;
      const entry = known
        ? { ...published, offline: { version: ENTRY.version, library: false, modules: true } }
        : published;
      const row = { ...marketRow, module: { ...marketRow.module!, entry } };
      const shown = await show(props({ row }));
      await click(installControl(en.skills.install)!);
      // What it adds is said once it is known, and nothing stands in for it before.
      expect(dialog()!.querySelector("[data-guide-adds]")?.textContent ?? null).toBe(
        known ? guide.module : null,
      );
      // Server modules alone: no location. Not read yet: it may have Agent content, so ask.
      expect(dialog()!.querySelector("[data-guide-location]") === null).toBe(known);
      await shown.unmount();
    }
  });

  it("shows one progress indicator on the plugin and a measured percent only on the current download", async () => {
    const p = props({ busy: true, stage: { stage: "checking" } });
    const page = await show(p);
    await click(installControl(words.stepShort.checking)!);
    const steps = () => dialog()!.querySelector('h3[role="status"]')?.textContent;
    expect(steps()).toContain(guide.stepOf(1, 2));
    expect(dialog()!.querySelectorAll('[role="progressbar"]')).toHaveLength(1);
    expect(progressBar()!.getAttribute("data-icon-progress")).toBe("indeterminate");
    expect(dialog()!.querySelector("li[data-step] [data-live]")).toBeNull();
    expect(progressBar()!.getAttribute("aria-label")).toContain("computer-use");
    expect(progressBar()!.hasAttribute("aria-valuenow")).toBe(false);

    const report = (next: Partial<PluginCardProps>) =>
      page.rerender(h(LocaleProvider, null, h(PluginCard, { ...p, ...next })));
    await report({ progress: { received: 20, total: null } });
    expect(progressBar()!.hasAttribute("aria-valuenow")).toBe(false);
    expect(progressBar()!.querySelector('[data-live="spinner"]')).toBeNull();
    expect(dialog()!.querySelector('li[aria-current="step"]')!.textContent).toContain("20B");
    expect(dialog()!.textContent).not.toContain("%");

    await report({ progress: { received: 29, total: 100 } });
    expect(progressBar()!.getAttribute("aria-valuenow")).toBe("29");
    expect(dialog()!.textContent).toContain("29%");
    await report({ progress: { received: 20, total: 50 } });
    expect(progressBar()!.getAttribute("aria-valuenow")).toBe("40");
    expect(progressBar()!.getAttribute("data-icon-progress")).toBe("0.4");
    expect(progressBar()!.getAttribute("aria-valuetext")).toContain("40%");
    expect(dialog()!.textContent?.match(/40%/g)).toHaveLength(1);
    expect(dialog()!.querySelector('li[aria-current="step"]')!.textContent).toContain("40%");
    await report({ stage: { stage: "loading" } });
    expect(steps()).toContain(guide.stepOf(2, 2));
    expect(dialog()!.querySelector('li[aria-current="step"]')!.textContent).toBe(
      en.plugins.run.modules,
    );
    expect(progressBar()!.getAttribute("aria-valuetext")).toBe(en.plugins.run.modules);
    expect(progressBar()!.hasAttribute("aria-valuenow")).toBe(false);
    expect(dialog()!.textContent).not.toContain("40%");
    await report({ busy: false });
    expect(progressBar()).toBeNull();
    expect(dialog()!.textContent).toContain(words.doneTitle("computer-use"));
  });

  it("shows the server's step while it runs, and a failure at its step with the next steps", async () => {
    const running = await show(props({ busy: true, stage: { stage: "checking" } }));
    await click(installControl(words.stepShort.checking)!);
    expect(page()).toBe("installing");
    expect(runSteps()).toEqual(["fetch:current", "modules:pending"]);
    expect(buttonWithText(words.background, dialog()!)).toBeDefined();
    const reason = "@penguinharness/computer-use is not published on registry.example.com yet.";
    const failure = {
      failure: { text: reason, report: null },
      stage: { stage: "installing" as const, source: "channel" as const },
      progress: { received: 60, total: 100 },
    };
    await running.rerender(h(LocaleProvider, null, h(PluginCard, props({ failure }))));
    expect(progressBar()).toBeNull();
    expect(dialog()!.textContent).toContain(words.failedTitle("computer-use"));
    expect(dialog()!.textContent).toContain(reason);
    expect(buttonWithText(en.common.retry, dialog()!)).toBeUndefined();
    await running.unmount();

    const onInstallServer = vi.fn(async () => ({ ok: false as const, failure }));
    const p = props({ onInstallServer, onOpenSources: vi.fn(), onImportFile: vi.fn() });
    await show(p);
    await click(installControl(en.skills.install)!);
    await install();
    expect(onInstallServer).toHaveBeenCalledOnce();
    // The download is where it stopped: its step says why, the Agent's has not started.
    await waitFor(() => runSteps()[0] === "fetch:failed");
    expect(runSteps()).toEqual(["fetch:failed", "modules:pending", "agent:helper:pending"]);
    expect(progressBar()).toBeNull();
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
      expect(flow.querySelector("[data-guide-install]")).toBeNull();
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
  it("retries a library timeout without downloading or starting the service again", async () => {
    const server = deferredInstall();
    const refresh = vi.fn();
    const before = props({ onInstallServer: server.fn, onRefreshLibrary: refresh });
    const page = await show(before);
    await click(installControl(en.skills.install)!);
    await install();
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await act(async () => server.settle(true));
      expect(runSteps()).toEqual(["fetch:done", "modules:done", "agent:helper:current"]);
      expect(buttonWithText(en.common.cancel, dialog()!)).toBeUndefined();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(32_000);
      });
      expect(refresh).toHaveBeenCalled();
      expect(runSteps()).toEqual(["fetch:done", "modules:done", "agent:helper:failed"]);
      expect(dialog()!.textContent).toContain(en.plugins.run.libraryTimeout);
      expect(before.onToggleInstall).not.toHaveBeenCalled();
      refresh.mockClear();
      await click(buttonWithText(en.common.retry, dialog()!)!);
      expect(refresh).toHaveBeenCalledOnce();
      expect(server.fn).toHaveBeenCalledOnce();
      expect(runSteps()).toEqual(["fetch:done", "modules:done", "agent:helper:current"]);
      await page.rerender(h(LocaleProvider, null, h(PluginCard, { ...before, row: installedRow })));
      expect(trailDone()).toBe(true);
      expect(before.onToggleInstall).toHaveBeenCalledExactlyOnceWith(
        "helper",
        LIBRARY,
        true,
        quiet,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("installs on the chosen Agent, then says the plugin is ready and who has it", async () => {
    const server = deferredInstall();
    const before = props({ onInstallServer: server.fn });
    const page = await show(before);
    await click(installControl(en.skills.install)!);
    await install();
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
    await install();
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
    await click(buttonNamed(en.plugins.openApp, dialog()!)!);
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
    await install();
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
    await install();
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

describe("cancelling an install", () => {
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
  const cancelButton = () => buttonWithText(en.common.cancel, dialog()!);
  const logText = async () => {
    const fold = dialog()!.querySelector("[data-log-fold]")!;
    if (fold.getAttribute("data-log-fold") === "closed") {
      await click(buttonWithText(en.plugins.run.showLog, dialog()!)!);
    }
    return fold.querySelector('[role="log"]')!.textContent!;
  };

  it("undoes a completed download when cancelled while waiting for the library", async () => {
    const server = deferredInstall();
    const onRemoveFromLibrary = vi.fn(async () => null);
    const p = props({ row: flashRow, onInstallServer: server.fn, onRemoveFromLibrary });
    await show(p);
    await click(installControl(en.skills.install)!);
    await install();
    await act(async () => server.settle(true));
    expect(runSteps()).toEqual(["fetch:done", "agent:helper:current", "apps:pending"]);
    await click(cancelButton()!);
    expect(onRemoveFromLibrary).toHaveBeenCalledOnce();
    expect(p.onToggleInstall).not.toHaveBeenCalled();
    expect(runSteps()).toEqual(["fetch:pending", "agent:helper:stopped", "apps:pending"]);
  });

  it("cancels during the download: the server rolls back, the guide says so, and a second install lands", async () => {
    const server = deferredInstall();
    let rolledBack: () => void = () => undefined;
    const onInstallServer = vi.fn(
      () =>
        new Promise<
          | { ok: true; response: null }
          | { ok: false; failure: NonNullable<PluginCardProps["failure"]>; cancelled: true }
        >((resolve) => {
          rolledBack = () =>
            resolve({
              ok: false,
              cancelled: true,
              failure: {
                failure: { text: "cancelled", report: null },
                stage: null,
                progress: null,
              },
            });
        }),
    );
    const onCancelServer = vi.fn(async () => {
      rolledBack();
      return "cancelling" as const;
    });
    // The server's log: a line from before the cancel, and the one its rollback writes.
    const asked = "Asking the npm registry about the package.";
    const stopped = "Cancelled: stopped the install and every process it had started.";
    const serverLog = [
      { at: Date.now() - 60_000, text: asked },
      { at: Date.now() + 60_000, text: stopped },
    ];
    const p = props({
      onInstallServer,
      onCancelServer,
      serverLog,
    });
    const page = await show(p);
    await click(installControl(en.skills.install)!);
    await install();
    await page.rerender(
      h(
        LocaleProvider,
        null,
        h(PluginCard, {
          ...p,
          busy: true,
          serverRun: { cancellable: true },
          stage: { stage: "installing", source: "channel" },
          progress: { received: 20, total: null },
        }),
      ),
    );
    expect(runSteps()).toEqual(["fetch:current", "modules:pending", "agent:helper:pending"]);
    expect(cancelButton()!.querySelector("svg")).not.toBeNull();
    // Continuing in the background leaves the run active. Reopening the guide still offers Cancel.
    await click(buttonWithText(words.background, dialog()!)!);
    expect(dialog()).toBeNull();
    expect(onCancelServer).not.toHaveBeenCalled();
    const resume = installControl(en.plugins.downloading(null))!;
    expect(resume.disabled).toBe(false);
    await click(resume);
    expect(onInstallServer).toHaveBeenCalledOnce();
    expect(progressBar()!.getAttribute("aria-valuetext")).toBe(`${en.plugins.run.fetch} 20B`);
    await click(cancelButton()!);
    await page.rerender(h(LocaleProvider, null, h(PluginCard, p)));
    await vi.waitFor(() =>
      expect(dialog()!.textContent).toContain(words.cancelledTitle("computer-use")),
    );
    expect(onCancelServer).toHaveBeenCalledOnce();
    expect(runSteps()).toEqual(["fetch:stopped", "modules:pending", "agent:helper:pending"]);
    expect(progressBar()).toBeNull();
    expect(p.onToggleInstall).not.toHaveBeenCalled();
    const log = await logText();
    expect(log).toContain(en.plugins.run.log.serverRolledBack);
    expect(log.trim().endsWith(en.plugins.run.log.cancelled)).toBe(true);
    // The log reads in the order things happened: the cancel among the server's lines.
    const asking = log.indexOf(asked);
    const cancelAsked = log.indexOf(en.plugins.run.log.cancelRequested);
    expect(asking).toBeGreaterThanOrEqual(0);
    expect(cancelAsked).toBeGreaterThan(asking);
    expect(log.indexOf(stopped)).toBeGreaterThan(cancelAsked);
    expect(cancelButton()).toBeUndefined();

    // Back, and Install again: a fresh install runs to its end.
    await click(buttonWithText(guide.back, dialog()!)!);
    await page.rerender(
      h(LocaleProvider, null, h(PluginCard, { ...p, onInstallServer: server.fn, serverRun: null })),
    );
    await install();
    server.settle(true);
    await page.rerender(
      h(
        LocaleProvider,
        null,
        h(PluginCard, {
          ...p,
          onInstallServer: server.fn,
          serverRun: null,
          row: installedRow,
          status: "installed",
          usage: { usedBy: [], behind: [] },
        }),
      ),
    );
    await vi.waitFor(() => expect(trailDone()).toBe(true));
    expect(server.fn).toHaveBeenCalledOnce();
    expect(p.onToggleInstall).toHaveBeenCalledWith("helper", LIBRARY, true, quiet);
  });

  it("cancels during the app's build: the app in flight finishes, then the Agent and the library are undone", async () => {
    let releaseApp: () => void = () => undefined;
    let appAsked = false;
    stubFetch(async (request) => {
      if (!request.path.endsWith("/reload")) {
        appAsked = true;
        await new Promise<void>((resolve) => (releaseApp = resolve));
      }
      return json({ workbenches: [{ id: "flashcards", error: null }], enabled: true });
    });
    const server = deferredInstall();
    const onToggleInstall = vi.fn(
      async (_key: string, _plugin: PluginItem, on: boolean, report?: QuietWrite) => {
        if (!on) {
          report?.onRemoved?.({
            kind: "removed",
            failed: [],
            keptData: [{ workbench: "flashcards", path: "/data/helper/flashcards" }],
          });
        }
        return true;
      },
    );
    const onRemoveFromLibrary = vi.fn(async () => null);
    const p = props({
      row: flashRow,
      onInstallServer: server.fn,
      onToggleInstall,
      onRemoveFromLibrary,
      serverRun: { cancellable: true },
    });
    const page = await show(p);
    await click(installControl(en.skills.install)!);
    await install();
    server.settle(true);
    // The server's part is over: the page no longer has a run of it.
    const after = { ...p, row: flashInstalled, status: "installed" as const, serverRun: null };
    await page.rerender(h(LocaleProvider, null, h(PluginCard, after)));
    await vi.waitFor(() => expect(appAsked).toBe(true));
    expect(runSteps()).toEqual(["fetch:done", "agent:helper:done", "apps:current"]);
    expect(progressBar()!.getAttribute("aria-valuetext")).toBe(en.plugins.run.apps);
    expect(dialog()!.textContent).toContain(guide.stepOf(3, 3));
    expect(buttonWithText(words.background, dialog()!)).toBeDefined();

    await click(cancelButton()!);
    expect(dialog()!.textContent).toContain(words.cancelling);
    expect(buttonWithText(words.background, dialog()!)).toBeUndefined();
    expect(buttonWithText(en.common.close, dialog()!)).toBeDefined();
    expect(dialog()!.querySelector('h3[role="status"]')?.textContent).toBe(
      en.plugins.run.stepsLabel,
    );
    expect(cancelButton()).toBeUndefined();
    expect(progressBar()).toBeNull();
    // Nothing is undone while the app's load is in flight.
    expect(onToggleInstall).toHaveBeenCalledTimes(1);
    await act(async () => releaseApp());
    await vi.waitFor(() =>
      expect(dialog()!.textContent).toContain(words.cancelledTitle("computer-use")),
    );
    expect(runSteps()).toEqual(["fetch:pending", "agent:helper:pending", "apps:stopped"]);
    expect(onToggleInstall).toHaveBeenLastCalledWith(
      "helper",
      FLASH,
      false,
      expect.objectContaining({ quiet: true, deleteData: false }),
    );
    expect(onRemoveFromLibrary).toHaveBeenCalledOnce();
    const log = await logText();
    const said = [
      en.plugins.run.log.cancelRequested,
      en.plugins.run.log.agentUndone("helper"),
      en.plugins.run.log.dataKept("/data/helper/flashcards"),
      en.plugins.run.log.libraryUndone,
      en.plugins.run.log.cancelled,
    ].map((line) => log.indexOf(line));
    expect(said.every((at) => at >= 0)).toBe(true);
    expect([...said].sort((a, b) => a - b)).toEqual(said);
  });

  it("turns Cancel into Finishing… past the server's commit point, and the install ends well", async () => {
    const server = deferredInstall();
    const onCancelServer = vi.fn(async () => "cancelling" as const);
    const p = props({
      onInstallServer: server.fn,
      onCancelServer,
      serverRun: { cancellable: true },
    });
    const page = await show(p);
    await click(installControl(en.skills.install)!);
    await install();
    expect(cancelButton()).toBeDefined();
    // The server starts re-assembling for the plugin's module: it can no longer stop.
    await page.rerender(
      h(LocaleProvider, null, h(PluginCard, { ...p, serverRun: { cancellable: false } })),
    );
    expect(cancelButton()).toBeUndefined();
    expect(dialog()!.querySelector("[data-guide-cancel]")!.textContent).toBe(words.finishing);
    expect(buttonWithText(words.background, dialog()!)).toBeDefined();
    server.settle(true);
    // The page forgets the server's run once its part is over; the run still finishes.
    await page.rerender(
      h(
        LocaleProvider,
        null,
        h(PluginCard, {
          ...p,
          serverRun: null,
          row: installedRow,
          status: "installed",
          usage: { usedBy: [], behind: [] },
        }),
      ),
    );
    await vi.waitFor(() => expect(trailDone()).toBe(true));
    expect(onCancelServer).not.toHaveBeenCalled();
  });

  it("offers no Cancel while a server that never says it can cancel runs its part", async () => {
    const server = deferredInstall();
    await show(props({ onInstallServer: server.fn, serverRun: null }));
    await click(installControl(en.skills.install)!);
    await install();
    expect(runSteps()[0]).toBe("fetch:current");
    expect(cancelButton()).toBeUndefined();
    expect(buttonWithText(words.background, dialog()!)).toBeDefined();
  });
});

describe("progress on the market icon", () => {
  const facts = () => dialog()!.querySelector(".showcase-product-facts")!.textContent;

  it("removes Available and its separator from the detail until the download settles", async () => {
    const base = props({ detailOpen: true });
    const card = await show({ ...base, busy: true, progress: { received: 27, total: 100 } });
    expect(dialog()!.querySelector('[data-plugin-action="progress"]')?.textContent).toBe("27%");
    expect(facts()).toBe(`v${ENTRY.version}`);
    await card.rerender(h(LocaleProvider, null, h(PluginCard, base)));
    expect(facts()).toContain(en.plugins.status.available);
  });

  it.each(["row", "cover"] as const)(
    "keeps the %s and detail icons in sync and restores their artwork at the end",
    async (layout) => {
      const art = { coverShot: { url: "/slides.webp", thumbUrl: "/slides-small.webp" } };
      const base = props({
        layout,
        art,
        detailOpen: true,
        row: installedRow,
        status: "installed",
        usage: { usedBy: ["helper"], behind: [] },
        installed: new Map([
          [
            "helper",
            {
              skills: new Map([["computer-use", "2026.11.19.1"]]),
              hooks: new Map(),
              mcp: new Map(),
            },
          ],
        ]),
        onOpenChat: vi.fn(),
      });
      const card = await show({ ...base, busy: true, progress: { received: 2, total: 5 } });
      const indicator = (scope: ParentNode) => scope.querySelector("[data-icon-progress]");
      for (const surface of [card.container, dialog()!]) {
        const action = buttonNamed(`${en.plugins.downloading(40)} · computer-use`, surface);
        expect(action?.textContent).toBe("40%");
        expect(action?.disabled).toBe(false);
        expect(surface.querySelector('[data-plugin-action="open"]')).toBeNull();
        expect(surface.querySelector('[role="progressbar"]')).toBeNull();
        const progress = indicator(surface);
        expect(progress?.getAttribute("data-icon-progress")).toBe("0.4");
        expect(progress?.getAttribute("aria-hidden")).toBe("true");
        expect(progress?.querySelector("[data-app-art]")).not.toBeNull();
      }
      expect(card.container.querySelector('[data-part="shot"]')).toBeNull();
      expect(facts()).toBe(`v${LIBRARY.version}·${en.plugins.usedByAgents(1)}`);
      await card.rerender(h(LocaleProvider, null, h(PluginCard, base)));
      expect(facts()).toContain(en.plugins.status.installed);
      expect(
        buttonNamed(`${en.plugins.exportPlugin} ${LIBRARY.name}`, dialog()!)?.textContent,
      ).toBe(en.plugins.exportPlugin);
      expect(indicator(card.container)).toBeNull();
      expect(indicator(dialog()!)).toBeNull();
      expect(dialog()!.querySelector('[data-plugin-action="open"]')).not.toBeNull();
      if (layout === "cover") {
        expect(card.container.querySelector('[data-part="shot"]')?.getAttribute("src")).toBe(
          art.coverShot.thumbUrl,
        );
      }
    },
  );
});

describe("a plugin on the server", () => {
  const threeAgents = (over: Partial<PluginCardProps> = {}) =>
    props({
      row: installedRow,
      status: "installed",
      usage: { usedBy: [], behind: [] },
      targets: [
        { key: "helper", agent: agent("helper"), machine: null },
        { key: "default_agent", agent: agent("default_agent"), machine: null },
        { key: "writer", agent: agent("writer"), machine: null },
      ],
      currentAgentId: "helper",
      ...over,
    });

  it("starts on the General Agent alone, whichever Agent is current", async () => {
    const p = threeAgents();
    await show(p);
    await click(installControl(en.skills.install)!);
    expect(dialog()!.textContent).toContain(guide.skills(1));
    expect(dialog()!.querySelector("[data-guide-location]")!.textContent).toContain(
      "default_agent",
    );
    await install();
    await vi.waitFor(() => expect(trailDone()).toBe(true));
    expect(p.onToggleInstall).toHaveBeenCalledOnce();
    expect(p.onToggleInstall).toHaveBeenCalledWith("default_agent", LIBRARY, true, quiet);
  });

  it("starts on the current Agent once the General Agent has it, and adds only the one chosen", async () => {
    const p = threeAgents({
      usage: { usedBy: ["default_agent"], behind: [] },
      onOpenChat: vi.fn(),
    });
    await show(p);
    await click(document.querySelector<HTMLElement>(".showcase-card-open")!);
    await click(buttonNamed(`${en.skills.install} computer-use`, dialog()!)!);
    await change();
    expect(dialog()!.querySelector('[role="progressbar"]')).toBeNull();
    // One choice at a time, the current Agent's to start with.
    expect(dialog()!.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
    expect(choice("helper")!.checked).toBe(true);
    await click(choice("writer")!);
    expect(choice("writer")!.checked).toBe(true);
    expect(choice("helper")!.checked).toBe(false);
    expect(p.onToggleInstall).not.toHaveBeenCalled();
    await install();
    await vi.waitFor(() => expect(trailDone()).toBe(true));
    expect(p.onToggleInstall).toHaveBeenCalledOnce();
    expect(p.onToggleInstall).toHaveBeenCalledWith("writer", LIBRARY, true, quiet);
  });

  it("reopens a background Agent step without starting a second install", async () => {
    let finish!: (ok: boolean) => void;
    const onToggleInstall = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    const { container } = await show(threeAgents({ onToggleInstall }));
    await click(installControl(en.skills.install)!);
    await install();
    expect(runSteps()).toEqual(["agent:default_agent:current"]);
    await click(buttonWithText(words.background, dialog()!)!);
    expect(container.querySelector('[data-icon-progress="indeterminate"]')).not.toBeNull();
    await click(container.querySelector<HTMLElement>('[data-market-action="busy"]')!);
    expect(runSteps()).toEqual(["agent:default_agent:current"]);
    finish(true);
    await waitFor(trailDone);
    expect(onToggleInstall).toHaveBeenCalledOnce();
    expect(container.querySelector("[data-icon-progress]")).toBeNull();
  });

  it("creates a blank Agent as a step of the run when that, the last choice, is chosen", async () => {
    const fetch = stubFetch(() =>
      json({ agent: { agentId: "computer_use", name: "computer-use" } }),
    );
    const onCreated = vi.fn(async () => undefined);
    const p = threeAgents({ blankAgent: { library: null, onCreated } });
    await show(p);
    await click(installControl(en.skills.install)!);
    await change();
    const choices = [...dialog()!.querySelectorAll('input[type="radio"]')].map((box) =>
      box.getAttribute("aria-label"),
    );
    expect(choices.at(-1)).toBe(en.plugins.blankAgent);
    expect(choice(en.plugins.blankAgent)!.disabled).toBe(false);
    await click(choice(en.plugins.blankAgent)!);
    await install();
    await vi.waitFor(() => expect(trailDone()).toBe(true));
    expect(runSteps()).toEqual(["newAgent:done"]);
    // One request creates the Agent with the plugin; nothing is added on the side.
    expect(fetch.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      "POST /api/projects/A/agents",
    ]);
    expect(fetch.requests[0]!.body).toEqual({
      agentId: "computer_use",
      name: "computer-use",
      author: "user",
      plugins: ["computer-use"],
      defaultPlugins: true,
    });
    expect(onCreated).toHaveBeenCalledOnce();
    expect(p.onToggleInstall).not.toHaveBeenCalled();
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
    await click(buttonNamed(`${en.skills.install} computer-use`, dialog()!)!);
    await change();
    const helper = choice("helper")!;
    expect(helper.disabled).toBe(true);
    expect(helper.checked).toBe(false);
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
    await change();
    const names = [...dialog()!.querySelectorAll('input[type="radio"]')].map((box) =>
      box.getAttribute("aria-label"),
    );
    // The same Agent on another machine is no namesake: its machine tells it apart.
    expect(names).toEqual([
      "On-call (ID: alpha)",
      "On-call (ID: beta)",
      "writer",
      `writer ${en.chat.machineTag("gpu")}`,
    ]);
    expect(dialog()!.textContent).toContain("alpha");
  });
});

describe("the detail of a plugin an admin put on the server", () => {
  it("labels updates on the affected Agents in the heading and on each row", async () => {
    await show(
      props({
        row: installedRow,
        status: "update",
        usage: { usedBy: ["helper"], behind: ["helper"] },
      }),
    );
    await click(document.querySelector<HTMLElement>(".showcase-card-open")!);
    const update = en.plugins.updateOnAgents(1);
    const heading = buttonNamed(`${update} computer-use`, dialog()!)!;
    const row = buttonNamed(`${en.skills.updateAction} helper`, dialog()!)!;
    expect(heading.textContent).toBe(update);
    expect(row.textContent).toBe(en.skills.updateAction);
    for (const button of [heading, row]) {
      expect(button.querySelector(`svg path[d="${ICONS.rotateCw}"]`)).not.toBeNull();
    }
  });

  it("keeps namesakes distinct when cancelling removal and confirming an update", async () => {
    const p = props({
      row: installedRow,
      status: "update",
      detailOpen: true,
      targets: ["am", "pm", "relief_am"].map((key) => ({
        key,
        agent: { ...agent(key), name: key === "relief_am" ? "Relief am" : "Relief" },
        machine: null,
      })),
      usage: { usedBy: ["am", "pm", "relief_am"], behind: ["pm"] },
    });
    await show(p);
    const rows = dialog()!.querySelector("[data-installed-on]")!;
    expect(buttonNamed(`${removal.fromAgent} · Relief am`, rows)).toBeDefined();
    expect(rows.textContent).toContain("Relief (ID: am)");
    await click(buttonNamed(`${removal.fromAgent} · Relief (ID: am)`, rows)!);
    expect(dialog()!.textContent).toContain("Relief (ID: am)");
    await click(buttonWithText(en.common.cancel, dialog()!)!);
    expect(p.onToggleInstall).not.toHaveBeenCalled();

    await click(buttonNamed(`${en.skills.updateAction} Relief (ID: pm)`, rows)!);
    expect(dialog()!.textContent).toContain("Relief (ID: pm)");
    await click(buttonWithText(en.skills.updateAction, dialog()!)!);
    expect(p.onUpdateOutdated).toHaveBeenCalledExactlyOnceWith("computer-use", ["pm"]);
  });

  it("offers an admin its removal from the server, which the page confirms", async () => {
    const p = props({ row: installedRow, status: "installed", onServerUninstall: vi.fn() });
    await show(p);
    await click(document.querySelector<HTMLElement>(".showcase-card-open")!);
    const uninstall = buttonNamed(`${removal.fromServer} · computer-use`, dialog()!)!;
    expect(uninstall.textContent?.trim()).toBe(removal.fromServer);
    expect(uninstall.querySelector(`svg path[d="${ICONS.trash}"]`)).not.toBeNull();
    await click(uninstall);
    expect(p.onServerUninstall).toHaveBeenCalledOnce();
    expect(p.onModuleApply).not.toHaveBeenCalled();
    expect(p.onToggleInstall).not.toHaveBeenCalled();
  });

  it("keeps its uninstall dialog on top to the end, the lists read again only once it closes", async () => {
    const reload = vi.fn();
    const removed = vi.fn();
    const p = props({
      row: installedRow,
      status: "installed",
      usage: { usedBy: ["helper"], behind: [] },
      onOpenChat: vi.fn(),
      libraryRemoval: {
        holders: async () => ({
          package: ENTRY.name,
          plugin: "computer-use",
          onServer: true,
          shipped: false,
          shared: [],
          agents: [{ projectId: "A", projectName: "A", agentId: "helper", agentName: "helper" }],
        }),
        // The library removal's re-read is what would move the card under the dialog.
        steps: (_deleteData, reloadLater) => [
          {
            key: "library",
            name: en.plugins.uninstallRun.library,
            run: async () => {
              removed();
              reloadLater(reload);
              return null;
            },
          },
        ],
      },
    });
    await show(p);
    await click(document.querySelector<HTMLElement>(".showcase-card-open")!);
    await click(buttonNamed(`${removal.fromAgent} · helper`)!);
    const also = await vi.waitFor(() => {
      const box = [...dialog()!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find(
        (input) =>
          input.closest("label")?.textContent?.includes(en.plugins.uninstallRun.alsoLibrary),
      );
      expect(box).toBeDefined();
      return box!;
    });
    expect(also.checked).toBe(false);
    expect(buttonWithText(removal.fromAgent, dialog()!)).toBeDefined();
    expect(buttonWithText(removal.fromServer, dialog()!)).toBeUndefined();
    await click(also);
    expect(buttonWithText(removal.fromAgent, dialog()!)).toBeUndefined();
    await click(buttonWithText(removal.fromServer, dialog()!)!);
    await vi.waitFor(() => expect(trailDone()).toBe(true));
    expect(removed).toHaveBeenCalledOnce();
    expect(dialog()!.querySelector("h2")?.textContent).toBe(
      removal.doneTitle("computer-use", "server"),
    );
    // Done, and still the dialog on top: nothing has been read again under it.
    expect(dialog()!.getAttribute("aria-label")).toBe(removal.flowTitle("computer-use", "server"));
    expect(reload).not.toHaveBeenCalled();
    await click(buttonWithText(words.finish, dialog()!)!);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("offers a member no removal from the server", async () => {
    await show(
      props({ row: installedRow, status: "installed", isAdmin: false, onServerUninstall: vi.fn() }),
    );
    await click(document.querySelector<HTMLElement>(".showcase-card-open")!);
    expect(buttonNamed(`${removal.fromServer} · computer-use`, dialog()!)).toBeUndefined();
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
    expect(dialog()!.textContent).toContain(words.enableBody("computer-use"));
    expect(apply).not.toHaveBeenCalled();
    await install();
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
    await click(buttonNamed(`${en.skills.install} computer-use`, dialog()!)!);
    await install();
    expect(apply).toHaveBeenCalledOnce();
  });
  it("keeps the member's Agent install and shows that the Project module is off", async () => {
    const p = props({ row: row("none"), isAdmin: false, onInstallServer: vi.fn() });
    await show(p);
    await click(installControl(en.skills.install)!);
    expect(dialog()!.textContent).toContain(words.projectServiceOff);
    expect(dialog()!.textContent).not.toContain(words.enableBody("computer-use"));
    expect(dialog()!.querySelector("[data-guide-location]")).not.toBeNull();
    expect(dialog()!.querySelector<HTMLButtonElement>("[data-guide-install]")!.disabled).toBe(
      false,
    );
    await install();
    await waitFor(trailDone);
    expect(p.onToggleInstall).toHaveBeenCalledExactlyOnceWith("helper", p.row.library, true, quiet);
    expect(p.onInstallServer).not.toHaveBeenCalled();
    expect(p.onModuleApply).not.toHaveBeenCalled();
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

describe("a bundled server module", () => {
  it("opens the guide from Install and explains the Project change before enabling it", async () => {
    const row: PluginRow = {
      ...marketRow,
      module: { ...marketRow.module!, shipped: true, entry: undefined },
    };
    const p = props({ row, onInstallServer: vi.fn() });
    await show(p);
    await click(document.querySelector<HTMLElement>(".showcase-card-open")!);
    const detailInstall = buttonNamed(`${en.skills.install} computer-use`, dialog()!)!;
    expect(detailInstall.textContent).toBe(en.skills.install);
    await click(detailInstall);
    expect(dialog()!.querySelector("[data-guide-location]")).toBeNull();
    expect(dialog()!.textContent).toContain(words.enableBody("computer-use"));
    expect(p.onInstallServer).not.toHaveBeenCalled();
    const confirm = buttonNamed(en.skills.install, dialog()!)!;
    expect(confirm.textContent).toBe("");
    expect(confirm.getAttribute("data-tooltip")).toContain(en.plugins.applyConfirmWarning(true));
    await click(confirm);
    expect(p.onInstallServer).toHaveBeenCalledOnce();
    expect(p.onToggleInstall).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "holds project removal with the shared tag and its hint (market: %s)",
    async (marketCard) => {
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
      await show(props({ row: shared, status: "installed", layout: "row", marketCard }));
      await click(document.querySelector<HTMLElement>("[data-plugin] button")!);
      const uninstall = buttonNamed(`${removal.fromProject} · sandbox-bwrap`, dialog()!)!;
      expect(uninstall.disabled).toBe(true);
      const ids = uninstall.getAttribute("aria-describedby")!.split(" ");
      expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual([
        en.plugins.sharedTag,
        en.plugins.sharedHint,
      ]);
    },
  );
});
