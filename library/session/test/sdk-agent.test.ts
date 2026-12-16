import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  agentDir,
  agentsMdPath,
  createAgent,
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
import { openExistingSdkAgent } from "../src/plugin.js";

const PROJECT = "p_sdk_boundary";
const AGENT = "existing_agent";
const openWith = (root: string, bindings?: SdkAgentBindings) =>
  bindSdkAgentOpener({ openExisting: openExistingSdkAgent }, root, bindings);
const promptOf = (s: { metaMessage: { payload: unknown } }) =>
  (s.metaMessage.payload as { system_prompt: string }).system_prompt;

describe("L2 SDK Agent acquisition boundary", () => {
  let root: string;
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-l2-sdk-"));
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("opens existing Agent with bindings/skills, acquires fresh Agent on edit, and preserves active/resumed snapshots", async () => {
    await saveProjectConfig(root, PROJECT, {
      default_model: { provider: "anthropic", model_id: "claude-sonnet-4-6" },
      models: [{ provider: "anthropic", model_id: "claude-sonnet-4-6", context_window: 128_000 }],
    });
    await createAgent({ root, projectId: PROJECT, agentId: AGENT });
    await fs.writeFile(agentsMdPath(root, PROJECT, AGENT), "Instructions v1\n", "utf8");
    await installSkill(root, PROJECT, AGENT, {
      name: "local-lint",
      content: "---\nname: local-lint\ndescription: Local lint skill\n---\nRun checks.\n",
    });

    const openAgent = openWith(root, {
      assembly: { promptSections: () => [{ title: "Host Binding", text: "Shared L2 section." }] },
    });
    const ws = path.join(root, "ws");
    await fs.mkdir(ws, { recursive: true });

    const agent1 = await openAgent(PROJECT, AGENT);
    const s1 = await agent1.createSession({ workspaceDir: ws });
    const prompt1 = promptOf(s1);
    expect(prompt1).toContain("Instructions v1");
    expect(prompt1).toContain("local-lint");
    expect(prompt1).toContain("# Host Binding\nShared L2 section.");

    const traceDir = path.join(tracesDir(root, PROJECT, AGENT), "2026-12-14");
    await fs.mkdir(traceDir, { recursive: true });
    const records = [
      sessionMeta({
        session_id: s1.sessionId,
        provider: "anthropic",
        model_id: "claude-sonnet-4-6",
        model_context_window: 128_000,
        system_prompt: prompt1,
        agent_state: path.join(agentDir(root, PROJECT, AGENT), "agent_state"),
        workspace: ws,
        source: "user",
      }),
      userText("prior turn"),
    ];
    await fs.writeFile(
      path.join(traceDir, `${s1.sessionId}_001.jsonl`),
      records.map((r) => JSON.stringify(r)).join("\n") + "\n",
      "utf8",
    );
    await fs.writeFile(agentsMdPath(root, PROJECT, AGENT), "Instructions v2\n", "utf8");

    const agent2 = await openAgent(PROJECT, AGENT);
    expect(agent2).not.toBe(agent1);
    const s2 = await agent2.createSession({ workspaceDir: ws });
    expect(promptOf(s2)).toContain("Instructions v2");
    expect(promptOf(s1)).toContain("Instructions v1");

    const resumed1 = await (
      await openAgent(PROJECT, AGENT)
    ).resumeSession({
      sessionId: s1.sessionId,
    });
    expect(promptOf(resumed1)).toContain("Instructions v1");
    s1.dispose();
    s2.dispose();
    resumed1.dispose();
  });

  it("refuses missing Agents without disk side effects and keeps corrupt configs distinct", async () => {
    const openAgent = openWith(root);
    const absentErr = await openAgent(PROJECT, "ghost_agent").catch((e) => e);
    expect(absentErr).toBeInstanceOf(AgentNotFoundError);
    expect(isAgentNotFoundError(absentErr)).toBe(true);
    expect(fsSync.existsSync(path.join(root, "projects"))).toBe(false);

    await fs.mkdir(agentDir(root, PROJECT, "partial_agent"), { recursive: true });
    expect(isAgentNotFoundError(await openAgent(PROJECT, "partial_agent").catch((e) => e))).toBe(
      true,
    );
    expect(fsSync.existsSync(systemConfigPath(root, PROJECT, "partial_agent"))).toBe(false);

    const corruptCfg = systemConfigPath(root, PROJECT, "corrupt_agent");
    await fs.mkdir(path.dirname(corruptCfg), { recursive: true });
    await fs.writeFile(corruptCfg, "not_system_prompt: true\n", "utf8");
    const corruptErr = await openAgent(PROJECT, "corrupt_agent").catch((e) => e);
    expect(isAgentNotFoundError(corruptErr)).toBe(false);
    expect(String(corruptErr)).toContain("Invalid Agent State config");

    await fs.mkdir(systemConfigPath(root, PROJECT, "dir_cfg_agent"), { recursive: true });
    const dirCfgErr = await openAgent(PROJECT, "dir_cfg_agent").then(
      () => null,
      (e: unknown) => e,
    );
    expect(dirCfgErr).toBeInstanceOf(Error);
    expect(isAgentNotFoundError(dirCfgErr)).toBe(false);
  });

  it("validates optional agentDir and migrates legacy 0.2.x project layouts", async () => {
    const legacy = path.join(root, "legacy_proj");
    await fs.mkdir(path.join(legacy, "agents", AGENT, "agent_state"), { recursive: true });
    await fs.writeFile(
      path.join(legacy, ".project_config.toml"),
      'default_model = { provider = "anthropic", model_id = "claude-sonnet-4-6" }\n[[models]]\nprovider = "anthropic"\nmodel_id = "claude-sonnet-4-6"\ncontext_window = 128000\n',
      "utf8",
    );
    await fs.writeFile(
      path.join(legacy, "agents", AGENT, "agent_state", "system_config.yaml"),
      'version: 1\nname: "Legacy Agent"\nsystem_prompt: "You are a legacy agent."\n',
      "utf8",
    );

    const opened = await openExistingSdkAgent({
      root,
      projectId: "legacy_proj",
      agentId: AGENT,
      agentDir: agentDir(root, "legacy_proj", AGENT),
    });
    expect(opened.state.systemConfig.name).toBe("Legacy Agent");

    const mismatchErr = await openExistingSdkAgent({
      root,
      projectId: "legacy_proj",
      agentId: AGENT,
      agentDir: path.join(root, "wrong-dir", AGENT),
    }).catch((e) => e);
    expect(isAgentNotFoundError(mismatchErr)).toBe(false);
    expect(String(mismatchErr)).toContain("does not match canonical Agent directory");
  });
});
