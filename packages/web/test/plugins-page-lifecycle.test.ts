// @vitest-environment jsdom
/** The real page's reads, confirmation and writes across Project visits; only external
 * contexts, API calls and presentation shells are replaced. No pure identity helper is
 * substituted for the page's request lifecycle.
 *
 * A local install finishing during another install's library read supersedes that read.
 * If the new read fails, the guide's next poll asks again and joins any pending poll.
 *
 * A server module installed for the machine in view:
 * - Given the machine has not answered since the install, the row keeps the state it had; once
 *   it answers, the row shows what the machine reports — installed when it runs it, "not on
 *   that machine" only from an answer that lacks it.
 *
 * The registry's sources:
 * - Given the server answers while still reading a source, the page says so and lists what has
 *   answered; it reads the registry again after a pause, not before, and once the source has
 *   answered its plugins list, the note goes and the reads stop.
 * - Given a re-read fails, the rows already listed stay, the note goes and the reads stop. */
import { act, createElement as h } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AgentSummary,
  InstalledPluginsResponse,
  PluginIndexResponse,
  PluginLibraryResponse,
} from "@prismshadow/penguin-server/api";
import {
  INDEX_RECHECK_MS,
  PluginsPage,
} from "@prismshadow/penguin-library-plugin/web/plugins-page";
import { AuthContext, type AuthContextValue } from "../src/state/auth";
import { LocaleContext, type LocaleContextValue } from "../src/state/locale";
import { ProjectContext, type ProjectContextValue } from "../src/state/project";
import { SessionsContext, type SessionsContextValue } from "../src/state/sessions";
import { button, click, mount, run, settle, unmountAll, waitFor, watchText } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";
import { en } from "../src/lib/strings-en";
import { setActiveStrings } from "../src/lib/strings";

const HELPER = {
  agentId: "helper",
  name: "Helper",
  createdAt: "2026-10-01T00:00:00Z",
  activeSessionCount: 0,
  sessionCount: 0,
  sessionActivity: [],
  toolCount: 0,
  version: 1,
  kernelOutdated: false,
  vaultKeyCount: 0,
  scheduleCount: 0,
  skillCount: 0,
  hookCount: 0,
  workbenchCount: 0,
  memoryCount: 0,
  apiEnabled: false,
  pluginUpdates: [],
} as AgentSummary;

const context = {
  projectId: "A",
  machines: [] as string[],
  agents: [] as AgentSummary[],
};

const api = {
  getInstalledPlugins:
    vi.fn<(projectId: string, server: string | null) => Promise<InstalledPluginsResponse>>(),
  installPluginStream:
    vi.fn<
      (
        projectId: string,
        specifier: string,
        machineId: string | null,
        runId: string,
      ) => Promise<InstalledPluginsResponse>
    >(),
  uninstallPlugin:
    vi.fn<
      (
        projectId: string,
        specifier: string,
        machineId: string | null,
      ) => Promise<InstalledPluginsResponse>
    >(),
  getPluginLibrary: vi.fn<(machineId: string | null) => Promise<PluginLibraryResponse>>(),
  getPluginIndex: vi.fn<(machineId: string | null) => Promise<PluginIndexResponse>>(),
};

