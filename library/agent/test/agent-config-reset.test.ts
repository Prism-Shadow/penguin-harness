/**
 * POST /api/projects/:projectId/agents/:agentId/config/reset — the config-side analogue of a
 * skill update.
 *
 * - It rewrites system_config.yaml with the current defaults, keeping only name, description
 *   and version.
 * - A nonexistent Agent is a 404 with no initialization side effect; a non-member gets 404 and
 *   the config is not touched.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { defaultSystemConfig, resolveCompactionPolicy } from "@prismshadow/penguin-core";
import type { AgentConfigResponse } from "../src/types.js";
import { AgentWorld, TestAccess, makeTempRoot, removeTempRoot } from "./helpers.js";

describe("POST agent config reset", () => {
  let world: AgentWorld;
  let projectId: string;
  const configUrl = () => `/api/projects/${projectId}/agents/default_agent/config`;

  beforeAll(async () => {
    world = new AgentWorld(await makeTempRoot(), {
      access: new TestAccess({ alice: "owner" }),
    });
  });
  afterAll(async () => {
    await removeTempRoot(world.root);
  });

  // Every case works in a Project of its own.
  let projects = 0;
  beforeEach(async () => {
    projects += 1;
    projectId = `alice-reset_${projects}`;
    await world.createAgent(projectId, "default_agent");
  });

  it("restores the defaults while preserving name / description / version", async () => {
    const alice = world.client("alice");
    // Customize everything the reset is supposed to overwrite, plus the kept fields.
    const put = await alice.put(configUrl(), {
      config: {
        name: "Custom Name",
        description: "Custom description",
        systemPrompt: "CUSTOM PROMPT",
        maxTurns: 3,
        model: { maxTokens: 1234 },
        compaction: { mode: "discard" },
        toolsBuiltin: [],
        // A transport-valid entry: since MCP support landed, PUT validates entries through
        // the core resolver, so a bare `config: {}` placeholder is a 400 now.
        mcpServers: [{ name: "custom-mcp", config: { command: "custom-server" } }],
      },
    });
    expect(put.status).toBe(200);

    const res = await alice.post(`${configUrl()}/reset`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as AgentConfigResponse;
    const defaults = defaultSystemConfig();

    // Identity fields survive.
    expect(body.config.name).toBe("Custom Name");
    expect(body.config.description).toBe("Custom description");
    expect(body.config.version).toBe(1);
    // Everything else is back to the current defaults.
    expect(body.config.systemPrompt).toBe(defaults.system_prompt);
    expect(body.config.systemPrompt).toContain("App Data Dir: {{PROJECT_DIR}}");
    expect(body.config.maxTurns).toBe(defaults.max_turns);
    expect(body.config.model?.maxTokens).toBe(defaults.model?.max_tokens);
    // The Agent's own compaction layer is cleared (PRFC-0046: new and reset Agents inherit the
    // Project's policy), so the effective mode is the default one again.
    expect(body.config.compaction?.mode).toBeUndefined();
    const stored = parseYaml(body.systemConfigYaml) as { compaction?: unknown };
    expect(stored.compaction).toBeUndefined();
    const policy = resolveCompactionPolicy({ agent: stored.compaction });
    expect(policy.mode).toBe("summarize");
    expect(policy.provenance.mode).toBe("default");
    expect(body.config.toolsBuiltin.map((tool) => tool.name)).toEqual(
      (defaults.tools?.builtin ?? []).map((tool) => tool.name),
    );
    expect(body.config.mcpServers).toEqual([]);

    // A later GET sees the same reset state (it was persisted, not just echoed).
    const got = (await (await alice.get(configUrl())).json()) as AgentConfigResponse;
    expect(got.config.systemPrompt).toBe(defaults.system_prompt);
    expect(got.config.name).toBe("Custom Name");
  });

  it("404 for a nonexistent agent (no initialization side effect)", async () => {
    const res = await world
      .client("alice")
      .post(`/api/projects/${projectId}/agents/ghost/config/reset`);
    expect(res.status).toBe(404);
  });

  it("404 for a non-member; the config is not modified", async () => {
    const before = (await (
      await world.client("alice").get(configUrl())
    ).json()) as AgentConfigResponse;
    // mallory is not in the Access roles: an outsider to every Project.
    const res = await world.client("mallory").post(`${configUrl()}/reset`);
    expect(res.status).toBe(404);
    const after = (await (
      await world.client("alice").get(configUrl())
    ).json()) as AgentConfigResponse;
    expect(after.systemConfigYaml).toBe(before.systemConfigYaml);
  });
});
