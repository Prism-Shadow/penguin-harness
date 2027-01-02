/**
 * Behavior and security tests for Post-Deployment Evolution Freeze (PRFC-0033):
 * - Canonical SHA-256 manifest sealing, deterministic ordering, and fail-closed verification;
 * - Distinct named errors (missing seal, invalid seal, symlink forbidden, tampered surface,
 *   unconfined session refusal, write denied);
 * - Secret non-disclosure (.vault.toml plaintext never appears in seals, errors, or audit logs)
 *   and `allow_vault_updates` policy handling;
 * - Pre-IO ToolFs freeze guard wired into real write_file, edit_file, and read_file tools
 *   (blocking direct paths, leaf symlinks, dangling symlinks, and directory symlinks while
 *   keeping Writable Runtime Ephemera writable);
 * - End-to-end Agent.createSession fail-closed checks (unconfined refusal, tampering refusal,
 *   hook stripping, read-only/disabled memory prompt shaping, and worktree-memory-merge skip).
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AmspRecord } from "@prismshadow/amsp/records";
import {
  DEFAULT_AGENT_ID,
  DEFAULT_PROJECT_ID,
  EvolutionFreezeError,
  EvolutionFreezeInvalidSealError,
  EvolutionFreezeMissingSealError,
  EvolutionFreezeSymlinkError,
  EvolutionFreezeTamperedError,
  EvolutionFreezeUnconfinedSessionError,
  EvolutionFreezeWriteDeniedError,
  FROZEN_READ_ONLY_PROMPT_NOTICE,
  agentAppDir,
  agentStateDir,
  agentsMdPath,
  agentVaultPath,
  Agent,
  agentDir,
  agentStateDirFrom,
  compareCodePoints,
  createAgent,
  loadProjectConfig,
  readExistingAgentDirState,
  createEditFileTool,
  createFreezeGuardedToolFs,
  createReadFileTool,
  createWriteFileTool,
  EDIT_FILE_NAME,
  evolutionFreezeAuditPath,
  computeFrozenSurfaceManifest,
  evolutionFreezeRegistryPath,
  evolutionFreezeSealPath,
  hasEvolutionFreezeSeal,
  readEvolutionFreezeCommitment,
  freezeAgentEvolution,
  hooksDir,
  localFsPort,
  memoryDir,
  mergeWorktreeMemory,
  READ_FILE_NAME,
  readEvolutionFreezeAudit,
  readEvolutionFreezeSeal,
  scratchpadDir,
  skillsDir,
  tracesDir,
  unfreezeAgentEvolution,
  userText,
  verifyAgentEvolutionFreeze,
  WRITE_FILE_NAME,
  type BuiltinTool,
  type SpawnConfiner,
  type ToolDefinitionConfig,
  type ToolFs,
} from "../src/index.js";
import type { ToolResult } from "../src/environment/tools/types.js";
import { stubProviderKeys } from "./provider-keys.js";
import { seedProject } from "./seeded-project.js";

/**
 * Scripted provider stream for end-to-end Session.run / resumeSession tests: when `replies` is
 * set, every GenerativeModel captures the actual wire-level `system_prompt` and `messages` passed
 * to the provider client and answers with the next scripted text reply. Transparent when `replies`
 * is null, so all other tests in this file run unchanged.
 */
const scriptedProvider = vi.hoisted(() => {
  const state = {
    replies: null as string[] | null,
    requests: [] as Array<{ systemPrompt: string; messages: unknown[] }>,
  };
  const install = (model: unknown): void => {
    const client = (model as { client: { _client: { _streamingResponseInternal: unknown } } })
      .client._client;
    client._streamingResponseInternal = async function* (options: {
      messages: unknown[];
      config?: { system_prompt?: string };
    }) {
      if (typeof options.config?.system_prompt !== "string") {
        throw new Error(
          `Expected wire-level options.config.system_prompt, got keys: ${Object.keys(options).join(",")}`,
        );
      }
      state.requests.push({
        systemPrompt: options.config.system_prompt,
        messages: JSON.parse(JSON.stringify(options.messages)) as unknown[],
      });
      const text = state.replies?.shift() ?? "(unexpected scripted request)";
      const textBucket = (n: number) => ({ text: n, image: 0, video: 0, audio: 0, tool: 0 });
      const usage = (prompt: number | null, response: number | null) => ({
        cached_tokens: prompt === null ? null : textBucket(0),
        prompt_tokens: prompt === null ? null : textBucket(prompt),
        thoughts_tokens: null,
        response_tokens: response === null ? null : textBucket(response),
      });
      yield {
        role: "assistant",
        event_type: "stop",
        content_items: [],
        usage_metadata: usage(10, null),
        finish_reason: null,
      };
      yield {
        role: "assistant",
        event_type: "delta",
        content_items: [{ type: "text.delta", text }],
        usage_metadata: null,
        finish_reason: null,
      };
      yield {
        role: "assistant",
        event_type: "stop",
        content_items: [],
        usage_metadata: usage(null, 1),
        finish_reason: "stop",
      };
    };
  };
  return { state, install };
});

vi.mock("../src/llm/index.js", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../src/llm/index.js")>();
  class ScriptedGenerativeModel extends mod.GenerativeModel {
    constructor(config: ConstructorParameters<typeof mod.GenerativeModel>[0]) {
      super(config);
      if (scriptedProvider.state.replies !== null) {
        scriptedProvider.install(this);
      }
    }
  }
  return { ...mod, GenerativeModel: ScriptedGenerativeModel };
});

let tmpRoot: string;
let prevHome: string | undefined;
let restoreKeys: () => void;

const coords = () => ({
  root: tmpRoot,
  projectId: DEFAULT_PROJECT_ID,
  agentId: DEFAULT_AGENT_ID,
});

function toolDef(name: string, permission: "r" | "rw"): ToolDefinitionConfig {
  return { name, description: "test", permission };
}

async function runTool(
  tool: BuiltinTool,
  args: Record<string, unknown>,
  workspaceDir: string,
  toolFs: ToolFs,
): Promise<{ result: ToolResult | void; text: string }> {
  const gen = tool.execute(args, { workspaceDir, toolCallId: "freeze-call-1", fs: toolFs });
  const messages: AmspRecord[] = [];
  let result: ToolResult | void;
  for (;;) {
    const step = await gen.next();
    if (step.done) {
      result = step.value;
      break;
    }
    messages.push(step.value);
  }
  const text = messages.map((m) => (m.payload as { output?: string }).output ?? "").join("");
  return { result, text };
}

beforeEach(async () => {
  prevHome = process.env.PENGUIN_HOME;
  tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-evolution-freeze-"));
  process.env.PENGUIN_HOME = tmpRoot;
  restoreKeys = stubProviderKeys();
  await seedProject(tmpRoot);
});

afterEach(async () => {
  scriptedProvider.state.replies = null;
  scriptedProvider.state.requests.length = 0;
  if (prevHome === undefined) delete process.env.PENGUIN_HOME;
  else process.env.PENGUIN_HOME = prevHome;
  restoreKeys();
  await fs.rm(tmpRoot, { recursive: true, force: true });
});