function sseResult(payload: InstalledPluginsResponse): Response {
  return new Response(`event: result\ndata: ${JSON.stringify(payload)}\n\n`, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

function installFetch() {
  return stubFetch(async (req) => {
    const installedMatch = /^\/api\/projects\/([^/]+)\/plugins\/installed$/.exec(req.path);
    if (installedMatch) {
      const projectId = decodeURIComponent(installedMatch[1]!);
      if (req.method === "GET") {
        return json(await api.getInstalledPlugins(projectId, req.machine));
      }
      if (req.method === "POST") {
        const body = req.body as { specifier: string; machineId?: string; run?: string };
        return sseResult(
          await api.installPluginStream(
            projectId,
            body.specifier,
            body.machineId ?? null,
            body.run ?? "",
          ),
        );
      }
      if (req.method === "DELETE") {
        return json(
          await api.uninstallPlugin(
            projectId,
            req.query.get("specifier") ?? "",
            req.query.get("machineId"),
          ),
        );
      }
    }
    if (req.method === "GET" && req.path === "/api/plugins") {
      return json(await api.getPluginLibrary(req.machine));
    }
    if (req.method === "GET" && req.path === "/api/plugins/registry") {
      return json(await api.getPluginIndex(req.machine));
    }
    if (req.method === "GET" && req.path === "/api/plugins/market") {
      return apiError(404, "not_found");
    }
    if (req.method === "GET" && /\/agents\/[^/]+\/skills$/.test(req.path)) {
      return json({ skills: [] });
    }
    if (req.method === "GET" && /\/agents\/[^/]+\/hooks$/.test(req.path)) {
      return json({ hooks: [] });
    }
    if (req.method === "GET" && /\/agents\/[^/]+\/mcp-servers$/.test(req.path)) {
      return json({ servers: [] });
    }
    if (req.method === "GET" && /\/agents\/[^/]+\/plugins$/.test(req.path)) {
      return json({ skills: [], hooks: [], mcpServers: [], workbenches: [] });
    }
    return apiError(404, "not_found");
  });
}

function pageView() {
  const authValue = {
    user: { userId: "admin", isAdmin: true },
    uploadLimits: {
      attachmentMaxMb: 100,
      attachmentTotalMb: 120,
      attachmentMaxCount: 20,
      imageMaxMb: 20,
      imageMaxCount: 20,
      attachmentLimitMinMb: 1,
      attachmentLimitMaxMb: 200,
    },
  } as unknown as AuthContextValue;
  const localeValue = { locale: "en", lang: "en", setLang: vi.fn() } as LocaleContextValue;
  const projectValue = {
    currentProject: { projectId: context.projectId, role: "owner" },
    agents: context.agents,
    currentAgent: context.agents[0] ?? null,
    setCurrentAgentId: vi.fn(),
    reloadAgents: vi.fn(async () => undefined),
  } as unknown as ProjectContextValue;
  const sessionsValue = {
    machineIds: context.machines,
    machineLabels: new Map(),
  } as unknown as SessionsContextValue;

  return h(
    AuthContext.Provider,
    { value: authValue },
    h(
      LocaleContext.Provider,
      { value: localeValue },
      h(
        ProjectContext.Provider,
        { value: projectValue },
        h(
          SessionsContext.Provider,
          { value: sessionsValue },
          h(MemoryRouter, null, h(PluginsPage)),
        ),
      ),
    ),
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function snapshot(name: string): InstalledPluginsResponse {
  return {
    machineId: "self",
    file: "project.toml",
    restartPending: false,
    shipped: [],
    plugins: [
      {
        specifier: name,
        active: true,
        builtin: true,
        modules: [],
        replaces: [],
        everywhere: false,
        machines: ["self"],
        here: true,
      },
    ],
  };
}

const row = (name: string) => document.querySelector(`[data-plugin="${name}"]`);
const topDialog = () => {
  const all = document.querySelectorAll<HTMLElement>('[role="dialog"]');
  const top = all[all.length - 1];
  if (!top) throw new Error("no dialog on screen");
  return top;
};
const dialogButton = (label: string) => {
  const found = [...topDialog().querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label,
  );
  if (!found) throw new Error(`no button named ${JSON.stringify(label)} in dialog`);
  return found;
};
const pickMachine = async (machineId: string) => {
  await click(button(en.plugins.market.more));
  const choice = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((el) =>
    el.textContent?.includes(machineId),
  );
  if (!choice) throw new Error(`no machine choice ${machineId}`);
  await click(choice);
};
const moduleRowAction = (name: string) =>
  row(name)?.querySelector<HTMLButtonElement>("[data-market-action]") ?? null;
const moduleStateText = (node: Element) => {
  const action = node.querySelector("[data-market-action]");
  if (action) return action.getAttribute("data-market-action") ?? "";
  const check = node.querySelector("[data-tooltip]");
  if (check) return check.getAttribute("data-tooltip") ?? "";
  return node.textContent?.trim() ?? "";
};

beforeEach(() => {
  vi.resetAllMocks();
  context.projectId = "A";
  context.machines = [];
  context.agents = [];
  localStorage.clear();
  setActiveStrings(en);
  api.getPluginLibrary.mockResolvedValue({ groups: [] });
  api.getPluginIndex.mockResolvedValue({ plugins: [], failures: [], pending: [] });
  installFetch();
});
afterEach(unmountAll);

const flush = async (rounds = 8) => {
  await act(async () => {
    for (let i = 0; i < rounds; i++) await Promise.resolve();
  });
};

describe("the Plugins page's response lifecycle", () => {
  it("reads past an earlier install's pending library request and recovers from a failed read", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    try {
      context.agents = [HELPER];
      const first = deferred<PluginLibraryResponse>();
      const recovered = deferred<PluginLibraryResponse>();
      const names = ["first", "openskill-rsi-toolkit"];
      const packages = names.map((name) => `@penguinharness/${name}`);
      const tables = { ...snapshot("unused"), plugins: [] };
      api.getInstalledPlugins.mockResolvedValue(tables);
      api.getPluginIndex.mockResolvedValue({
        plugins: packages.map((name) => ({
          name,
          version: "1.0.0",
          description: name,
          authors: [],
          license: "MIT",
        })),
        failures: [],
        pending: [],
      });
      api.installPluginStream.mockResolvedValue(tables);
      api.getPluginLibrary
        .mockResolvedValueOnce({ groups: [] })
        .mockReturnValueOnce(first.promise)
        .mockRejectedValueOnce(new Error("unavailable"))
        .mockReturnValueOnce(recovered.promise);
      await mount(pageView());
      await flush();
      expect(row(names[0]!)).not.toBeNull();
      expect(row(names[1]!)).not.toBeNull();

      // Install the first plugin; its library read stays pending.
      await act(async () => {
        moduleRowAction(names[0]!)!.click();
      });
      await flush();
      await act(async () => {
        dialogButton(en.plugins.install).click();
      });
      await flush();
      expect(api.installPluginStream).toHaveBeenCalledTimes(1);
      await act(async () => {
        const close = topDialog().querySelector<HTMLButtonElement>(
          `button[aria-label="${en.common.close}"]`,
        );
        close?.click();
      });
      await flush();

      // Install the second plugin; its library read fails ("unavailable"), superseding the first.
      await act(async () => {
        moduleRowAction(names[1]!)!.click();
      });
      await flush();
      await act(async () => {
        dialogButton(en.plugins.install).click();
      });
      await flush();
      expect(api.installPluginStream).toHaveBeenCalledTimes(2);
      expect(api.getPluginLibrary).toHaveBeenCalledTimes(3);

      // Guide polls trigger a recovery read and join it while pending.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4_000);
      });
      await flush();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4_000);
      });
      await flush();
      expect(api.getPluginLibrary).toHaveBeenCalledTimes(4);
      expect(api.getPluginLibrary).toHaveBeenLastCalledWith(null);

      await act(async () => {
        recovered.resolve({
          groups: [
            {
              id: "other",
              title: "Other",
              plugins: names.map((name, i) => ({
                name,
                package: packages[i]!,
                source: "installed" as const,
                version: "1.0.0",
                description: name,
                skills: [],
                hooks: [],
                mcpServers: [],
              })),
            },
          ],
        });
      });
      await flush();
      await act(async () => {
        const close = topDialog().querySelector<HTMLButtonElement>(
          `button[aria-label="${en.common.close}"]`,
        );
        close?.click();
      });
      await flush();
      await act(async () => {
        row("openskill-rsi-toolkit")!.querySelector<HTMLElement>("[data-store-open]")!.click();
      });
      await flush();
      expect(topDialog().textContent).toContain(packages[1]);

      await act(async () => {
        first.resolve({ groups: [] });
      });
      await flush();
      expect(topDialog().textContent).toContain(packages[1]);
    } finally {
      vi.useRealTimers();
    }
  });

  for (const readFirst of [true, false]) {
    it(`rejects an old A write after A → B → A, with the new A read ${readFirst ? "already complete" : "still pending"}`, async () => {
      const write = deferred<InstalledPluginsResponse>();
      const read = deferred<InstalledPluginsResponse>();
      api.getInstalledPlugins
        .mockResolvedValueOnce({ ...snapshot("initial"), plugins: [], shipped: ["initial"] })
        .mockResolvedValueOnce(snapshot("B"))
        .mockReturnValueOnce(read.promise);
      api.installPluginStream.mockReturnValueOnce(write.promise);
      const page = await mount(pageView());
      await waitFor(() => row("initial") !== null);
      await click(moduleRowAction("initial")!);
      await click(dialogButton(en.plugins.install));
      expect(api.installPluginStream).toHaveBeenCalledWith(
        "A",
        "initial",
        "self",
        expect.stringMatching(/^[0-9a-f]{32}$/),
      );
      context.projectId = "B";
      await page.rerender(pageView());
      context.projectId = "A";
      await page.rerender(pageView());
      if (readFirst) await run(() => read.resolve(snapshot("fresh")));
      await run(() => write.resolve(snapshot("stale")));
      expect(row("stale")).toBeNull();
      if (!readFirst) await run(() => read.resolve(snapshot("fresh")));
      await waitFor(() => row("fresh") !== null);
      expect(row("fresh")).not.toBeNull();
      await click(row("fresh")!.querySelector("[data-store-open]")!);
      expect(dialogButton(en.plugins.uninstallRun.fromProject).disabled).toBe(false);
      expect(api.getInstalledPlugins).toHaveBeenCalledTimes(3);
      expect(api.uninstallPlugin).not.toHaveBeenCalled();
    });
  }

  it("specific machine Install and Remove both carry the selected own-table target", async () => {
    context.machines = ["Other00000000000"];
    const empty = { ...snapshot("unused"), plugins: [], shipped: ["@acme/plugin"] };
    api.getInstalledPlugins.mockResolvedValue(empty);
    const installed = {
      ...snapshot("@acme/plugin"),
      plugins: snapshot("@acme/plugin").plugins.map((p) => ({
        ...p,
        machines: ["Other00000000000"],
        here: false,
      })),
    };
    api.installPluginStream.mockResolvedValue(installed);
    api.uninstallPlugin.mockResolvedValue(empty);
    await mount(pageView());
    await waitFor(() => row("plugin") !== null);
    await pickMachine("Other00000000000");
    await click(moduleRowAction("plugin")!);
    await click(dialogButton(en.plugins.install));
    expect(api.installPluginStream).toHaveBeenCalledWith(
      "A",
      "@acme/plugin",
      "Other00000000000",
      expect.stringMatching(/^[0-9a-f]{32}$/),
    );
    await click(row("plugin")!.querySelector("[data-store-open]")!);
    await click(dialogButton(en.plugins.uninstallRun.fromProject));
    await click(dialogButton(en.plugins.uninstallRun.fromProject));
    expect(api.uninstallPlugin).toHaveBeenCalledWith("A", "@acme/plugin", "Other00000000000");
  });

  it("offers an admin the server uninstall of an installed package, and runs nothing before it is asked", async () => {
    const installed = snapshot("@penguinharness/mixed");
    api.getInstalledPlugins.mockResolvedValue({
      ...installed,
      plugins: installed.plugins.map((p) => ({ ...p, builtin: false })),
    });
    api.getPluginLibrary.mockResolvedValue({
      groups: [
        {
          id: "other",
          title: "Other",
          plugins: [
            {
              name: "mixed",
              package: "@penguinharness/mixed",
              source: "installed",
              version: "1",
              description: "Mixed",
              skills: [],
              hooks: [],
              mcpServers: [],
            },
          ],
        },
      ],
    });
    await mount(pageView());
    await waitFor(() => row("mixed") !== null);
    await click(row("mixed")!.querySelector("[data-store-open]")!);
    expect(dialogButton(`${en.plugins.uninstallRun.fromServer} · mixed`)).not.toBeNull();
    expect(api.uninstallPlugin).not.toHaveBeenCalled();
  });
});

