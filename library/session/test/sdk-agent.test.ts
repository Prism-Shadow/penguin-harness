/**
 * Shared L2 SDK Agent acquisition boundary (`src/sdk-agent.ts`):
 * - Opens existing Agent state without requiring Penguin Server, HMR, or web.db, preserving
 *   host bindings, project config, and installed plugin contributions (skills/hooks).
 * - Acquires a fresh SDK `Agent` per call (no per-Agent singleton) across config edits while
 *   active and cold-resumed Sessions retain their recorded context.
 * - Refuses missing Agents with transport-free `AgentNotFoundError` without creating any state on
 *   disk, and keeps corrupted existing configs distinct from missing Agents.
 * - Preserves explicit SDK creation (`createAgent`) and valid legacy 0.2.x layout migration.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  agentDir,
  agentsMdPath,
  createAgent,
  hooksDir,
  installSkill,
  saveProjectConfig,
  sessionMeta,
  systemConfigPath,
  tracesDir,
  userText,
} from "@prismshadow/penguin-core";
import {
  AgentNotFoundError,
  bindSdkAgentOpener,
  isAgentNotFoundError,
  type SdkAgentBindings,
} from "../src/sdk-agent.js";
import { CoreSdkAgentAcquisition } from "../plugin/src/index.js";

const createTestOpener = (root: string, bindings?: SdkAgentBindings) =>
  bindSdkAgentOpener(new CoreSdkAgentAcquisition(), root, bindings);

const PROJECT = "p_sdk_boundary";
const AGENT = "existing_agent";

async function pathExists(p: string): Promise<boolean> {
  return fs.stat(p).then(
    () => true,
    () => false,
  );
}

describe("L2 SDK Agent acquisition boundary", () => {
  let root: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-l2-sdk-"));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("opens an existing Agent with bindings and local contributions, acquires a fresh Agent across config changes, and keeps active and cold-resumed Sessions unchanged", async () => {
    await saveProjectConfig(root, PROJECT, {
      default_model: { provider: "anthropic", model_id: "claude-sonnet-4-6" },
      models: [{ provider: "anthropic", model_id: "claude-sonnet-4-6", context_window: 128_000 }],
    });
    await createAgent({ root, projectId: PROJECT, agentId: AGENT });
    await fs.writeFile(agentsMdPath(root, PROJECT, AGENT), "Initial instructions v1\n", "utf8");
    await installSkill(root, PROJECT, AGENT, {
      name: "local-lint",
      content: "---\nname: local-lint\ndescription: Local lint skill fixture\n---\nRun checks.\n",
    });
    const hookPkgDir = path.join(hooksDir(root, PROJECT, AGENT), "echo-hook");
    await fs.mkdir(hookPkgDir, { recursive: true });
    await fs.writeFile(
      path.join(hookPkgDir, "hooks.json"),
      JSON.stringify({
        name: "echo-hook",
        description: "Local hook fixture",
        version: "2026.10.01.1",
        stop: [],
        pre_tool_use: [],
        user_prompt: [{ command: "hook.mjs", timeout: 5, trigger: "host" }],
      }),
      "utf8",
    );
    await fs.writeFile(
      path.join(hookPkgDir, "hook.mjs"),
      'process.stdout.write(JSON.stringify({ context: (process.env.PATH ?? "").split(process.platform === "win32" ? ";" : ":")[0] ?? "" }));\n',
      "utf8",
    );

    const confinedContexts: Array<{ projectId: string; agentId: string; sessionId: string }> = [];
    const openAgent = createTestOpener(root, {
      proxyEnv: () => ({ mode: "strip" as const }),
      controlEnv: (ctx) => ({
        PENGUIN_TEST_AGENT: `${ctx.projectId}/${ctx.agentId}/${ctx.sessionId}`,
      }),
      pathPrepend: () => [path.join(root, "bin")],
      confineSpawn: (ctx) => {
        confinedContexts.push(ctx);
        return null;
      },
      assembly: {
        promptSections: () => [{ title: "Host Binding", text: "Shared L2 host section." }],
      },
    });

    const ws = path.join(root, "ws");
    await fs.mkdir(ws, { recursive: true });
    const agent1 = await openAgent(PROJECT, AGENT);
    const session1 = await agent1.createSession({ workspaceDir: ws });
    const prompt1 = (session1.metaMessage.payload as { system_prompt: string }).system_prompt;
    expect(prompt1).toContain("Initial instructions v1");
    expect(prompt1).toContain("local-lint");
    expect(prompt1).toContain("Local lint skill fixture");
    expect(prompt1).toContain("# Host Binding\nShared L2 host section.");
    expect(await session1.runUserPromptHook("echo-hook", "hello")).toEqual({
      context: path.join(root, "bin"),
    });
    expect(confinedContexts).toContainEqual({
      projectId: PROJECT,
      agentId: AGENT,
      sessionId: session1.sessionId,
    });

    // Persist a synthetic Trace shard for Session 1, then mutate Agent config on disk.
    const traceDayDir = path.join(tracesDir(root, PROJECT, AGENT), "2026-12-14");
    await fs.mkdir(traceDayDir, { recursive: true });
    await fs.writeFile(
      path.join(traceDayDir, `${session1.sessionId}_001.jsonl`),
      [
        sessionMeta({
          session_id: session1.sessionId,
          provider: "anthropic",
          model_id: "claude-sonnet-4-6",
          model_context_window: 128_000,
          system_prompt: prompt1,
          agent_state: path.join(agentDir(root, PROJECT, AGENT), "agent_state"),
          workspace: ws,
          source: "user",
        }),
        userText("prior turn"),
      ]
        .map((r) => JSON.stringify(r))
        .join("\n") + "\n",
      "utf8",
    );
    await fs.writeFile(agentsMdPath(root, PROJECT, AGENT), "Updated instructions v2\n", "utf8");

    // Second acquisition yields a distinct SDK Agent seeing v2 while active Session 1 keeps v1.
    const agent2 = await openAgent(PROJECT, AGENT);
    expect(agent2).not.toBe(agent1);
    const session2 = await agent2.createSession({ workspaceDir: ws });
    const prompt2 = (session2.metaMessage.payload as { system_prompt: string }).system_prompt;
    expect(prompt2).toContain("Updated instructions v2");
    expect(prompt2).toContain("# Host Binding\nShared L2 host section.");
    expect((session1.metaMessage.payload as { system_prompt: string }).system_prompt).toContain(
      "Initial instructions v1",
    );

    // Cold-resuming Session 1 through a fresh SDK Agent preserves its recorded v1 prompt and hooks.
    const agent3 = await openAgent(PROJECT, AGENT);
    const resumed1 = await agent3.resumeSession({ sessionId: session1.sessionId });
    expect((resumed1.metaMessage.payload as { system_prompt: string }).system_prompt).toContain(
      "Initial instructions v1",
    );
    expect(await resumed1.runUserPromptHook("echo-hook", "after resume")).toEqual({
      context: path.join(root, "bin"),
    });

    session1.dispose();
    session2.dispose();
    resumed1.dispose();
  });

  it("refuses a missing Agent without creating any directory or state file on disk, and keeps corrupt configs distinct", async () => {
    const openAgent = createTestOpener(root);

    // 1. Completely absent Agent directory -> transport-free AgentNotFoundError, nothing created.
    const ghostDir = agentDir(root, PROJECT, "ghost_agent");
    const err1 = await openAgent(PROJECT, "ghost_agent").catch((e) => e);
    expect(err1).toBeInstanceOf(AgentNotFoundError);
    expect(isAgentNotFoundError(err1)).toBe(true);
    expect((err1 as AgentNotFoundError).code).toBe("agent_not_found");
    expect(await pathExists(ghostDir)).toBe(false);
    expect(await pathExists(path.join(root, "projects"))).toBe(false);

    // 2. Empty Agent folder with no system_config.yaml -> AgentNotFoundError, no config written.
    const partialDir = agentDir(root, PROJECT, "partial_agent");
    await fs.mkdir(partialDir, { recursive: true });
    const err2 = await openAgent(PROJECT, "partial_agent").catch((e) => e);
    expect(err2).toBeInstanceOf(AgentNotFoundError);
    expect(isAgentNotFoundError(err2)).toBe(true);
    expect((err2 as AgentNotFoundError).code).toBe("agent_not_found");
    expect(await pathExists(systemConfigPath(root, PROJECT, "partial_agent"))).toBe(false);

    // 3. Present-but-corrupted system_config.yaml -> not misclassified as agent_not_found.
    const corruptCfg = systemConfigPath(root, PROJECT, "corrupt_agent");
    await fs.mkdir(path.dirname(corruptCfg), { recursive: true });
    await fs.writeFile(corruptCfg, "not_system_prompt: true\n", "utf8");
    const err3 = await openAgent(PROJECT, "corrupt_agent").catch((e) => e);
    expect(isAgentNotFoundError(err3)).toBe(false);
    expect(String(err3)).toContain("Invalid Agent State config");
  });

  it("preserves valid legacy 0.2.x startup layout migration when opening an existing Agent", async () => {
    const legacyProject = path.join(root, "legacy_proj");
    await fs.mkdir(path.join(legacyProject, "agents", AGENT, "agent_state"), { recursive: true });
    await fs.writeFile(
      path.join(legacyProject, ".project_config.toml"),
      'default_model = { provider = "anthropic", model_id = "claude-sonnet-4-6" }\n\n[[models]]\nprovider = "anthropic"\nmodel_id = "claude-sonnet-4-6"\ncontext_window = 128000\n',
      "utf8",
    );
    await fs.writeFile(
      path.join(legacyProject, "agents", AGENT, "agent_state", "system_config.yaml"),
      'version: 1\nname: "Legacy Agent"\nsystem_prompt: "You are a legacy agent."\n',
      "utf8",
    );

    const openAgent = createTestOpener(root);
    const opened = await openAgent("legacy_proj", AGENT);
    expect(opened.state.systemConfig.name).toBe("Legacy Agent");
    expect(opened.projectConfig.default_model).toEqual({
      provider: "anthropic",
      model_id: "claude-sonnet-4-6",
    });

    // Missing Agent in the migrated legacy Project still refuses without creating state.
    const missing = await openAgent("legacy_proj", "no_such_agent").catch((e) => e);
    expect(missing).toBeInstanceOf(AgentNotFoundError);
    expect(isAgentNotFoundError(missing)).toBe(true);
    expect((missing as AgentNotFoundError).code).toBe("agent_not_found");
    expect(await pathExists(agentDir(root, "legacy_proj", "no_such_agent"))).toBe(false);
  });

  it("accepts matching optional agentDir for caller compatibility, rejects mismatched paths, and preserves operational errors", async () => {
    await saveProjectConfig(root, PROJECT, {
      default_model: { provider: "anthropic", model_id: "claude-sonnet-4-6" },
      models: [{ provider: "anthropic", model_id: "claude-sonnet-4-6", context_window: 128_000 }],
    });
    await createAgent({ root, projectId: PROJECT, agentId: AGENT });

    const sdk = new CoreSdkAgentAcquisition();
    const canonical = agentDir(root, PROJECT, AGENT);
    const matching = await sdk.openExisting({
      root,
      projectId: PROJECT,
      agentId: AGENT,
      agentDir: canonical,
    });
    expect(matching.state.agentId).toBe(AGENT);

    const wrongDir = path.join(root, "other-place", AGENT);
    const err = await sdk
      .openExisting({ root, projectId: PROJECT, agentId: AGENT, agentDir: wrongDir })
      .catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(isAgentNotFoundError(err)).toBe(false);
    expect(String(err)).toContain("does not match canonical Agent directory");

    if (
      process.platform !== "win32" &&
      typeof process.getuid === "function" &&
      process.getuid() !== 0
    ) {
      const cfg = systemConfigPath(root, PROJECT, AGENT);
      await fs.chmod(cfg, 0o000);
      try {
        const permErr = await sdk
          .openExisting({ root, projectId: PROJECT, agentId: AGENT })
          .catch((e) => e);
        expect(isAgentNotFoundError(permErr)).toBe(false);
        expect((permErr as NodeJS.ErrnoException).code).toBe("EACCES");
      } finally {
        await fs.chmod(cfg, 0o600);
      }
    }
  });
});