describe("Evolution Freeze seal lifecycle & integrity verification", () => {
  it("freezes an Agent deterministically, verifies cleanly, and records audit events", async () => {
    await createAgent({ root: tmpRoot });
    const md = agentsMdPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    await fs.writeFile(md, "Approved production instructions v1.\n", "utf8");

    const seal = await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "REL-2026-12-24 production release",
      sourceSnapshotRef: "snap-001",
    });

    expect(seal.schema_version).toBe(1);
    expect(seal.project_id).toBe(DEFAULT_PROJECT_ID);
    expect(seal.agent_id).toBe(DEFAULT_AGENT_ID);
    expect(seal.frozen_by).toBe("alice@example.com");
    expect(seal.source_snapshot_ref).toBe("snap-001");
    expect(seal.policy).toEqual({
      memory_mode: "read_only",
      hooks_policy: "disabled",
      require_sandbox: true,
      allow_vault_updates: false,
    });
    expect(seal.entries.some((e) => e.path === "AGENTS.md")).toBe(true);
    expect(seal.entries.some((e) => e.path === "system_config.yaml")).toBe(true);

    const verified = await verifyAgentEvolutionFreeze(coords(), { recordAuditOk: true });
    expect(verified.frozen).toBe(true);
    if (verified.frozen) {
      expect(verified.seal.surface_root_digest).toBe(seal.surface_root_digest);
    }

    const audit = await readEvolutionFreezeAudit(coords());
    expect(audit.map((e) => e.event)).toEqual(["freeze", "verify_ok"]);
    expect(audit[0]?.actor).toBe("alice@example.com");
  });

  it("rejects non-human actors and empty reasons on freeze and unfreeze", async () => {
    await createAgent({ root: tmpRoot });
    for (const actor of ["", "   ", "agent", "api-token", "API_TOKEN", "runtime", "hook"]) {
      await expect(
        freezeAgentEvolution({ ...coords(), frozenBy: actor, reason: "test" }),
      ).rejects.toThrow(EvolutionFreezeError);
    }
    await expect(
      freezeAgentEvolution({ ...coords(), frozenBy: "alice@example.com", reason: "   " }),
    ).rejects.toThrow(EvolutionFreezeError);

    await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "approved",
    });
    await expect(
      unfreezeAgentEvolution({ ...coords(), unfrozenBy: "api-token", reason: "bypass" }),
    ).rejects.toThrow(EvolutionFreezeError);
    await expect(
      unfreezeAgentEvolution({ ...coords(), unfrozenBy: "alice@example.com", reason: "" }),
    ).rejects.toThrow(EvolutionFreezeError);
    // Seal must remain intact after failed unfreeze attempts.
    expect(await readEvolutionFreezeSeal(coords())).not.toBeNull();
  });

  it("rejects symlinks inside agent_state/ at freeze time", async () => {
    await createAgent({ root: tmpRoot });
    const outside = path.join(tmpRoot, "external-skill.md");
    await fs.writeFile(outside, "mutable external skill", "utf8");
    const linkPath = path.join(
      skillsDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
      "linked-skill.md",
    );
    await fs.symlink(outside, linkPath);

    await expect(
      freezeAgentEvolution({
        ...coords(),
        frozenBy: "alice@example.com",
        reason: "attempt freeze with symlink",
      }),
    ).rejects.toThrow(EvolutionFreezeSymlinkError);
  });

  it("detects added, modified, removed, and symlinked files under agent_state/ fail-closed", async () => {
    await createAgent({ root: tmpRoot });
    const state = agentStateDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    const skillFile = path.join(state, "skills", "approved.md");
    await fs.writeFile(skillFile, "# Approved\n", "utf8");

    await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "release",
    });

    // 1. Modify AGENTS.md
    await fs.writeFile(agentsMdPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID), "tampered");
    // 2. Add injected memory script
    const injected = path.join(
      memoryDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
      "user",
      "inject.py",
    );
    await fs.mkdir(path.dirname(injected), { recursive: true });
    await fs.writeFile(injected, "print('pwn')\n");
    // 3. Remove approved skill
    await fs.rm(skillFile);
    // 4. Plant symlink inside hooks/
    const hDir = hooksDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    await fs.mkdir(hDir, { recursive: true });
    await fs.symlink(tmpRoot, path.join(hDir, "escape-link"));

    let caught: unknown;
    try {
      await verifyAgentEvolutionFreeze(coords());
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(EvolutionFreezeTamperedError);
    const err = caught as EvolutionFreezeTamperedError;
    expect(err.drift.modified).toEqual(["AGENTS.md"]);
    expect(err.drift.added).toEqual(["memory/user/inject.py"]);
    expect(err.drift.removed).toEqual(["skills/approved.md"]);
    expect(err.drift.symlinks).toEqual(["hooks/escape-link"]);

    const audit = await readEvolutionFreezeAudit(coords());
    expect(audit[audit.length - 1]?.event).toBe("verify_failed");
  });

  it("distinguishes missing seal from invalid/corrupt/mismatched/symlinked seals", async () => {
    await createAgent({ root: tmpRoot });

    // Unfrozen without requireFrozen -> { frozen: false }
    expect(await verifyAgentEvolutionFreeze(coords())).toEqual({ frozen: false });
    // Unfrozen with requireFrozen -> EvolutionFreezeMissingSealError
    await expect(verifyAgentEvolutionFreeze(coords(), { requireFrozen: true })).rejects.toThrow(
      EvolutionFreezeMissingSealError,
    );

    const sealFile = evolutionFreezeSealPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);

    // Malformed JSON -> EvolutionFreezeInvalidSealError
    await fs.writeFile(sealFile, "{ not valid json", "utf8");
    await expect(verifyAgentEvolutionFreeze(coords())).rejects.toThrow(
      EvolutionFreezeInvalidSealError,
    );

    // Identity mismatch (seal copied from another agent)
    await fs.rm(sealFile);
    const seal = await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "rel",
    });
    const wrongAgent = { ...seal, agent_id: "other_agent" };
    await fs.writeFile(sealFile, JSON.stringify(wrongAgent), "utf8");
    await expect(verifyAgentEvolutionFreeze(coords())).rejects.toThrow(
      EvolutionFreezeInvalidSealError,
    );

    // Tampered surface_root_digest
    const badDigest = { ...seal, surface_root_digest: "0".repeat(64) };
    await fs.writeFile(sealFile, JSON.stringify(badDigest), "utf8");
    await expect(verifyAgentEvolutionFreeze(coords())).rejects.toThrow(
      EvolutionFreezeInvalidSealError,
    );

    // Symlinked seal file
    const externalSeal = path.join(tmpRoot, "external-seal.json");
    await fs.writeFile(externalSeal, JSON.stringify(seal), "utf8");
    await fs.rm(sealFile);
    await fs.symlink(externalSeal, sealFile);
    await expect(verifyAgentEvolutionFreeze(coords())).rejects.toThrow(
      EvolutionFreezeInvalidSealError,
    );
  });

  it("never leaks .vault.toml plaintext and honors allow_vault_updates", async () => {
    await createAgent({ root: tmpRoot });
    const vaultFile = agentVaultPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    const secretValue = "SUPER_SECRET_ENTERPRISE_TOKEN_987654321";
    await fs.writeFile(vaultFile, `API_SECRET = "${secretValue}"\n`, { mode: 0o600 });

    // Strict mode (allow_vault_updates: false) detects vault edits without exposing plaintext.
    const seal = await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "strict vault seal",
    });
    expect(JSON.stringify(seal)).not.toContain(secretValue);

    await fs.writeFile(vaultFile, `API_SECRET = "ROTATED_SECRET_XYZ"\n`, { mode: 0o600 });
    let errMsg = "";
    try {
      await verifyAgentEvolutionFreeze(coords());
    } catch (err) {
      expect(err).toBeInstanceOf(EvolutionFreezeTamperedError);
      errMsg = (err as Error).message;
    }
    expect(errMsg).toContain(".vault.toml");
    expect(errMsg).not.toContain(secretValue);
    expect(errMsg).not.toContain("ROTATED_SECRET_XYZ");
    const auditRaw = await fs.readFile(
      evolutionFreezeAuditPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
      "utf8",
    );
    expect(auditRaw).not.toContain(secretValue);
    expect(auditRaw).not.toContain("ROTATED_SECRET_XYZ");

    // Unfreeze, then re-freeze with allow_vault_updates: true.
    await unfreezeAgentEvolution({
      ...coords(),
      unfrozenBy: "alice@example.com",
      reason: "switch to rotatable vault policy",
    });
    await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "allow vault rotation",
      policy: { allow_vault_updates: true },
    });
    await fs.writeFile(vaultFile, `API_SECRET = "ROTATED_AGAIN_999"\n`, { mode: 0o600 });
    const verified = await verifyAgentEvolutionFreeze(coords());
    expect(verified.frozen).toBe(true);
  });

  it("records unfreeze audit entry before removing the seal and restores Mutable state", async () => {
    await createAgent({ root: tmpRoot });
    const seal = await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "initial freeze",
    });
    const { previousSeal } = await unfreezeAgentEvolution({
      ...coords(),
      unfrozenBy: "bob@example.com",
      reason: "scheduled v2 promotion",
    });
    expect(previousSeal?.surface_root_digest).toBe(seal.surface_root_digest);
    expect(await verifyAgentEvolutionFreeze(coords())).toEqual({ frozen: false });

    const audit = await readEvolutionFreezeAudit(coords());
    expect(audit.map((e) => e.event)).toEqual(["freeze", "unfreeze"]);
    expect(audit[1]?.actor).toBe("bob@example.com");
    expect(audit[1]?.detail?.["reason"]).toBe("scheduled v2 promotion");
  });
});