describe("a server module installed for the machine in view", () => {
  const OTHER = "Other00000000000";
  /** One row of the Project's tables (or the machine's own list): `@acme/plugin`, on OTHER. */
  const listed = (active: boolean): InstalledPluginsResponse["plugins"][number] => ({
    specifier: "@acme/plugin",
    active,
    builtin: false,
    modules: [],
    replaces: [],
    everywhere: false,
    machines: [OTHER],
    here: active,
  });
  const tables = (lists: boolean): InstalledPluginsResponse => ({
    machineId: "self",
    file: "project.toml",
    restartPending: false,
    shipped: ["@acme/plugin"],
    plugins: lists ? [listed(false)] : [],
  });
  const machineAnswer = (runs: boolean): InstalledPluginsResponse => ({
    ...tables(false),
    machineId: OTHER,
    plugins: runs ? [listed(true)] : [],
  });

  it.each([
    [true, en.plugins.marketServerInstalled],
    [false, en.plugins.status["not-here"]],
  ] as const)(
    "keeps the row's state until the machine answers (runs it: %s), then shows %s",
    async (runs, after) => {
      context.machines = [OTHER];
      const afterInstall = deferred<InstalledPluginsResponse>();
      let machineReads = 0;
      api.getInstalledPlugins.mockImplementation((_project, server) => {
        if (server === null) return Promise.resolve(tables(false));
        machineReads += 1;
        return machineReads === 1 ? Promise.resolve(machineAnswer(false)) : afterInstall.promise;
      });
      api.installPluginStream.mockResolvedValue(tables(true));
      await mount(pageView());
      await waitFor(() => row("plugin") !== null);
      await pickMachine(OTHER);
      const state = watchText('[data-plugin="plugin"]', moduleStateText);
      expect(state.texts()).toEqual(["install"]);

      await click(moduleRowAction("plugin")!);
      await click(dialogButton(en.plugins.install));
      expect(api.installPluginStream).toHaveBeenCalledWith(
        "A",
        "@acme/plugin",
        OTHER,
        expect.stringMatching(/^[0-9a-f]{32}$/),
      );
      expect(machineReads).toBe(2);
      expect(state.texts()).toEqual(["install", "busy"]);

      await run(() => afterInstall.resolve(machineAnswer(runs)));
      if (runs) {
        expect(state.texts()).toEqual(["install", "busy", after]);
      } else {
        await click(row("plugin")!.querySelector("[data-store-open]")!);
        expect(topDialog().textContent).toContain(after);
      }
    },
  );
});

