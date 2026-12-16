import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  agentDir,
  agentsMdPath,
  installSkill,
  sessionMeta,
  userText,
} from "@prismshadow/penguin-core";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import type { AgentState } from "@prismshadow/penguin-library-session";
import type {
  SdkAgentAcquisition,
  SdkAgentOpenTarget,
} from "@prismshadow/penguin-library-session/sdk-agent";
import { APP_PLUGINS_DIR } from "../src/hmr/platform.js";
import { libraryPluginPackages, stageAppPlugins } from "../../../scripts/lib/app-plugins.mjs";
import {
  apiClient,
  createTestApp,
  provisionUser,
  removeTempRoot,
  writeTraceFile,
  type TestApp,
} from "./helpers.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SESSION_PLUGIN = "@prismshadow/penguin-library-session";

describe("L2 SDK Agent app plugin", () => {
  const dirsToClean: string[] = [];
  let appHandle: TestApp | null = null;

  afterEach(async () => {
    if (appHandle !== null) {
      await appHandle.cleanup();
      appHandle = null;
    }
    while (dirsToClean.length > 0) await removeTempRoot(dirsToClean.pop()!);
  });

  it("fails fast in full host when @prismshadow/penguin-library-session is missing", async () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "penguin-sdk-missing-")));
    dirsToClean.push(dir);
    const appPluginsDir = path.join(dir, APP_PLUGINS_DIR);
    await stageAppPlugins(
      appPluginsDir,
      libraryPluginPackages(REPO_ROOT).filter((p) => p.name !== SESSION_PLUGIN),
    );
    await expect(createTestApp({ appPluginsDir })).rejects.toThrow(
      /@prismshadow\/penguin-library-session/,
    );
  });

  it("routes creation, missing-Agent rejection, snapshots, and cold restore through DI SdkAgentAcquisition", async () => {
    const baseline = await createTestApp();
    const realSdk = baseline.deps.tree.api<SdkAgentAcquisition>(
      "SdkAgentModule",
      "SdkAgentAcquisition",
    );
    await baseline.cleanup();

    const calls: SdkAgentOpenTarget[] = [];
    const host = new PluginHost();
    host.use({
      specifier: "spy-sdk-agent",
      modules: [],
      replaces: [
        {
          manifest: parseManifest({
            name: "SdkAgentModule",
            requires: {},
            provides: { SdkAgentAcquisition: "penguin#SdkAgentAcquisition" },
            contributes: {},
            children: [],
          }),
          create: () => ({
            api: {
              SdkAgentAcquisition: {
                openExisting: (target, bindings) => {
                  calls.push(target);
                  return realSdk.openExisting(target, bindings);
                },
              } satisfies SdkAgentAcquisition,
            },
          }),
        },
      ],
    });

    appHandle = await createTestApp({ plugins: host });
    const api = apiClient(appHandle.app, (await provisionUser(appHandle.app, "sdkdi")).cookie);
    const { project } = (await (
      await api.post("/api/projects", { projectId: "sdkdi-p1", name: "SDK DI" })
    ).json()) as { project: { projectId: string } };
    const projectId = project.projectId;
    await api.put(`/api/projects/${projectId}/models`, {
      defaultModel: { provider: "anthropic", modelId: "claude-sonnet-4-6" },
      models: [{ provider: "anthropic", modelId: "claude-sonnet-4-6", contextWindow: 128_000 }],
    });

    const missingErr = await appHandle.deps.sessionService
      .createSession({ projectId, agentId: "never_provisioned" })
      .catch((e) => e);
    expect(missingErr).toBeInstanceOf(HttpError);
    expect((missingErr as HttpError).status).toBe(404);
    expect((missingErr as HttpError).code).toBe("agent_not_found");
    expect(fs.existsSync(agentDir(appHandle.root, projectId, "never_provisioned"))).toBe(false);

    const agentId = "worker_di";
    expect((await api.post(`/api/projects/${projectId}/agents`, { agentId })).status).toBe(201);
    await fsp.writeFile(agentsMdPath(appHandle.root, projectId, agentId), "Host v1\n", "utf8");
    await installSkill(appHandle.root, projectId, agentId, {
      name: "host-skill",
      content: "---\nname: host-skill\ndescription: Host skill\n---\nBody.\n",
    });

    const agentState = appHandle.deps.tree.api<AgentState>("SessionRuntimeModule", "AgentState");
    const promptOf = (sid: string) =>
      (
        agentState.entries.get(sid)?.session as unknown as {
          metaMessage: { payload: { system_prompt: string } };
        }
      ).metaMessage.payload.system_prompt;

    const ws = path.join(appHandle.root, "ws-di");
    await fsp.mkdir(ws, { recursive: true });
    calls.length = 0;

    const s1 = await appHandle.deps.sessionService.createSession({
      projectId,
      agentId,
      workspace: ws,
    });
    expect(calls).toEqual([{ root: appHandle.root, projectId, agentId }]);
    expect(promptOf(s1.sessionId)).toContain("Host v1");
    expect(promptOf(s1.sessionId)).toContain("host-skill");

    await fsp.writeFile(agentsMdPath(appHandle.root, projectId, agentId), "Host v2\n", "utf8");
    const s2 = await appHandle.deps.sessionService.createSession({
      projectId,
      agentId,
      workspace: ws,
    });
    expect(promptOf(s2.sessionId)).toContain("Host v2");
    expect(promptOf(s1.sessionId)).toContain("Host v1");

    await writeTraceFile(appHandle.root, projectId, agentId, "2026-07-06", s2.sessionId, 1, [
      sessionMeta({
        session_id: s2.sessionId,
        provider: "anthropic",
        model_id: "claude-sonnet-4-6",
        model_context_window: 128_000,
        system_prompt: promptOf(s2.sessionId),
        agent_state: path.join(agentDir(appHandle.root, projectId, agentId), "agent_state"),
        workspace: ws,
        source: "user",
      }),
      userText("cold restore test"),
    ]);
    await fsp.writeFile(agentsMdPath(appHandle.root, projectId, agentId), "Host v3\n", "utf8");
    appHandle.deps.manager.sweepIdle(Date.now() + 60 * 60 * 1000, 1);
    await appHandle.deps.manager.preload(s2.sessionId);
    expect(calls).toHaveLength(3);
    expect(calls[2]).toEqual({ root: appHandle.root, projectId, agentId });
    expect(promptOf(s2.sessionId)).toContain("Host v2");

    const s3 = await appHandle.deps.sessionService.createSession({
      projectId,
      agentId,
      workspace: ws,
    });
    expect(promptOf(s3.sessionId)).toContain("Host v3");
    expect(promptOf(s2.sessionId)).toContain("Host v2");
  }, 30_000);
});