describe("Pre-IO ToolFs Evolution Freeze guard with file tools", () => {
  it("blocks direct, leaf-symlink, dangling-symlink, and dir-symlink writes while permitting reads and ephemera", async () => {
    await createAgent({ root: tmpRoot });
    const md = agentsMdPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    await fs.writeFile(md, "IMMUTABLE PROMPT\n", "utf8");
    await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "freeze before tool test",
    });

    const ws = path.join(tmpRoot, "workspace");
    await fs.mkdir(ws, { recursive: true });
    const state = agentStateDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    const sealFile = evolutionFreezeSealPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    const auditFile = evolutionFreezeAuditPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);

    const denied: EvolutionFreezeWriteDeniedError[] = [];
    const guardedFs = createFreezeGuardedToolFs(localFsPort, {
      ...coords(),
      onWriteDenied: (err) => denied.push(err),
    });
    const writeTool = createWriteFileTool(toolDef(WRITE_FILE_NAME, "rw"));
    const editTool = createEditFileTool(toolDef(EDIT_FILE_NAME, "rw"));
    const readTool = createReadFileTool(toolDef(READ_FILE_NAME, "r"));

    // 1. Reading agent_state/AGENTS.md stays allowed.
    const readRes = await runTool(readTool, { file_path: md }, ws, guardedFs);
    expect(readRes.result?.status).toBeUndefined();
    expect(readRes.text).toContain("IMMUTABLE PROMPT");

    // 2. Direct write_file and edit_file into agent_state/, seal, and audit log are refused.
    for (const target of [
      md,
      path.join(state, "skills", "injected", "SKILL.md"),
      sealFile,
      auditFile,
    ]) {
      const res = await runTool(
        writeTool,
        { file_path: target, content: "hijacked" },
        ws,
        guardedFs,
      );
      expect(res.result?.status).toBe("fatal");
      expect(res.text).toContain("evolution_frozen");
    }

    const editRes = await runTool(
      editTool,
      { file_path: md, old_string: "IMMUTABLE", new_string: "MUTATED" },
      ws,
      guardedFs,
    );
    expect(editRes.result?.status).toBe("fatal");
    expect(editRes.text).toContain("evolution_frozen");

    // 3. Leaf symlink inside workspace pointing to AGENTS.md -> blocked.
    const leafLink = path.join(ws, "innocent.md");
    await fs.symlink(md, leafLink);
    const leafRes = await runTool(
      writeTool,
      { file_path: "innocent.md", content: "via leaf link" },
      ws,
      guardedFs,
    );
    expect(leafRes.result?.status).toBe("fatal");
    expect(leafRes.text).toContain("evolution_frozen");

    // 4. Dangling symlink inside workspace pointing to a non-existent file inside agent_state/ -> blocked.
    const danglingLink = path.join(ws, "dangling.md");
    await fs.symlink(path.join(state, "skills", "new-dir", "injected.md"), danglingLink);
    const danglingRes = await runTool(
      writeTool,
      { file_path: "dangling.md", content: "via dangling link" },
      ws,
      guardedFs,
    );
    expect(danglingRes.result?.status).toBe("fatal");
    expect(danglingRes.text).toContain("evolution_frozen");

    // 5. Directory symlink inside workspace pointing to agent_state/ -> blocked even for nested new paths.
    const dirLink = path.join(ws, "escape-dir");
    await fs.symlink(state, dirLink);
    const dirLinkRes = await runTool(
      writeTool,
      { file_path: "escape-dir/memory/user/poison.md", content: "via dir link" },
      ws,
      guardedFs,
    );
    expect(dirLinkRes.result?.status).toBe("fatal");
    expect(dirLinkRes.text).toContain("evolution_frozen");

    // Verify zero tampering occurred on disk.
    expect(await fs.readFile(md, "utf8")).toBe("IMMUTABLE PROMPT\n");
    expect(denied.length).toBeGreaterThanOrEqual(8);
    expect((await verifyAgentEvolutionFreeze(coords())).frozen).toBe(true);

    // 6. Writable Runtime Ephemera remain writable!
    const ephemeraTargets = [
      path.join(ws, "output.txt"),
      path.join(scratchpadDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID), "s1", "notes.md"),
      path.join(tracesDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID), "trace-test.txt"),
      path.join(
        agentAppDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
        "data",
        "wb1",
        "state.json",
      ),
    ];
    for (const allowed of ephemeraTargets) {
      const ok = await runTool(
        writeTool,
        { file_path: allowed, content: "allowed runtime write\n" },
        ws,
        guardedFs,
      );
      expect(ok.result?.status).toBeUndefined();
      expect(await fs.readFile(allowed, "utf8")).toBe("allowed runtime write\n");
    }
  });
});

describe("Agent Session & worktree memory integration under Evolution Freeze", () => {
  it("refuses unconfined createSession on a frozen Agent and fails closed on tampering", async () => {
    const agent = await createAgent({ root: tmpRoot });
    const ws = path.join(tmpRoot, "ws-unconfined");
    await fs.mkdir(ws, { recursive: true });

    await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "prod deploy",
    });

    // No confineSpawn -> must fail closed with EvolutionFreezeUnconfinedSessionError.
    await expect(agent.createSession({ workspaceDir: ws })).rejects.toThrow(
      EvolutionFreezeUnconfinedSessionError,
    );
    const auditAfterUnconfined = await readEvolutionFreezeAudit(coords());
    expect(auditAfterUnconfined.some((e) => e.event === "unconfined_refused")).toBe(true);

    // Mutating argv/env via confineSpawn WITHOUT explicit host confirmation of credential
    // isolation MUST still be rejected fail-closed (PRFC-0033 Layer 4).
    const mockConfiner: SpawnConfiner = (argv) => ({
      argv: ["/usr/bin/env", ...argv],
      env: { PENGUIN_MOCK_SANDBOX: "1" },
    });
    const unconfirmedAgent = await createAgent({
      root: tmpRoot,
      confineSpawn: () => mockConfiner,
    });
    await expect(unconfirmedAgent.createSession({ workspaceDir: ws })).rejects.toThrow(
      EvolutionFreezeUnconfinedSessionError,
    );

    // Host reports sandbox write confinement but CANNOT confirm control-credential isolation
    // (e.g., sandbox-dsh lacking mask-paths) -> MUST be rejected fail-closed.
    const noCredIsoAgent = await createAgent({
      root: tmpRoot,
      confineSpawn: () => mockConfiner,
      confirmFreezeConfinement: () => ({
        sandboxConfined: true,
        controlCredentialsIsolated: false,
      }),
    });
    await expect(noCredIsoAgent.createSession({ workspaceDir: ws })).rejects.toThrow(
      EvolutionFreezeUnconfinedSessionError,
    );

    // Explicit host confirmation WITHOUT an attached spawn confiner -> also rejected.
    const noConfinerAgent = await createAgent({
      root: tmpRoot,
      confirmFreezeConfinement: () => ({
        sandboxConfined: true,
        controlCredentialsIsolated: true,
      }),
    });
    await expect(noConfinerAgent.createSession({ workspaceDir: ws })).rejects.toThrow(
      EvolutionFreezeUnconfinedSessionError,
    );

    // Tampered AGENTS.md -> rejected BEFORE opening session even with confirmed isolation.
    const confinedAgent = await createAgent({
      root: tmpRoot,
      confineSpawn: () => mockConfiner,
      confirmFreezeConfinement: () => ({
        sandboxConfined: true,
        controlCredentialsIsolated: true,
      }),
    });
    await fs.writeFile(agentsMdPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID), "drifted\n");
    await expect(confinedAgent.createSession({ workspaceDir: ws })).rejects.toThrow(
      EvolutionFreezeTamperedError,
    );
  });

  it("opens a confined Session on a frozen Agent with read-only or disabled memory, hook suppression, and worktree merge skip", async () => {
    await createAgent({ root: tmpRoot });
    const ws = path.join(tmpRoot, "ws-confined");
    await fs.mkdir(ws, { recursive: true });

    // Seed user MEMORY.md so we can distinguish read_only vs disabled memory modes.
    const userMemoryIndex = path.join(
      memoryDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
      "user",
      "MEMORY.md",
    );
    await fs.mkdir(path.dirname(userMemoryIndex), { recursive: true });
    await fs.writeFile(
      userMemoryIndex,
      "- [compliance.md](compliance.md) — Approved policy\n",
      "utf8",
    );

    // Seed an installed hook package so we can verify hooks_policy: "disabled" strips it.
    const hookPkgDir = path.join(
      hooksDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
      "demo-hook",
    );
    await fs.mkdir(hookPkgDir, { recursive: true });
    await fs.writeFile(
      path.join(hookPkgDir, "hooks.json"),
      JSON.stringify({ name: "demo-hook", stop: [{ command: "echo hi" }] }),
      "utf8",
    );

    const mockConfiner: SpawnConfiner = (argv) => ({
      argv: ["/usr/bin/env", ...argv],
      env: { PENGUIN_MOCK_SANDBOX: "1" },
    });

    // 1. memory_mode: "read_only" keeps MEMORY.md readable and injects the Evolution Freeze notice.
    await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "prod deploy read-only memory",
      policy: { memory_mode: "read_only", hooks_policy: "disabled" },
    });
    const seenLifecycles: Array<"start" | "resume"> = [];
    const confinedAgent = await createAgent({
      root: tmpRoot,
      confineSpawn: () => mockConfiner,
      confirmFreezeConfinement: (ctx) => {
        seenLifecycles.push(ctx.lifecycle);
        return {
          sandboxConfined: true,
          controlCredentialsIsolated: true,
        };
      },
    });
    const readOnlySession = await confinedAgent.createSession({ workspaceDir: ws });
    expect(readOnlySession.sessionId).toMatch(/^session-/);
    const readOnlyPrompt = (readOnlySession.metaMessage.payload as { system_prompt: string })
      .system_prompt;
    expect(readOnlyPrompt).toContain(FROZEN_READ_ONLY_PROMPT_NOTICE);
    expect(readOnlyPrompt).toContain("compliance.md");
    expect(readOnlyPrompt).not.toContain("**Save**");
    expect(readOnlyPrompt).not.toContain("delete memories");
    expect(readOnlyPrompt).not.toContain("Before saving");
    expect(readOnlyPrompt).not.toContain("when unsure, write here");

    // 2. Worktree memory auto-merge skips frozen Agents cleanly and preserves seal integrity.
    const merged = await mergeWorktreeMemory(tmpRoot);
    expect(merged).toBe(0);
    expect((await verifyAgentEvolutionFreeze(coords())).frozen).toBe(true);

    // 3. memory_mode: "disabled" omits MEMORY.md from the assembled system prompt.
    await unfreezeAgentEvolution({
      ...coords(),
      unfrozenBy: "alice@example.com",
      reason: "switch to stateless disabled memory mode",
    });
    await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "prod deploy disabled memory",
      policy: { memory_mode: "disabled", hooks_policy: "disabled" },
    });
    const disabledMemSession = await confinedAgent.createSession({ workspaceDir: ws });
    const disabledMemPrompt = (disabledMemSession.metaMessage.payload as { system_prompt: string })
      .system_prompt;
    expect(disabledMemPrompt).toContain(FROZEN_READ_ONLY_PROMPT_NOTICE);
    expect(disabledMemPrompt).not.toContain("compliance.md");
    expect(seenLifecycles).toEqual(["start", "start"]);
  });
  it("enforces explicit host control-credential isolation confirmation on both start and resume paths (positive and negative)", async () => {
    const mockConfiner: SpawnConfiner = (argv) => ({
      argv: ["/usr/bin/env", ...argv],
      env: { PENGUIN_MOCK_SANDBOX: "1" },
    });
    const ws = path.join(tmpRoot, "ws-resume-isolation");
    await fs.mkdir(ws, { recursive: true });

    // Create an initial Session while mutable and persist its Trace so resumeSession can load it.
    const mutableAgent = await createAgent({ root: tmpRoot });
    const initialSession = await mutableAgent.createSession({ workspaceDir: ws });
    const traceDayDir = path.join(
      tracesDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
      "2026-12-28",
    );
    await fs.mkdir(traceDayDir, { recursive: true });
    await fs.writeFile(
      path.join(traceDayDir, `${initialSession.sessionId}_001.jsonl`),
      `${JSON.stringify(initialSession.metaMessage)}\n`,
      "utf8",
    );

    await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "verify start and resume host credential isolation",
    });

    // 1. Start path (negative): argv/env modified by confineSpawn, but host does not confirm credential isolation.
    const startUnconfirmed = await createAgent({
      root: tmpRoot,
      confineSpawn: () => mockConfiner,
      confirmFreezeConfinement: () => ({
        sandboxConfined: true,
        controlCredentialsIsolated: false,
      }),
    });
    await expect(startUnconfirmed.createSession({ workspaceDir: ws })).rejects.toThrow(
      EvolutionFreezeUnconfinedSessionError,
    );

    // 2. Start path (positive): host confirms both OS confinement and credential isolation.
    const observedStart: string[] = [];
    const startConfirmed = await createAgent({
      root: tmpRoot,
      confineSpawn: () => mockConfiner,
      confirmFreezeConfinement: (ctx) => {
        observedStart.push(ctx.lifecycle);
        return { sandboxConfined: true, controlCredentialsIsolated: true };
      },
    });
    const started = await startConfirmed.createSession({ workspaceDir: ws });
    expect(started.sessionId).toMatch(/^session-/);
    expect(observedStart).toEqual(["start"]);

    // 3. Resume path (negative): confineSpawn mutates argv/env, but confirmation is missing or denies credential isolation.
    const resumeMissingConfirm = await createAgent({
      root: tmpRoot,
      confineSpawn: () => mockConfiner,
    });
    await expect(
      resumeMissingConfirm.resumeSession({ sessionId: initialSession.sessionId }),
    ).rejects.toThrow(EvolutionFreezeUnconfinedSessionError);

    const resumeNoCredIso = await createAgent({
      root: tmpRoot,
      confineSpawn: () => mockConfiner,
      confirmFreezeConfinement: () => ({
        sandboxConfined: true,
        controlCredentialsIsolated: false,
      }),
    });
    await expect(
      resumeNoCredIso.resumeSession({ sessionId: initialSession.sessionId }),
    ).rejects.toThrow(EvolutionFreezeUnconfinedSessionError);

    const auditAfterResumeRefuse = await readEvolutionFreezeAudit(coords());
    expect(
      auditAfterResumeRefuse.some(
        (e) => e.event === "unconfined_refused" && e.detail?.["lifecycle"] === "resume",
      ),
    ).toBe(true);

    // 4. Resume path (positive): host explicitly confirms both OS confinement and control-credential isolation.
    const observedResume: string[] = [];
    const resumeConfirmed = await createAgent({
      root: tmpRoot,
      confineSpawn: () => mockConfiner,
      confirmFreezeConfinement: (ctx) => {
        observedResume.push(ctx.lifecycle);
        return { sandboxConfined: true, controlCredentialsIsolated: true };
      },
    });
    const resumed = await resumeConfirmed.resumeSession({
      sessionId: initialSession.sessionId,
    });
    expect(resumed.sessionId).toBe(initialSession.sessionId);
    expect(observedResume).toEqual(["resume"]);
  });
});