describe("the registry's sources", () => {
  const shipped = {
    name: "@penguinharness/sandbox-bwrap",
    version: "1.0.0",
    description: "Shipped",
    authors: [],
    license: "MIT",
  };
  const published = { ...shipped, name: "@example/published", description: "Published" };
  const source = "https://index.example/index.json";
  const pendingNote = () => document.body.textContent?.includes(en.pluginRegistry.sourcePending(1));
  const advance = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  beforeEach(() => {
    vi.useFakeTimers();
    api.getInstalledPlugins.mockResolvedValue({ ...snapshot("unused"), plugins: [] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a source still loading is said, read again after a pause, and its plugins list once it answers", async () => {
    api.getPluginIndex
      .mockResolvedValueOnce({ plugins: [shipped], failures: [], pending: [source] })
      .mockResolvedValueOnce({ plugins: [shipped, published], failures: [], pending: [] });
    await mount(pageView());
    expect(row("sandbox-bwrap")).not.toBeNull();
    expect(row("published")).toBeNull();
    expect(pendingNote()).toBe(true);

    await advance(INDEX_RECHECK_MS - 1);
    expect(api.getPluginIndex).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(row("published")).not.toBeNull();
    expect(pendingNote()).toBe(false);

    await advance(INDEX_RECHECK_MS * 3);
    expect(api.getPluginIndex).toHaveBeenCalledTimes(2);
  });

  it("a re-read that fails keeps the rows already listed, and stops reading", async () => {
    api.getPluginIndex
      .mockResolvedValueOnce({ plugins: [shipped], failures: [], pending: [source] })
      .mockRejectedValueOnce(new Error("offline"));
    await mount(pageView());
    await advance(INDEX_RECHECK_MS);
    expect(api.getPluginIndex).toHaveBeenCalledTimes(2);
    expect(row("sandbox-bwrap")).not.toBeNull();
    expect(pendingNote()).toBe(false);

    await advance(INDEX_RECHECK_MS * 3);
    expect(api.getPluginIndex).toHaveBeenCalledTimes(2);
  });
});
