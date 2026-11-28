// @vitest-environment jsdom
/**
 * An install runs on across the market's pages (features/plugins/server-installs.ts): it is kept
 * by the page load, not by the page that started it, and runs from the one confirmation to the end.
 *
 * - Given an install started from one page, when that page goes away (the person opens the
 *   plugin's page, or leaves the market), the install keeps running, and a page mounted later
 *   shows the step it is at; once the server answers, the install leaves and its answer is the
 *   list this server holds for the Project.
 * - Given an install running in a Project, a second change there starts nothing.
 * - Given an install that fails, it stays, with why and the step it stopped at, until dismissed.
 * - Given the agents chosen before it started, the install adds the plugin to them as soon as the
 *   server has it, with nothing asked between; a download that stopped keeps that choice, and
 *   Retry runs the whole install again with it; an agent that did not take the plugin stops the
 *   last stage alone, and Retry adds it there without touching the server again.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InstalledPluginsResponse } from "@prismshadow/penguin-server/api";
import { mount, run, unmountAll } from "./helpers/dom";
import { setActiveStrings } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";

vi.mock("../src/api/endpoints", () => ({
  installPluginStream: vi.fn(),
  uninstallPlugin: vi.fn(),
}));
vi.mock("../src/features/plugins/agent-plugin-writes", () => ({
  installOnAgent: vi.fn(),
  isOutdatedMachine: () => false,
}));
import type { PluginItem } from "@prismshadow/penguin-server/api";
import * as api from "../src/api/endpoints";
import { ApiError } from "../src/api/client";
import { installOnAgent } from "../src/features/plugins/agent-plugin-writes";
import {
  dismissServerFailure,
  retryServerRun,
  runInstall,
  runServerChange,
  serverRun,
  useServerRun,
  type InstallRequest,
} from "../src/features/plugins/server-installs";
import { installedPlugins, installedPluginsKey } from "../src/features/plugins/plugin-reads";

const CHANGE = {
  projectId: "A",
  machineId: "self",
  specifier: "@acme/notes",
  install: true,
  title: "Notes",
};
const LIST: InstalledPluginsResponse = {
  machineId: "self",
  file: "project.toml",
  restartPending: false,
  shipped: [],
  plugins: [
    {
      specifier: "@acme/notes",
      active: true,
      builtin: false,
      modules: [],
      replaces: [],
      everywhere: true,
      machines: [],
      here: true,
    },
  ],
};

/** A page that shows where the install of `@acme/notes` stands. */
function Watcher() {
  const run = useServerRun("A", "self", "@acme/notes");
  return h("p", { "data-run": run?.phase ?? "none" }, run?.stage?.stage ?? "");
}
const shown = () => document.querySelector("[data-run]");

beforeEach(() => setActiveStrings(en));
afterEach(async () => {
  await unmountAll();
  vi.resetAllMocks();
});

describe("a server install across the market's pages", () => {
  it("runs on after the page that started it goes, and a page mounted later shows its step", async () => {
    let report: (stage: api.InstallStage) => void = () => undefined;
    let finish: (list: InstalledPluginsResponse) => void = () => undefined;
    vi.mocked(api.installPluginStream).mockImplementationOnce(
      (_p, _s, _m, _progress, onStage) =>
        new Promise((resolve) => {
          report = onStage!;
          finish = resolve;
        }),
    );
    const first = await mount(h(Watcher));
    let done!: Promise<boolean>;
    await run(() => {
      done = runServerChange(CHANGE, { selfId: "self" });
    });
    expect(shown()?.getAttribute("data-run")).toBe("running");
    await first.unmount();

    await run(() => report({ stage: "loading" }));
    expect(serverRun("A", "self", "@acme/notes")?.stage).toEqual({ stage: "loading" });
    await mount(h(Watcher));
    expect(shown()?.getAttribute("data-run")).toBe("running");
    expect(shown()?.textContent).toBe("loading");

    await run(async () => {
      finish(LIST);
      await done;
    });
    expect(shown()?.getAttribute("data-run")).toBe("none");
    expect(installedPlugins.get(installedPluginsKey("A", null)).value).toEqual(LIST);
  });

  it("starts no second change in a Project while one runs", async () => {
    vi.mocked(api.installPluginStream).mockImplementation(() => new Promise(() => undefined));
    void runServerChange(CHANGE, { selfId: "self" });
    const second = await runServerChange(
      { ...CHANGE, specifier: "@acme/other", title: "Other" },
      { selfId: "self" },
    );
    expect(second).toBe(false);
    expect(api.installPluginStream).toHaveBeenCalledTimes(1);
  });

  it("keeps a failed install with why and where it stopped, until it is dismissed", async () => {
    vi.mocked(api.installPluginStream).mockImplementationOnce(async (_p, _s, _m, progress) => {
      progress(6, 10);
      throw new ApiError(
        400,
        "plugin_install_failed",
        "the connection closed before the file was complete",
      );
    });
    await run(async () => {
      await runServerChange(CHANGE, { selfId: "self" });
    });
    const failed = serverRun("A", "self", "@acme/notes")!;
    expect(failed.phase).toBe("failed");
    expect(failed.failure?.progress).toEqual({ received: 6, total: 10 });
    expect(failed.failure?.failure.text).toContain("the connection closed");
    dismissServerFailure("A", "self", "@acme/notes");
    expect(serverRun("A", "self", "@acme/notes")).toBeNull();
  });
});