describe("Policy commitment drift detection with unchanged files (PRFC-0033)", () => {
  it("refuses execution when agent_state/ files are unchanged but seal memory_mode or hooks_policy differs from registry", async () => {
    await createAgent({ root: tmpRoot });

    const seal = await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "strict disabled policy",
      policy: { memory_mode: "disabled", hooks_policy: "disabled" },
    });

    const commitment = await readEvolutionFreezeCommitment(coords());
    expect(commitment?.policy).toEqual(seal.policy);
    expect(commitment?.policy_digest).toMatch(/^[0-9a-f]{64}$/);
    expect((await verifyAgentEvolutionFreeze(coords())).frozen).toBe(true);

    const sealFile = evolutionFreezeSealPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    const originalRaw = await fs.readFile(sealFile, "utf8");

    // 1. Files untouched (surface_root_digest still matches), but memory_mode changed disabled -> read_only
    const alteredMemory = JSON.parse(originalRaw) as Record<string, unknown>;
    (alteredMemory["policy"] as Record<string, unknown>)["memory_mode"] = "read_only";
    await fs.writeFile(sealFile, `${JSON.stringify(alteredMemory, null, 2)}\n`, "utf8");
    await expect(verifyAgentEvolutionFreeze(coords())).rejects.toThrow(
      EvolutionFreezeInvalidSealError,
    );

    // 2. Files untouched, hooks_policy changed disabled -> read_only_verified
    const alteredHooks = JSON.parse(originalRaw) as Record<string, unknown>;
    (alteredHooks["policy"] as Record<string, unknown>)["hooks_policy"] = "read_only_verified";
    await fs.writeFile(sealFile, `${JSON.stringify(alteredHooks, null, 2)}\n`, "utf8");
    await expect(verifyAgentEvolutionFreeze(coords())).rejects.toThrow(
      EvolutionFreezeInvalidSealError,
    );

    const audit = await readEvolutionFreezeAudit(coords());
    expect(audit.filter((e) => e.event === "verify_failed").length).toBeGreaterThanOrEqual(2);
  });
});

