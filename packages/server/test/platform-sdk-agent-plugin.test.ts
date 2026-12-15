/**
 * Narrow regression tests for the L2 SDK Agent acquisition platform plugin
 * (`@prismshadow/penguin-plugin-sdk-agent`):
 * - staged metadata/ESM discovery and exclusion from optional builtin discovery
 * - absence from an isolated prefix fails fast in full host while standalone L1 stays independent
 * - DI binding shares the same plugin-provided `SdkAgentAcquisition` across `SessionService`
 *   creation and cold restore, passing L3-resolved folders and translating `AgentNotFoundError`.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { agentDir, sessionMeta, userText } from "@prismshadow/penguin-core";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { discoverBuiltinPlugins } from "@prismshadow/penguin-library-plugin/loader";
import {
  AgentNotFoundError,
  type SdkAgentAcquisition,
  type SdkAgentOpenTarget,
} from "@prismshadow/penguin-library-session/session-service";
import { startL1 } from "../src/l1/index.js";
import {
  SDK_AGENT_PLATFORM_PLUGIN,
  SETTING_PLATFORM_PLUGIN,
} from "../src/plugin/platform-plugins.js";
import {
  platformPluginPackages,
  stagePlatformPlugins,
} from "../../../scripts/lib/platform-plugins.mjs";
import {
  TEST_ADMIN_PASSWORD,
  apiClient,
  createTestApp,
  makeTempRoot,
  provisionUser,
  removeTempRoot,
  testConfig,
  writeTraceFile,
  type TestApp,
} from "./helpers.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

describe("L2 SDK acquisition platform plugin", () => {
  const dirsToClean: string[] = [];
  let appHandle: TestApp | null = null;
  let l1Handle: Awaited<ReturnType<typeof startL1>> | null = null;

  afterEach(async () => {
    if (l1Handle !== null) {
      await l1Handle.close();
      l1Handle = null;
    }
    if (appHandle !== null) {
      await appHandle.cleanup();
      appHandle = null;
    }
    while (dirsToClean.length > 0) {
      await removeTempRoot(dirsToClean.pop()!);
    }
  });

  it("stages real metadata/ESM under platformPlugins and stays absent from optional discovery", async () => {
    const sdkPkg = platformPluginPackages(REPO_ROOT).find(
      (p) => p.name === SDK_AGENT_PLATFORM_PLUGIN,
    );
    expect(sdkPkg).toBeDefined();

    const prefix = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-sdk-stage-"));
    dirsToClean.push(prefix);
    const staged = await stagePlatformPlugins(prefix, [sdkPkg!]);
    expect(staged[SDK_AGENT_PLATFORM_PLUGIN]).toBe(sdkPkg!.version);
    await fsp.writeFile(
      path.join(prefix, "package.json"),
      JSON.stringify({ private: true, dependencies: {}, platformPlugins: staged }) + "\n",
      "utf8",
    );

    const stagedDir = path.join(prefix, "node_modules", ...SDK_AGENT_PLATFORM_PLUGIN.split("/"));
    const ifaces = JSON.parse(await fsp.readFile(path.join(stagedDir, "ifaces.json"), "utf8"));
    expect(ifaces.plugin).toEqual({ modules: ["SdkAgentModule"], replaces: [] });
    expect(ifaces.modules.SdkAgentModule.exports).toEqual(["SdkAgentAcquisition"]);
    expect(fs.existsSync(path.join(stagedDir, "dist", "index.js"))).toBe(true);

    const optional = await discoverBuiltinPlugins([
      { file: path.join(prefix, "package.json"), builtin: true },
    ]);
    expect(optional).not.toContain(SDK_AGENT_PLATFORM_PLUGIN);
  });

  it("fails fast in full host when absent while standalone L1 boots cleanly without it", async () => {
    const prefix = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-sdk-absent-"));
    dirsToClean.push(prefix);
    const settingPkg = platformPluginPackages(REPO_ROOT).find(
      (p) => p.name === SETTING_PLATFORM_PLUGIN,
    )!;
    const staged = await stagePlatformPlugins(prefix, [settingPkg]);
    await fsp.writeFile(
      path.join(prefix, "package.json"),
      JSON.stringify({ private: true, dependencies: {}, platformPlugins: staged }) + "\n",
      "utf8",
    );
    const prefixOpt = { dir: prefix, isolated: true };

    // Full host requires @prismshadow/penguin-plugin-sdk-agent -> fails fast with no fallback.
    await expect(createTestApp({ platformPluginsPrefix: prefixOpt })).rejects.toThrow(
      /@prismshadow\/penguin-plugin-sdk-agent/,
    );

    // Standalone L1 does not select @prismshadow/penguin-plugin-sdk-agent -> boots cleanly.
    const l1Root = await makeTempRoot();
    dirsToClean.push(l1Root);
    l1Handle = await startL1(
      {
        ...testConfig(l1Root),
        port: 0,
        dbPath: path.join(l1Root, "web.db"),
        seedAdminPassword: TEST_ADMIN_PASSWORD,
      },
      { platformPluginsPrefix: prefixOpt },
    );
    const l1Tree = (await l1Handle.control.current()).api.business();
    expect(() => l1Tree.api("SdkAgentModule", "SdkAgentAcquisition")).toThrow();
  });

  it("routes both SessionService creation and cold restore through DI SdkAgentAcquisition with L3 folder resolution", async () => {
    // Verify real plugin loads in full host and inspect its provided capability.
    const baseline = await createTestApp();
    const realSdk = baseline.deps.tree.api<SdkAgentAcquisition>(
      "SdkAgentModule",
      "SdkAgentAcquisition",
    );
    await baseline.cleanup();

    // Spy wrapper injected via PluginHost replacement of CoreSdkAgentAcquisition.
    const calls: SdkAgentOpenTarget[] = [];
    const host = new PluginHost();
    host.use({
      specifier: "spy-sdk-agent",
      modules: [],
      replaces: [
        {
          manifest: parseManifest({
            name: "CoreSdkAgentAcquisition",
            requires: {},
            provides: {
              SdkAgentAcquisition: "@prismshadow/penguin-library-session#SdkAgentAcquisition",
            },
            contributes: {},
            children: [],
          }),
          create: () => ({
            api: {
              SdkAgentAcquisition: {
                openExisting: (target, bindings) => {
                  calls.push(target);
                  if (target.agentId === "missing_spy") {
                    return Promise.reject(new AgentNotFoundError(target.projectId, target.agentId));
                  }
                  return realSdk.openExisting(target, bindings);
                },
              } satisfies SdkAgentAcquisition,
            },
          }),
        },
      ],
    });

    appHandle = await createTestApp({ plugins: host });
    const { cookie } = await provisionUser(appHandle.app, "sdkdi");
    const api = apiClient(appHandle.app, cookie);
    const createProjRes = await api.post("/api/projects", {
      projectId: "sdkdi-p1",
      name: "SDK DI",
    });
    expect(createProjRes.status, await createProjRes.clone().text()).toBe(201);
    const proj = (await createProjRes.json()) as { project: { projectId: string } };
    const projectId = proj.project.projectId;
    await api.put(`/api/projects/${projectId}/models`, {
      defaultModel: { provider: "anthropic", modelId: "claude-sonnet-4-6" },
      models: [{ provider: "anthropic", modelId: "claude-sonnet-4-6", contextWindow: 128_000 }],
    });

    // Missing Agent -> L2 raises AgentNotFoundError, host translates to HttpError(404, agent_not_found).
    const missingErr = await appHandle.deps.sessionService
      .createSession({ projectId, agentId: "missing_spy" })
      .catch((e) => e);
    expect(missingErr).toBeInstanceOf(HttpError);
    expect((missingErr as HttpError).status).toBe(404);
    expect((missingErr as HttpError).code).toBe("agent_not_found");

    // Existing Agent: new Session creation + cold restore both call the same DI capability with L3 agentDir.
    const agentId = "worker_di";
    expect((await api.post(`/api/projects/${projectId}/agents`, { agentId })).status).toBe(201);
    const ws = path.join(appHandle.root, "ws-di");
    await fsp.mkdir(ws, { recursive: true });
    calls.length = 0;

    const s1 = await appHandle.deps.sessionService.createSession({
      projectId,
      agentId,
      workspace: ws,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({
      root: appHandle.root,
      projectId,
      agentId,
      agentDir: agentDir(appHandle.root, projectId, agentId),
    });

    await writeTraceFile(appHandle.root, projectId, agentId, "2026-07-06", s1.sessionId, 1, [
      sessionMeta({
        session_id: s1.sessionId,
        provider: "anthropic",
        model_id: "claude-sonnet-4-6",
        model_context_window: 128_000,
        system_prompt: "recorded",
        agent_state: path.join(agentDir(appHandle.root, projectId, agentId), "agent_state"),
        workspace: ws,
        source: "user",
      }),
      userText("cold restore test"),
    ]);
    appHandle.deps.manager.sweepIdle(Date.now() + 60 * 60 * 1000, 1);
    await appHandle.deps.manager.preload(s1.sessionId);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(calls[0]);
  });
});
