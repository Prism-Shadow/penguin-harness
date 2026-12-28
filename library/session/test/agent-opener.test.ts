import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  agentDir,
  agentStateDirFrom,
  agentsMdPathFrom,
  agentVaultPathFrom,
  compactionBegin,
  compactionEnd,
  isSessionMeta,
  sessionMeta,
  systemConfigPathFrom,
  tracesDirFrom,
  userText,
  workspacesDirFrom,
  type ProjectConfig,
  type SessionHookGrant,
} from "@prismshadow/penguin-core";
import { AgentNotFoundError, isAgentNotFoundError } from "../src/agent.js";
import { DirectoryAgentOpener } from "../src/plugin.js";

const anthropicConfig = (...modelIds: string[]): ProjectConfig => ({
  default_model: { provider: "anthropic", model_id: modelIds[0]! },
  models: modelIds.map((model_id) => ({
    provider: "anthropic",
    model_id,
    context_window: 128_000,
  })),
});

async function writePreparedAgent(dir: string, marker: string): Promise<void> {
  const cfgPath = systemConfigPathFrom(dir);
  await fs.mkdir(path.dirname(cfgPath), { recursive: true });
  await fs.writeFile(
    cfgPath,
    `system_prompt: "${marker}_PROMPT {{AGENTS_MD}} {{VAULT_KEYS}}"\ncompaction:\n  mode: discard\n`,
    "utf8",
  );
  await fs.writeFile(agentsMdPathFrom(dir), `${marker}_AGENTS_MD\n`, "utf8");
  await fs.writeFile(agentVaultPathFrom(dir), `${marker}_KEY = "v"\n`, "utf8");
}

async function writeClosedTrace(
  dir: string,
  sessionId: string,
  workspace: string,
  prompt: string,
): Promise<void> {
  const traceDay = path.join(tracesDirFrom(dir), "2026-12-18");
  await fs.mkdir(traceDay, { recursive: true });
  const records = [
    sessionMeta({
      session_id: sessionId,
      provider: "anthropic",
      model_id: "claude-sonnet-4-6",
      model_context_window: 128_000,
      system_prompt: prompt,
      agent_state: agentStateDirFrom(dir),
      workspace,
      source: "user",
    }),
    userText("hello"),
    compactionBegin({ reason: "manual", mode: "discard", context: 100, turns: 1 }),
    compactionEnd({ reason: "manual", mode: "discard", status: "completed" }),
  ];
  await fs.writeFile(
    path.join(traceDay, `${sessionId}_001.jsonl`),
    `${records.map((r) => JSON.stringify(r)).join("\n")}\n`,
    "utf8",
  );
}