describe("Durable freeze commitment and restart determination (PRFC-0033)", () => {
  it("handles the three restart scenarios: never frozen, frozen with missing seal, and authorized unfreeze", async () => {
    await createAgent({ root: tmpRoot });

    // Scenario 1: Never frozen -> Mutable across restarts
    expect(await readEvolutionFreezeCommitment(coords())).toBeNull();
    expect(await verifyAgentEvolutionFreeze(coords())).toEqual({ frozen: false });
    expect(await hasEvolutionFreezeSeal(coords())).toBe(false);

    // Freeze the Agent -> writes seal, audit log, and Project-level registry commitment
    const seal = await freezeAgentEvolution({
      ...coords(),
      frozenBy: "admin@example.com",
      reason: "Production release v2.0",
    });
    const commitment = await readEvolutionFreezeCommitment(coords());
    expect(commitment?.frozen).toBe(true);
    expect(commitment?.surface_root_digest).toBe(seal.surface_root_digest);

    // Scenario 2: Frozen, then seal deleted before restart (WITHOUT requireFrozen policy flag)
    const sealFile = evolutionFreezeSealPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    await fs.rm(sealFile);
    await expect(verifyAgentEvolutionFreeze(coords())).rejects.toBeInstanceOf(
      EvolutionFreezeMissingSealError,
    );
    expect(await hasEvolutionFreezeSeal(coords())).toBe(true);

    // Even if evolution_freeze_audit.jsonl is ALSO deleted, the Project-level registry still fails closed
    const auditFile = evolutionFreezeAuditPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    await fs.rm(auditFile);
    await expect(verifyAgentEvolutionFreeze(coords())).rejects.toBeInstanceOf(
      EvolutionFreezeMissingSealError,
    );

    // Audited incident recovery unfreeze clears the durable commitment
    const recovered = await unfreezeAgentEvolution({
      ...coords(),
      unfrozenBy: "admin@example.com",
      reason: "Incident INC-42: recover lost seal after disk fault",
      allowMissingSealRecovery: true,
    });
    expect(recovered.previousSeal).toBeNull();
    expect(await readEvolutionFreezeCommitment(coords())).toBeNull();
    expect(await verifyAgentEvolutionFreeze(coords())).toEqual({ frozen: false });

    // Scenario 3: Standard freeze -> authorized unfreeze -> Mutable when host policy off, blocked when on
    await freezeAgentEvolution({
      ...coords(),
      frozenBy: "admin@example.com",
      reason: "Re-freeze v2.1",
    });
    await unfreezeAgentEvolution({
      ...coords(),
      unfrozenBy: "admin@example.com",
      reason: "CHG-2026-042: scheduled maintenance",
    });
    expect(await readEvolutionFreezeCommitment(coords())).toBeNull();
    expect(await hasEvolutionFreezeSeal(coords())).toBe(false);
    expect(await verifyAgentEvolutionFreeze(coords())).toEqual({ frozen: false });
    await expect(
      verifyAgentEvolutionFreeze(coords(), { requireFrozen: true }),
    ).rejects.toBeInstanceOf(EvolutionFreezeMissingSealError);
  });

  it("fails closed on forged seal digest mismatch against registry, unclosed freeze audit log, and guarded registry writes", async () => {
    await createAgent({ root: tmpRoot });
    const originalSeal = await freezeAgentEvolution({
      ...coords(),
      frozenBy: "admin@example.com",
      reason: "Lock release v3.0",
    });

    // Attacker modifies agent_state/ and replaces evolution_freeze.json with a forged self-consistent seal
    const stateDir = agentStateDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    await fs.writeFile(path.join(stateDir, "AGENTS.md"), "# forged prompt\n", "utf8");
    const forgedManifest = await computeFrozenSurfaceManifest(stateDir);
    const forgedSeal = {
      ...originalSeal,
      surface_root_digest: forgedManifest.surfaceRootDigest,
      entries: forgedManifest.entries,
    };
    const sealFile = evolutionFreezeSealPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    await fs.writeFile(sealFile, `${JSON.stringify(forgedSeal, null, 2)}\n`, "utf8");
    await expect(verifyAgentEvolutionFreeze(coords())).rejects.toBeInstanceOf(
      EvolutionFreezeInvalidSealError,
    );

    // Defense-in-depth: deleting both registry and seal while audit log's latest transition is `freeze` still fails closed
    const regFile = evolutionFreezeRegistryPath(tmpRoot, DEFAULT_PROJECT_ID);
    await fs.rm(regFile);
    await fs.rm(sealFile);
    await expect(verifyAgentEvolutionFreeze(coords())).rejects.toBeInstanceOf(
      EvolutionFreezeMissingSealError,
    );

    // Layer 3 ToolFs guard blocks writes targeting evolution_freeze_registry.json
    const ws = path.join(tmpRoot, "workspace-reg-guard");
    await fs.mkdir(ws, { recursive: true });
    const guardedFs = createFreezeGuardedToolFs(localFsPort, coords());
    const writeTool = createWriteFileTool(toolDef(WRITE_FILE_NAME, "rw"));
    const res = await runTool(writeTool, { file_path: regFile, content: "{}" }, ws, guardedFs);
    expect(res.result?.status).toBe("fatal");
    expect(res.text).toContain("evolution_frozen");
  });

  it("serializes concurrent freezes and unfreezes on the same Project registry without losing entries", async () => {
    const agentIds = ["agent-1", "agent-2", "agent-3", "agent-4"];
    for (const agentId of agentIds) {
      await createAgent({ root: tmpRoot, projectId: DEFAULT_PROJECT_ID, agentId });
    }

    // 1. Concurrent freeze of 4 Agents in the same Project
    await Promise.all(
      agentIds.map((agentId) =>
        freezeAgentEvolution({
          root: tmpRoot,
          projectId: DEFAULT_PROJECT_ID,
          agentId,
          frozenBy: "alice@example.com",
          reason: `concurrent freeze ${agentId}`,
        }),
      ),
    );

    const regPath = evolutionFreezeRegistryPath(tmpRoot, DEFAULT_PROJECT_ID);
    const regAfterFreeze = JSON.parse(await fs.readFile(regPath, "utf8")) as {
      agents: Record<string, unknown>;
    };
    expect(Object.keys(regAfterFreeze.agents).sort()).toEqual(agentIds);
    for (const agentId of agentIds) {
      const status = await verifyAgentEvolutionFreeze({
        root: tmpRoot,
        projectId: DEFAULT_PROJECT_ID,
        agentId,
      });
      expect(status.frozen).toBe(true);
    }

    // 2. Concurrent unfreeze of all 4 Agents leaves 0 stale entries and zero MissingSealError
    await Promise.all(
      agentIds.map((agentId) =>
        unfreezeAgentEvolution({
          root: tmpRoot,
          projectId: DEFAULT_PROJECT_ID,
          agentId,
          unfrozenBy: "alice@example.com",
          reason: `concurrent unfreeze ${agentId}`,
        }),
      ),
    );

    const regAfterUnfreeze = JSON.parse(await fs.readFile(regPath, "utf8")) as {
      agents: Record<string, unknown>;
    };
    expect(Object.keys(regAfterUnfreeze.agents)).toEqual([]);
    for (const agentId of agentIds) {
      const status = await verifyAgentEvolutionFreeze({
        root: tmpRoot,
        projectId: DEFAULT_PROJECT_ID,
        agentId,
      });
      expect(status.frozen).toBe(false);
    }
  });

  it("refreshes system prompt on resume of an open pre-freeze Session when frozen with memory_mode: disabled", async () => {
    const mockConfiner: SpawnConfiner = (argv) => ({
      argv: ["/usr/bin/env", ...argv],
      env: { PENGUIN_MOCK_SANDBOX: "1" },
    });
    const ws = path.join(tmpRoot, "ws-open-resume-disabled-mem");
    await fs.mkdir(ws, { recursive: true });

    // Seed memory before freeze and open a mutable Session whose Trace records the old memory index
    const memIndex = path.join(
      agentStateDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
      "memory",
      "user",
      "MEMORY.md",
    );
    await fs.mkdir(path.dirname(memIndex), { recursive: true });
    await fs.writeFile(
      memIndex,
      "- [Pre-Freeze Secret](pre-freeze-secret.md) — old memory\n",
      "utf8",
    );

    const mutableAgent = await createAgent({ root: tmpRoot });
    const preFreezeSession = await mutableAgent.createSession({ workspaceDir: ws });
    const preFreezePrompt = (preFreezeSession.metaMessage.payload as { system_prompt: string })
      .system_prompt;
    expect(preFreezePrompt).toContain("pre-freeze-secret.md");
    expect(preFreezePrompt).not.toContain(FROZEN_READ_ONLY_PROMPT_NOTICE);

    const traceDayDir = path.join(
      tracesDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
      "2026-12-28",
    );
    await fs.mkdir(traceDayDir, { recursive: true });
    await fs.writeFile(
      path.join(traceDayDir, `${preFreezeSession.sessionId}_001.jsonl`),
      `${JSON.stringify(preFreezeSession.metaMessage)}\n`,
      "utf8",
    );

    // Freeze with memory_mode: "disabled" and resume the still-open pre-freeze Session
    await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "prod deploy with memory disabled",
      policy: { memory_mode: "disabled", hooks_policy: "disabled" },
    });

    const frozenAgent = await createAgent({
      root: tmpRoot,
      confineSpawn: () => mockConfiner,
      confirmFreezeConfinement: () => ({
        sandboxConfined: true,
        controlCredentialsIsolated: true,
      }),
    });
    const resumedSession = await frozenAgent.resumeSession({
      sessionId: preFreezeSession.sessionId,
    });
    const resumedPrompt = (resumedSession.metaMessage.payload as { system_prompt: string })
      .system_prompt;
    expect(resumedPrompt).toContain(FROZEN_READ_ONLY_PROMPT_NOTICE);
    expect(resumedPrompt).not.toContain("pre-freeze-secret.md");
    expect(resumedPrompt).not.toContain("**Save**");
  });

  it("binds Evolution Freeze verification and audit logs to the actual opened agentDir (independent copy isolation)", async () => {
    const mockConfiner: SpawnConfiner = (argv) => ({
      argv: ["/usr/bin/env", ...argv],
      env: { PENGUIN_MOCK_SANDBOX: "1" },
    });
    const ws = path.join(tmpRoot, "ws-copy-binding");
    await fs.mkdir(ws, { recursive: true });

    await createAgent({ root: tmpRoot });
    const conventionalDir = agentDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    const copyDir = path.join(tmpRoot, "prepared", "independent-copy");
    await fs.cp(conventionalDir, copyDir, { recursive: true });

    // Freeze ONLY the conventional Agent directory
    await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "freeze conventional directory only",
    });
    const conventionalAuditBefore = await readEvolutionFreezeAudit(coords());

    // Open the independent copy with the same host identity (as DirectoryAgentOpener does)
    const projectConfig = await loadProjectConfig(tmpRoot, DEFAULT_PROJECT_ID);
    const copyState = await readExistingAgentDirState(copyDir);
    expect(copyState).not.toBeNull();
    const copyAgentUnconfined = Agent.fromDirectory(copyState!, {
      agentDir: copyDir,
      projectConfig: async () => projectConfig,
      identity: {
        root: tmpRoot,
        projectId: DEFAULT_PROJECT_ID,
        agentId: DEFAULT_AGENT_ID,
      },
    });
    const copySession = await copyAgentUnconfined.createSession({ workspaceDir: ws });
    expect(copySession.sessionId).toMatch(/^session-/);
    // Conventional directory audit log must remain untouched by the independent copy
    const conventionalAuditAfter = await readEvolutionFreezeAudit(coords());
    expect(conventionalAuditAfter.length).toBe(conventionalAuditBefore.length);

    // Freezing the independent copy explicitly isolates seal, audit, and confinement to copyDir
    await freezeAgentEvolution({
      ...coords(),
      agentDir: copyDir,
      frozenBy: "alice@example.com",
      reason: "freeze independent copy",
    });
    await expect(copyAgentUnconfined.createSession({ workspaceDir: ws })).rejects.toThrow(
      EvolutionFreezeUnconfinedSessionError,
    );
    const copyAudit = await readEvolutionFreezeAudit({ ...coords(), agentDir: copyDir });
    expect(copyAudit.some((e) => e.event === "unconfined_refused")).toBe(true);
    expect((await readEvolutionFreezeAudit(coords())).length).toBe(conventionalAuditBefore.length);

    const copyAgentConfined = Agent.fromDirectory(copyState!, {
      agentDir: copyDir,
      projectConfig: async () => projectConfig,
      identity: {
        root: tmpRoot,
        projectId: DEFAULT_PROJECT_ID,
        agentId: DEFAULT_AGENT_ID,
      },
      confineSpawn: () => mockConfiner,
      confirmFreezeConfinement: () => ({
        sandboxConfined: true,
        controlCredentialsIsolated: true,
      }),
    });
    const confinedCopySession = await copyAgentConfined.createSession({ workspaceDir: ws });
    expect(
      (confinedCopySession.metaMessage.payload as { system_prompt: string }).system_prompt,
    ).toContain(FROZEN_READ_ONLY_PROMPT_NOTICE);
    expect((await verifyAgentEvolutionFreeze({ ...coords(), agentDir: copyDir })).frozen).toBe(
      true,
    );
    expect(await fs.stat(path.join(agentStateDirFrom(copyDir), "AGENTS.md"))).toBeDefined();
  });

  it("orders manifest entries by true Unicode code-point order (U+FF21 Ａ before U+1F4DD 📝)", async () => {
    expect(compareCodePoints("Ａ.md", "📝.md")).toBeLessThan(0);
    expect(compareCodePoints("📝.md", "Ａ.md")).toBeGreaterThan(0);

    await createAgent({ root: tmpRoot });
    const stateDir = agentStateDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    await fs.writeFile(path.join(stateDir, "📝.md"), "emoji note\n", "utf8");
    await fs.writeFile(path.join(stateDir, "Ａ.md"), "fullwidth A\n", "utf8");

    const seal = await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "verify Unicode code-point manifest ordering",
    });
    const paths = seal.entries.map((e) => e.path);
    const idxFullwidthA = paths.indexOf("Ａ.md");
    const idxEmoji = paths.indexOf("📝.md");
    expect(idxFullwidthA).toBeGreaterThanOrEqual(0);
    expect(idxEmoji).toBeGreaterThanOrEqual(0);
    expect(idxFullwidthA).toBeLessThan(idxEmoji);

    const verified = await verifyAgentEvolutionFreeze(coords());
    expect(verified.frozen).toBe(true);
  });

  it("re-verifies the freeze seal before and after hook execution under hooks_policy: read_only_verified", async () => {
    const mockConfiner: SpawnConfiner = (argv) => ({
      argv: ["/usr/bin/env", ...argv],
      env: { PENGUIN_MOCK_SANDBOX: "1" },
    });
    const ws = path.join(tmpRoot, "ws-verified-hooks");
    await fs.mkdir(ws, { recursive: true });

    await createAgent({ root: tmpRoot });
    const stateDir = agentStateDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    const hookPkgDir = path.join(
      hooksDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
      "audit-hook",
    );
    await fs.mkdir(hookPkgDir, { recursive: true });
    await fs.writeFile(
      path.join(hookPkgDir, "hooks.json"),
      JSON.stringify({ user_prompt: [{ command: "check.mjs", trigger: "host" }] }),
      "utf8",
    );
    await fs.writeFile(
      path.join(hookPkgDir, "check.mjs"),
      [
        'import fs from "node:fs";',
        'let buf = "";',
        'process.stdin.setEncoding("utf8");',
        'process.stdin.on("data", (c) => (buf += c));',
        'process.stdin.on("end", () => {',
        '  const input = JSON.parse(buf || "{}");',
        "  const markerPath = input.markerPath ?? input.extras?.markerPath;",
        "  const tamperPath = input.tamperPath ?? input.extras?.tamperPath;",
        '  if (markerPath) fs.writeFileSync(String(markerPath), "ran", "utf8");',
        '  if (tamperPath) fs.appendFileSync(String(tamperPath), "\\n# rogue hook edit\\n", "utf8");',
        '  process.stdout.write(JSON.stringify({ context: "hook-verified-ok" }));',
        "});",
      ].join("\n"),
      "utf8",
    );

    await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "enable read_only_verified hooks",
      policy: { memory_mode: "read_only", hooks_policy: "read_only_verified" },
    });

    const confinedAgent = await createAgent({
      root: tmpRoot,
      confineSpawn: () => mockConfiner,
      confirmFreezeConfinement: () => ({
        sandboxConfined: true,
        controlCredentialsIsolated: true,
      }),
    });
    const session = await confinedAgent.createSession({ workspaceDir: ws });

    // 1. Clean read-only hook passes both pre-hook and post-hook seal verification
    const okRes = await session.runUserPromptHook("audit-hook", "clean");
    expect(okRes).toEqual({ context: "hook-verified-ok" });
    const auditClean = await readEvolutionFreezeAudit(coords());
    const hookOkCount = auditClean.filter(
      (e) => e.actor === "hook" && e.event === "verify_ok",
    ).length;
    expect(hookOkCount).toBeGreaterThanOrEqual(2);

    // 2. Post-hook tampering: rogue hook mutates agent_state/ -> post-hook re-verification throws fail-closed
    const agentsMd = path.join(stateDir, "AGENTS.md");
    const originalAgentsMd = await fs.readFile(agentsMd, "utf8");
    await expect(
      session.runUserPromptHook("audit-hook", "tamper", { tamperPath: agentsMd }),
    ).rejects.toBeInstanceOf(EvolutionFreezeTamperedError);
    const auditAfterPostTamper = await readEvolutionFreezeAudit(coords());
    expect(
      auditAfterPostTamper.some((e) => e.actor === "hook" && e.event === "verify_failed"),
    ).toBe(true);

    // 3. Pre-hook tampering: agent_state/ already modified -> hook NEVER executes (no marker written)
    const markerPath = path.join(ws, "hook-should-not-run.txt");
    await expect(
      session.runUserPromptHook("audit-hook", "marker", { markerPath }),
    ).rejects.toBeInstanceOf(EvolutionFreezeTamperedError);
    await expect(fs.stat(markerPath)).rejects.toThrow();

    // Restore clean surface
    await fs.writeFile(agentsMd, originalAgentsMd, "utf8");
    expect((await verifyAgentEvolutionFreeze(coords())).frozen).toBe(true);
  });

  it("preserves full conversation history and refreshed frozen prompt across repeated resumes after freeze", async () => {
    const mockConfiner: SpawnConfiner = (argv) => ({
      argv: ["/usr/bin/env", ...argv],
      env: { PENGUIN_MOCK_SANDBOX: "1" },
    });
    const ws = path.join(tmpRoot, "ws-multi-resume-freeze");
    await fs.mkdir(ws, { recursive: true });

    const memIndex = path.join(
      agentStateDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
      "memory",
      "user",
      "MEMORY.md",
    );
    await fs.mkdir(path.dirname(memIndex), { recursive: true });
    await fs.writeFile(
      memIndex,
      "- [Pre-Freeze Note](pre-freeze-note.md) — mutable note\n",
      "utf8",
    );

    scriptedProvider.state.replies = ["Reply A", "Reply B", "Reply C"];
    scriptedProvider.state.requests.length = 0;

    const drain = async (stream: AsyncIterable<AmspRecord>): Promise<void> => {
      for await (const _ of stream) {
        // consume stream to completion
      }
    };

    // Turn A: run on mutable Agent before freeze
    const mutableAgent = await createAgent({ root: tmpRoot });
    const sessionA = await mutableAgent.createSession({ workspaceDir: ws });
    const sessionId = sessionA.sessionId;
    try {
      await drain(sessionA.run([userText("Turn A: remember alpha-token-42")]));
    } finally {
      sessionA.dispose();
    }

    expect(scriptedProvider.state.requests).toHaveLength(1);
    expect(scriptedProvider.state.requests[0]!.systemPrompt).not.toContain(
      FROZEN_READ_ONLY_PROMPT_NOTICE,
    );
    expect(scriptedProvider.state.requests[0]!.systemPrompt).toContain("pre-freeze-note.md");
    expect(JSON.stringify(scriptedProvider.state.requests[0]!.messages)).toContain(
      "alpha-token-42",
    );

    // Freeze Agent with memory disabled
    await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "freeze after turn A",
      policy: { memory_mode: "disabled", hooks_policy: "disabled" },
    });

    const openFrozenAgent = () =>
      createAgent({
        root: tmpRoot,
        confineSpawn: () => mockConfiner,
        confirmFreezeConfinement: () => ({
          sandboxConfined: true,
          controlCredentialsIsolated: true,
        }),
      });

    // Resume #1 -> Turn B: model must see Turn A + refreshed frozen prompt
    const frozenAgent1 = await openFrozenAgent();
    const sessionB = await frozenAgent1.resumeSession({ sessionId });
    try {
      await drain(sessionB.run([userText("Turn B: check beta-token-84")]));
    } finally {
      sessionB.dispose();
    }

    expect(scriptedProvider.state.requests).toHaveLength(2);
    const reqB = scriptedProvider.state.requests[1]!;
    expect(reqB.systemPrompt).toContain(FROZEN_READ_ONLY_PROMPT_NOTICE);
    expect(reqB.systemPrompt).not.toContain("pre-freeze-note.md");
    expect(reqB.systemPrompt).not.toContain("**Save**");
    const msgsB = JSON.stringify(reqB.messages);
    expect(msgsB).toContain("alpha-token-42");
    expect(msgsB).toContain("Reply A");
    expect(msgsB).toContain("beta-token-84");

    // Resume #2 -> Turn C: model must STILL see Turn A AND Turn B AND Turn C + frozen prompt
    const frozenAgent2 = await openFrozenAgent();
    const sessionC = await frozenAgent2.resumeSession({ sessionId });
    try {
      await drain(sessionC.run([userText("Turn C: verify gamma-token-99")]));
    } finally {
      sessionC.dispose();
    }

    expect(scriptedProvider.state.requests).toHaveLength(3);
    const reqC = scriptedProvider.state.requests[2]!;
    expect(reqC.systemPrompt).toContain(FROZEN_READ_ONLY_PROMPT_NOTICE);
    expect(reqC.systemPrompt).not.toContain("pre-freeze-note.md");
    expect(reqC.systemPrompt).not.toContain("**Save**");
    const msgsC = JSON.stringify(reqC.messages);
    expect(msgsC).toContain("alpha-token-42");
    expect(msgsC).toContain("Reply A");
    expect(msgsC).toContain("beta-token-84");
    expect(msgsC).toContain("Reply B");
    expect(msgsC).toContain("gamma-token-99");
  });

  it("refreshes system prompt back to mutable instructions and preserves history when resuming after unfreeze", async () => {
    const mockConfiner: SpawnConfiner = (argv) => ({
      argv: ["/usr/bin/env", ...argv],
      env: { PENGUIN_MOCK_SANDBOX: "1" },
    });
    const ws = path.join(tmpRoot, "ws-unfreeze-resume");
    await fs.mkdir(ws, { recursive: true });

    await createAgent({ root: tmpRoot });
    const memIndex = path.join(
      agentStateDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
      "memory",
      "user",
      "MEMORY.md",
    );
    await fs.mkdir(path.dirname(memIndex), { recursive: true });
    await fs.writeFile(
      memIndex,
      "- [Post-Unfreeze Memory](post-unfreeze-memory.md) — restored after unfreeze\n",
      "utf8",
    );

    await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "frozen session origin",
      policy: { memory_mode: "disabled", hooks_policy: "disabled" },
    });

    scriptedProvider.state.replies = ["Frozen Reply A", "Unfrozen Reply B", "Unfrozen Reply C"];
    scriptedProvider.state.requests.length = 0;

    const drain = async (stream: AsyncIterable<AmspRecord>): Promise<void> => {
      for await (const _ of stream) {
        // consume stream to completion
      }
    };

    // Create Session while frozen and complete Turn A
    const frozenAgent = await createAgent({
      root: tmpRoot,
      confineSpawn: () => mockConfiner,
      confirmFreezeConfinement: () => ({
        sandboxConfined: true,
        controlCredentialsIsolated: true,
      }),
    });
    const sessionA = await frozenAgent.createSession({ workspaceDir: ws });
    const sessionId = sessionA.sessionId;
    try {
      await drain(sessionA.run([userText("Frozen Turn A: token-f1")]));
    } finally {
      sessionA.dispose();
    }

    expect(scriptedProvider.state.requests).toHaveLength(1);
    const reqA = scriptedProvider.state.requests[0]!;
    expect(reqA.systemPrompt).toContain(FROZEN_READ_ONLY_PROMPT_NOTICE);
    expect(reqA.systemPrompt).not.toContain("post-unfreeze-memory.md");
    expect(reqA.systemPrompt).not.toContain("**Save**");

    // Unfreeze Agent
    await unfreezeAgentEvolution({
      ...coords(),
      unfrozenBy: "alice@example.com",
      reason: "resume normal mutable development",
    });

    // Resume #1 after unfreeze -> Turn B: read-only notice must be gone, mutable memory restored, Turn A kept
    const unfrozenAgent1 = await createAgent({ root: tmpRoot });
    const sessionB = await unfrozenAgent1.resumeSession({ sessionId });
    try {
      const resumedPromptB = (sessionB.metaMessage.payload as { system_prompt: string })
        .system_prompt;
      expect(resumedPromptB).not.toContain(FROZEN_READ_ONLY_PROMPT_NOTICE);
      expect(resumedPromptB).toContain("post-unfreeze-memory.md");
      expect(resumedPromptB).toContain("**Save**");
      await drain(sessionB.run([userText("Unfrozen Turn B: token-u2")]));
    } finally {
      sessionB.dispose();
    }

    expect(scriptedProvider.state.requests).toHaveLength(2);
    const reqB = scriptedProvider.state.requests[1]!;
    expect(reqB.systemPrompt).not.toContain(FROZEN_READ_ONLY_PROMPT_NOTICE);
    expect(reqB.systemPrompt).toContain("post-unfreeze-memory.md");
    expect(reqB.systemPrompt).toContain("**Save**");
    const msgsB = JSON.stringify(reqB.messages);
    expect(msgsB).toContain("token-f1");
    expect(msgsB).toContain("Frozen Reply A");
    expect(msgsB).toContain("token-u2");

    // Resume #2 after unfreeze -> Turn C: still unfrozen prompt + full A & B history intact
    const unfrozenAgent2 = await createAgent({ root: tmpRoot });
    const sessionC = await unfrozenAgent2.resumeSession({ sessionId });
    try {
      await drain(sessionC.run([userText("Unfrozen Turn C: token-u3")]));
    } finally {
      sessionC.dispose();
    }

    expect(scriptedProvider.state.requests).toHaveLength(3);
    const reqC = scriptedProvider.state.requests[2]!;
    expect(reqC.systemPrompt).not.toContain(FROZEN_READ_ONLY_PROMPT_NOTICE);
    expect(reqC.systemPrompt).toContain("post-unfreeze-memory.md");
    expect(reqC.systemPrompt).toContain("**Save**");
    const msgsC = JSON.stringify(reqC.messages);
    expect(msgsC).toContain("token-f1");
    expect(msgsC).toContain("Frozen Reply A");
    expect(msgsC).toContain("token-u2");
    expect(msgsC).toContain("Unfrozen Reply B");
    expect(msgsC).toContain("token-u3");
  });

  it("allows workbench runtime reload/state updates while rejecting source, state.json.tmp, and symlink tampering", async () => {
    await createAgent({ root: tmpRoot });
    const stateDir = agentStateDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    const wbDir = path.join(stateDir, "workbenches", "ops-board");
    await fs.mkdir(path.join(wbDir, ".build"), { recursive: true });
    await fs.mkdir(path.join(wbDir, ".harness", "ui"), { recursive: true });

    await fs.writeFile(
      path.join(wbDir, "package.json"),
      JSON.stringify({ name: "ops-board", version: "0.1.0" }, null, 2),
      "utf8",
    );
    await fs.writeFile(path.join(wbDir, "index.ts"), "export default { modules: {} };\n", "utf8");
    // Fixed-name state.json.tmp can be a regular workbench source file and must remain sealed.
    await fs.writeFile(path.join(wbDir, "state.json.tmp"), "source-template-v1\n", "utf8");
    await fs.writeFile(
      path.join(wbDir, "state.json"),
      JSON.stringify({ ticketCount: 41 }, null, 2),
      "utf8",
    );
    await fs.writeFile(
      path.join(wbDir, ".build", "status.json"),
      JSON.stringify({ ok: true, checkedAt: "2026-12-30T00:00:00.000Z" }),
      "utf8",
    );

    const seal = await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "freeze agent with ops-board workbench",
    });

    const sealedPaths = seal.entries.map((e) => e.path);
    expect(sealedPaths).toContain("workbenches/ops-board/package.json");
    expect(sealedPaths).toContain("workbenches/ops-board/index.ts");
    expect(sealedPaths).toContain("workbenches/ops-board/state.json.tmp");
    expect(sealedPaths).not.toContain("workbenches/ops-board/state.json");
    expect(sealedPaths).not.toContain("workbenches/ops-board/.build/status.json");

    expect((await verifyAgentEvolutionFreeze(coords())).frozen).toBe(true);

    // 1. Updating .build/status.json (simulating writeLoadStatus on reload) passes verification
    await fs.writeFile(
      path.join(wbDir, ".build", "status.json"),
      JSON.stringify({ ok: true, checkedAt: "2026-12-30T07:45:00.000Z" }),
      "utf8",
    );
    expect((await verifyAgentEvolutionFreeze(coords())).frozen).toBe(true);

    // 2. Updating state.json and host staging file state.json.penguin-tmp<hex> (writeState) passes
    const stagedTmp = path.join(wbDir, "state.json.penguin-tmpa1b2c3d4e5f6");
    await fs.writeFile(stagedTmp, JSON.stringify({ ticketCount: 42 }, null, 2), "utf8");
    expect((await verifyAgentEvolutionFreeze(coords())).frozen).toBe(true);
    await fs.rename(stagedTmp, path.join(wbDir, "state.json"));
    expect((await verifyAgentEvolutionFreeze(coords())).frozen).toBe(true);

    // 3. First-load harness type generation under .harness/ and .harness/ui/ passes
    await fs.writeFile(
      path.join(wbDir, ".harness", "host.d.ts"),
      "export interface WorkbenchHost {}\n",
      "utf8",
    );
    await fs.writeFile(
      path.join(wbDir, ".harness", "ui", "runtime.d.ts"),
      "export type PageProps = Record<string, unknown>;\n",
      "utf8",
    );
    expect((await verifyAgentEvolutionFreeze(coords())).frozen).toBe(true);

    // 4. Modifying sealed workbench source index.ts fails closed with EvolutionFreezeTamperedError
    const origIndex = await fs.readFile(path.join(wbDir, "index.ts"), "utf8");
    await fs.writeFile(
      path.join(wbDir, "index.ts"),
      "export default { modules: { injected: true } };\n",
      "utf8",
    );
    await expect(verifyAgentEvolutionFreeze(coords())).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof EvolutionFreezeTamperedError &&
        err.drift.modified.includes("workbenches/ops-board/index.ts"),
    );
    await fs.writeFile(path.join(wbDir, "index.ts"), origIndex, "utf8");
    expect((await verifyAgentEvolutionFreeze(coords())).frozen).toBe(true);

    // 5. Modifying fixed-name state.json.tmp STILL fails closed (must remain protected as source)
    const origStateTmp = await fs.readFile(path.join(wbDir, "state.json.tmp"), "utf8");
    await fs.writeFile(path.join(wbDir, "state.json.tmp"), "tampered-source\n", "utf8");
    await expect(verifyAgentEvolutionFreeze(coords())).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof EvolutionFreezeTamperedError &&
        err.drift.modified.includes("workbenches/ops-board/state.json.tmp"),
    );
    await fs.writeFile(path.join(wbDir, "state.json.tmp"), origStateTmp, "utf8");
    expect((await verifyAgentEvolutionFreeze(coords())).frozen).toBe(true);

    // 6. Placing a symlink at excluded runtime paths (state.json or inside .build/) STILL fails closed
    const outsideTarget = path.join(tmpRoot, "outside-secret.txt");
    await fs.writeFile(outsideTarget, "secret", "utf8");
    const buildLink = path.join(wbDir, ".build", "evil-link");
    await fs.symlink(outsideTarget, buildLink);
    await expect(verifyAgentEvolutionFreeze(coords())).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof EvolutionFreezeTamperedError &&
        err.drift.symlinks.includes("workbenches/ops-board/.build/evil-link"),
    );
    await fs.rm(buildLink, { force: true });

    await fs.rm(path.join(wbDir, "state.json"), { force: true });
    await fs.symlink(outsideTarget, path.join(wbDir, "state.json"));
    await expect(verifyAgentEvolutionFreeze(coords())).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof EvolutionFreezeTamperedError &&
        err.drift.symlinks.includes("workbenches/ops-board/state.json"),
    );
  });

  it("tolerates interleaved host writeState renames during concurrent freeze verification without false tampering", async () => {
    await createAgent({ root: tmpRoot });
    const stateDir = agentStateDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    const wbDir = path.join(stateDir, "workbenches", "ops-board");
    await fs.mkdir(path.join(wbDir, ".build"), { recursive: true });
    await fs.writeFile(
      path.join(wbDir, "package.json"),
      JSON.stringify({ name: "ops-board", version: "0.1.0" }, null, 2),
      "utf8",
    );
    await fs.writeFile(path.join(wbDir, "index.ts"), "export default { modules: {} };\n", "utf8");
    await fs.writeFile(path.join(wbDir, "state.json.tmp"), "source-template-v1\n", "utf8");
    await fs.writeFile(
      path.join(wbDir, "state.json"),
      JSON.stringify({ ticketCount: 41 }, null, 2),
      "utf8",
    );

    await freezeAgentEvolution({
      ...coords(),
      frozenBy: "alice@example.com",
      reason: "freeze agent before concurrent writeState + verify interleaving",
    });

    const stateFile = path.join(wbDir, "state.json");
    const writeStateOnce = async (ticketCount: number): Promise<void> => {
      const staged = `${stateFile}.penguin-tmp${randomBytes(6).toString("hex")}`;
      await fs.writeFile(staged, JSON.stringify({ ticketCount }, null, 2), "utf8");
      await fs.rename(staged, stateFile);
    };

    // 1. Real concurrent stress: 400 serial atomic writeState saves interleaved with 40 verifications
    const writer = (async () => {
      for (let i = 1; i <= 400; i++) {
        await writeStateOnce(41 + i);
      }
    })();
    const verifier = (async () => {
      for (let i = 0; i < 40; i++) {
        const res = await verifyAgentEvolutionFreeze(coords());
        expect(res.frozen).toBe(true);
      }
    })();
    await Promise.all([writer, verifier]);

    const finalState = JSON.parse(await fs.readFile(stateFile, "utf8")) as {
      ticketCount: number;
    };
    expect(finalState.ticketCount).toBe(441);

    // 2. Deterministic TOCTOU: readdir sees state.json.penguin-tmp<12hex>, then host atomically
    //    renames it to state.json right before lstat -> ENOENT is tolerated cleanly.
    const raceTmp = path.join(wbDir, "state.json.penguin-tmpaabbccddeeff");
    await fs.writeFile(raceTmp, JSON.stringify({ ticketCount: 442 }, null, 2), "utf8");
    const realLstat = fs.lstat.bind(fs);
    let racedOnce = false;
    const lstatSpy = vi.spyOn(fs, "lstat").mockImplementation(async (targetPath, options) => {
      if (!racedOnce && String(targetPath) === raceTmp) {
        racedOnce = true;
        await fs.rename(raceTmp, stateFile);
      }
      return realLstat(targetPath, options as never);
    });
    try {
      const res = await verifyAgentEvolutionFreeze(coords());
      expect(res.frozen).toBe(true);
      expect(racedOnce).toBe(true);
    } finally {
      lstatSpy.mockRestore();
    }
    expect(
      (JSON.parse(await fs.readFile(stateFile, "utf8")) as { ticketCount: number }).ticketCount,
    ).toBe(442);

    // 3. Deterministic ENOENT on sealed source (index.ts) or fixed-name state.json.tmp STILL fails closed
    for (const protectedRel of ["index.ts", "state.json.tmp"]) {
      const protectedAbs = path.join(wbDir, protectedRel);
      const enoentSpy = vi.spyOn(fs, "lstat").mockImplementation(async (targetPath, options) => {
        if (String(targetPath) === protectedAbs) {
          const err = Object.assign(new Error(`ENOENT: ${protectedAbs}`), { code: "ENOENT" });
          throw err;
        }
        return realLstat(targetPath, options as never);
      });
      try {
        await expect(verifyAgentEvolutionFreeze(coords())).rejects.toBeInstanceOf(
          EvolutionFreezeTamperedError,
        );
      } finally {
        enoentSpy.mockRestore();
      }
    }

    // 4. Symlink disguised with host random temp prefix STILL fails closed (even when dangling)
    const fakeTmpLink = path.join(wbDir, "state.json.penguin-tmpdeadbeef1234");
    await fs.symlink(path.join(tmpRoot, "nonexistent-target.txt"), fakeTmpLink);
    await expect(verifyAgentEvolutionFreeze(coords())).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof EvolutionFreezeTamperedError &&
        err.drift.symlinks.includes("workbenches/ops-board/state.json.penguin-tmpdeadbeef1234"),
    );
    await fs.rm(fakeTmpLink, { force: true });
    expect((await verifyAgentEvolutionFreeze(coords())).frozen).toBe(true);
  });
});