describe("an install, from its one confirmation to the end", () => {
  const PLUGIN: PluginItem = {
    name: "notes",
    package: "@acme/notes",
    source: "installed",
    version: "1.0.0",
    description: "Notes.",
    skills: [{ name: "notes", description: "", version: "2026.11.28.1" }],
    hooks: [],
    mcpServers: [],
  };
  const helper = { key: "helper", agentId: "helper", machineId: null, name: "Helper" };
  const request = (): InstallRequest => ({
    projectId: "A",
    machineId: "self",
    specifier: "@acme/notes",
    title: "Notes",
    server: {},
    attach: { targets: [helper], plugin: async () => PLUGIN, commandsShown: false },
    stages: ["check", "fetch", "start", "agents"],
  });
  const ADDED = { lists: { skills: [], hooks: [], mcp: [] }, modules: [], listedOnMachine: false };
  const runNow = () => serverRun("A", "self", "@acme/notes");
  const failDownload = async () => {
    throw new ApiError(400, "plugin_install_failed", "the connection closed");
  };

  it("adds the plugin to the chosen agents once the server has it, with nothing asked between", async () => {
    vi.mocked(api.installPluginStream).mockResolvedValueOnce(LIST);
    let added: (value: never) => void = () => undefined;
    vi.mocked(installOnAgent).mockImplementationOnce(
      () => new Promise((resolve) => (added = resolve as (value: never) => void)),
    );
    let done!: Promise<boolean>;
    await run(() => {
      done = runInstall(request(), { selfId: "self" });
    });
    // The server's part is done: the run stands on its last stage, adding to the agent.
    expect(runNow()).toMatchObject({ phase: "running", step: "agents", attach: { added: 0, total: 1 } });
    expect(installOnAgent).toHaveBeenCalledWith(
      { projectId: "A", agentId: "helper", machineId: null },
      ["notes"],
    );
    await run(async () => {
      added(ADDED as never);
      expect(await done).toBe(true);
    });
    expect(runNow()).toBeNull();
  });

  it("keeps the choice when the download stops, and Retry runs the whole install with it", async () => {
    vi.mocked(api.installPluginStream).mockImplementationOnce(failDownload);
    await run(() => runInstall(request(), { selfId: "self" }));
    expect(runNow()).toMatchObject({ phase: "failed", step: "server" });
    expect(runNow()!.plan!.targets).toEqual([helper]);
    expect(installOnAgent).not.toHaveBeenCalled();

    vi.mocked(api.installPluginStream).mockResolvedValueOnce(LIST);
    vi.mocked(installOnAgent).mockResolvedValueOnce(ADDED as never);
    await run(() => retryServerRun("A", "self", "@acme/notes"));
    expect(api.installPluginStream).toHaveBeenCalledTimes(2);
    expect(installOnAgent).toHaveBeenCalledWith(
      { projectId: "A", agentId: "helper", machineId: null },
      ["notes"],
    );
    expect(runNow()).toBeNull();
  });

  it("stops the last stage alone when an agent does not take it, and Retry adds it there only", async () => {
    vi.mocked(api.installPluginStream).mockResolvedValueOnce(LIST);
    vi.mocked(installOnAgent).mockRejectedValueOnce(
      new ApiError(500, "internal_error", "the agent's state could not be written"),
    );
    await run(() => runInstall(request(), { selfId: "self" }));
    expect(runNow()).toMatchObject({ phase: "failed", step: "agents" });
    expect(runNow()!.failure!.failure.text).toContain(
      en.plugins.installModel.attachFailed("Notes", "Helper", ""),
    );

    vi.mocked(installOnAgent).mockResolvedValueOnce(ADDED as never);
    await run(() => retryServerRun("A", "self", "@acme/notes"));
    expect(api.installPluginStream).toHaveBeenCalledTimes(1);
    expect(installOnAgent).toHaveBeenCalledTimes(2);
    expect(runNow()).toBeNull();
  });
});