describe("DirectoryAgentOpener", () => {
  let root: string;
  const opener = new DirectoryAgentOpener();

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-agent-opener-"));
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("uses the opened directory over identity across create, temp workspace, and closed-trace resume", async () => {
    const conventionalDir = agentDir(root, "p1", "a1");
    const selectedDir = path.join(root, "prepared", "selected-agent");
    await writePreparedAgent(conventionalDir, "CONVENTIONAL");
    await writePreparedAgent(selectedDir, "SELECTED");

    const ws = path.join(root, "ws-selected");
    await fs.mkdir(ws, { recursive: true });
    const sid = "session-2026-12-18-12-00-00-abcd1234";
    await writeClosedTrace(conventionalDir, sid, ws, "CONVENTIONAL_TRACE");
    await writeClosedTrace(selectedDir, sid, ws, "SELECTED_TRACE");

    const cfg = anthropicConfig("claude-sonnet-4-6");
    const bound = await opener.openExisting(selectedDir, {
      projectConfig: async () => cfg,
      identity: { root, projectId: "p1", agentId: "a1" },
    });

    const created = await bound.createSession();
    try {
      expect(created.workspaceDir.startsWith(workspacesDirFrom(selectedDir))).toBe(true);
      expect(isSessionMeta(created.metaMessage)).toBe(true);
      if (isSessionMeta(created.metaMessage)) {
        expect(created.metaMessage.payload.agent_state).toBe(agentStateDirFrom(selectedDir));
        expect(created.metaMessage.payload.system_prompt).toContain("SELECTED_PROMPT");
        expect(created.metaMessage.payload.system_prompt).toContain("SELECTED_AGENTS_MD");
        expect(created.metaMessage.payload.system_prompt).toContain("SELECTED_KEY");
        expect(created.metaMessage.payload.system_prompt).not.toContain("CONVENTIONAL");
      }
    } finally {
      await created.dispose?.();
    }

    const resumed = await bound.resumeSession({ sessionId: sid });
    try {
      expect(resumed.sessionId).toBe(sid);
      expect(resumed.workspaceDir).toBe(ws);
      expect(isSessionMeta(resumed.metaMessage)).toBe(true);
      if (isSessionMeta(resumed.metaMessage)) {
        expect(resumed.metaMessage.payload.agent_state).toBe(agentStateDirFrom(selectedDir));
        expect(resumed.metaMessage.payload.system_prompt).toContain("SELECTED_PROMPT");
        expect(resumed.metaMessage.payload.system_prompt).toContain("SELECTED_AGENTS_MD");
        expect(resumed.metaMessage.payload.system_prompt).not.toContain("CONVENTIONAL");
      }
    } finally {
      await resumed.dispose?.();
    }
  });

  it("keeps concurrent createSession config choices isolated and refreshes config on switch", async () => {
    const dir = path.join(root, "concurrent-agent");
    await writePreparedAgent(dir, "CONCURRENT");
    const ws = path.join(root, "ws-concurrent");
    await fs.mkdir(ws, { recursive: true });

    let reads = 0;
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((r) => {
      releaseFirst = r;
    });

    const agent = await opener.openExisting(dir, {
      projectConfig: async () => {
        reads += 1;
        if (reads === 1) {
          await firstGate;
          return anthropicConfig("claude-sonnet-4-6");
        }
        if (reads === 2) {
          releaseFirst();
          return anthropicConfig("claude-haiku-4-5");
        }
        return anthropicConfig("claude-opus-4-6");
      },
    });

    expect(reads).toBe(0);
    const [first, second] = await Promise.all([
      agent.createSession({ workspaceDir: ws }),
      agent.createSession({ workspaceDir: ws }),
    ]);
    try {
      expect(reads).toBe(2);
      expect(first.modelId).toBe("claude-sonnet-4-6");
      expect(second.modelId).toBe("claude-haiku-4-5");

      await expect(
        first.validateSwitchTarget?.({ provider: "anthropic", modelId: "claude-opus-4-6" }),
      ).resolves.toBeUndefined();
      expect(reads).toBe(3);
    } finally {
      await first.dispose?.();
      await second.dispose?.();
    }
  });

  it("runs the session event hooks its host authorizes, on create and on resume", async () => {
    const dir = path.join(root, "hooked-agent");
    await writePreparedAgent(dir, "HOOKED");
    const ws = path.join(root, "ws-hooked");
    const script = path.join(ws, "prepare.mjs");
    await fs.mkdir(path.join(ws, ".codex"), { recursive: true });
    await fs.writeFile(
      script,
      'process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "ContextPrepare", additionalContext: "HOOK_CONTEXT" } }));\n',
      "utf8",
    );
    await fs.writeFile(
      path.join(ws, ".codex", "hooks.json"),
      JSON.stringify({
        hooks: {
          ContextPrepare: [
            { hooks: [{ type: "command", command: `"${process.execPath}" "${script}"` }] },
          ],
        },
      }),
      "utf8",
    );
    const sid = "session-2026-12-18-12-00-00-abcd5678";
    await writeClosedTrace(dir, sid, ws, "OLD_PROMPT");

    const grants: SessionHookGrant[] = [];
    let allow = true;
    const agent = await opener.openExisting(dir, {
      projectConfig: async () => anthropicConfig("claude-sonnet-4-6"),
      identity: { projectId: "p1", agentId: "a1" },
      assembly: {
        sessionEvents: ({ source }) =>
          source === "user"
            ? {
                identity: "host",
                authorize: (grant) => {
                  grants.push(grant);
                  return allow;
                },
              }
            : undefined,
      },
    });
    const promptOf = async (open: () => ReturnType<typeof agent.createSession>) => {
      const session = await open();
      try {
        return isSessionMeta(session.metaMessage) ? session.metaMessage.payload.system_prompt : "";
      } finally {
        await session.dispose?.();
      }
    };

    expect(await promptOf(() => agent.createSession({ workspaceDir: ws }))).toContain(
      "HOOK_CONTEXT",
    );
    expect(grants[0]).toMatchObject({ identity: "host", projectId: "p1", agentId: "a1" });
    expect(await promptOf(() => agent.resumeSession({ sessionId: sid }))).toContain("HOOK_CONTEXT");

    allow = false;
    expect(await promptOf(() => agent.createSession({ workspaceDir: ws }))).not.toContain(
      "HOOK_CONTEXT",
    );
    const seen = grants.length;
    allow = true;
    for (const opts of [{ sessionEvents: false as const }, { source: "schedule" as const }]) {
      expect(
        await promptOf(() => agent.createSession({ workspaceDir: ws, ...opts })),
      ).not.toContain("HOOK_CONTEXT");
    }
    expect(grants).toHaveLength(seen);
  });

  it("keeps missing directories absent and distinguishes malformed or directory configs", async () => {
    const missingDir = path.join(root, "ghost-agent");
    await expect(opener.openExisting(missingDir)).rejects.toBeInstanceOf(AgentNotFoundError);
    expect(fsSync.existsSync(missingDir)).toBe(false);

    const corruptDir = path.join(root, "corrupt-agent");
    await fs.mkdir(path.dirname(systemConfigPathFrom(corruptDir)), { recursive: true });
    await fs.writeFile(systemConfigPathFrom(corruptDir), "not_system_prompt: true\n", "utf8");

    const dirCfgAgent = path.join(root, "dir-cfg-agent");
    await fs.mkdir(systemConfigPathFrom(dirCfgAgent), { recursive: true });

    for (const target of ["   ", corruptDir, dirCfgAgent]) {
      const err = await opener.openExisting(target).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(Error);
      expect(isAgentNotFoundError(err)).toBe(false);
    }
  });
});
