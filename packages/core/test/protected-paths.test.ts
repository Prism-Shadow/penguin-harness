import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CODEMODE_SKILL_NAME,
  Writer,
  assembleSystemPrompt,
  bundledCodemodeSkillContent,
  defaultSystemConfig,
  ensureCodemodeSkillInstalled,
  listInstalledSkills,
  loadAgentState,
  normalizeNtfsSegment,
  protectedPathHit,
  resolveCodemodeMode,
  visibleSkillsForPrompt,
  withCommandPolicy,
} from "../src/index.js";
import type { ApprovalContext } from "../src/index.js";
import { toolCall } from "@prismshadow/amsp/records";
import { CodemodeFilePlan } from "../src/codemode/file-plan.js";
import { localFsPort } from "../src/environment/tools/fs-port.js";

describe("protectedPathHit & M1 foundation contracts", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-protected-paths-"));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("blocks .vault.toml and .project_config.toml case-insensitively in any directory", async () => {
    expect(await protectedPathHit(path.join(tmpDir, ".vault.toml"), { dataRoot: tmpDir })).toBe(
      ".vault.toml",
    );
    expect(await protectedPathHit(path.join(tmpDir, ".VAULT.TOML"), { dataRoot: tmpDir })).toBe(
      ".vault.toml",
    );
    expect(
      await protectedPathHit(path.join(tmpDir, "sub", ".Project_Config.toml"), {
        dataRoot: tmpDir,
      }),
    ).toBe(".project_config.toml");
    expect(await protectedPathHit(path.join(tmpDir, "README.md"), { dataRoot: tmpDir })).toBeNull();
  });

  it("blocks <dataRoot>/api-token and <dataRoot>/cli-session.json but allows same-named files outside dataRoot", async () => {
    const dataRoot = path.join(tmpDir, "data-root");
    const otherDir = path.join(tmpDir, "workspace");
    await fs.mkdir(dataRoot, { recursive: true });
    await fs.mkdir(otherDir, { recursive: true });

    expect(await protectedPathHit(path.join(dataRoot, "api-token"), { dataRoot })).toBe(
      "api-token",
    );
    expect(await protectedPathHit(path.join(dataRoot, "CLI-SESSION.JSON"), { dataRoot })).toBe(
      "cli-session.json",
    );
    expect(await protectedPathHit(path.join(otherDir, "api-token"), { dataRoot })).toBeNull();
    expect(
      await protectedPathHit(path.join(otherDir, "cli-session.json"), { dataRoot }),
    ).toBeNull();
  });

  it("normalizes Windows NTFS alternate data streams and trailing dots/spaces", async () => {
    expect(normalizeNtfsSegment(".vault.toml::$DATA")).toBe(".vault.toml");
    expect(normalizeNtfsSegment(".vault.toml:stream:$DATA")).toBe(".vault.toml");
    expect(normalizeNtfsSegment(".vault.toml. . ")).toBe(".vault.toml");
    expect(normalizeNtfsSegment("api-token::$DATA")).toBe("api-token");

    const dataRoot = path.join(tmpDir, "data");
    await fs.mkdir(dataRoot, { recursive: true });
    expect(await protectedPathHit(path.join(tmpDir, ".vault.toml::$DATA"), { dataRoot })).toBe(
      ".vault.toml",
    );
    expect(
      await protectedPathHit(`${path.join(tmpDir, ".project_config.toml")}... `, { dataRoot }),
    ).toBe(".project_config.toml");
    expect(await protectedPathHit(path.join(dataRoot, "api-token::$DATA"), { dataRoot })).toBe(
      "api-token",
    );
  });

  it("blocks symlinks pointing to protected files", async () => {
    const dataRoot = path.join(tmpDir, "data");
    const wsDir = path.join(tmpDir, "ws");
    await fs.mkdir(dataRoot, { recursive: true });
    await fs.mkdir(wsDir, { recursive: true });

    const vaultFile = path.join(dataRoot, ".vault.toml");
    const tokenFile = path.join(dataRoot, "api-token");
    await fs.writeFile(vaultFile, "SECRET = '1'\n", "utf8");
    await fs.writeFile(tokenFile, "tok_123\n", "utf8");

    const vaultLink = path.join(wsDir, "harmless.txt");
    const tokenLink = path.join(wsDir, "token-link.txt");
    try {
      await fs.symlink(vaultFile, vaultLink);
      await fs.symlink(tokenFile, tokenLink);
    } catch {
      // Windows without developer mode / symlink privilege may reject symlink creation; skip symlink assertion if so.
      return;
    }

    expect(await protectedPathHit(vaultLink, { dataRoot })).toBe(".vault.toml");
    expect(await protectedPathHit(tokenLink, { dataRoot })).toBe("api-token");
  });

  it("resolves CodemodeConfig and gates codemode skill metadata in assembleSystemPrompt", async () => {
    expect(resolveCodemodeMode()).toBe("off");
    expect(resolveCodemodeMode(null)).toBe("off");
    expect(resolveCodemodeMode({ mode: "off" })).toBe("off");
    expect(resolveCodemodeMode({ mode: "on" })).toBe("on");
    expect(resolveCodemodeMode({ mode: "invalid" as "off" })).toBe("off");

    const cfgOff = defaultSystemConfig();
    expect(cfgOff.codemode).toEqual({ mode: "off" });

    const skills = [
      { name: "a2ui", description: "UI blocks", version: "2026.10.01.1" },
      { name: CODEMODE_SKILL_NAME, description: "Orchestrate tools", version: "2026.12.02.1" },
    ];
    expect(visibleSkillsForPrompt(skills, cfgOff).map((s) => s.name)).toEqual(["a2ui"]);
    expect(
      visibleSkillsForPrompt(skills, { ...cfgOff, codemode: { mode: "on" } }).map((s) => s.name),
    ).toEqual(["a2ui", "codemode"]);
    expect(
      visibleSkillsForPrompt(skills, {
        ...cfgOff,
        codemode: { mode: "on" },
        skills: { enabled: false },
      }),
    ).toEqual([]);

    // Verify idempotent installation and prompt byte-identity when off
    const state = await loadAgentState({ root: tmpDir, init: {}, agentId: "cm_agent" });
    const promptWithoutCodemodeSkill = assembleSystemPrompt(state, undefined, [], [skills[0]!]);
    const promptWithCodemodeSkillOff = assembleSystemPrompt(state, undefined, [], skills);
    expect(promptWithCodemodeSkillOff).toBe(promptWithoutCodemodeSkill);

    // Install bundled skill idempotently and verify user edits are preserved
    expect(await ensureCodemodeSkillInstalled(tmpDir, state.projectId, "cm_agent")).toBe(true);
    expect(await ensureCodemodeSkillInstalled(tmpDir, state.projectId, "cm_agent")).toBe(false);
    const installed = await listInstalledSkills(tmpDir, state.projectId, "cm_agent");
    expect(installed.map((s) => s.name)).toContain(CODEMODE_SKILL_NAME);

    // Check embedded SKILL.md matches on-disk SKILL.md
    const diskSkill = await fs.readFile(
      new URL("../src/codemode/skill/SKILL.md", import.meta.url),
      "utf8",
    );
    expect(bundledCodemodeSkillContent().replace(/\r\n/g, "\n")).toBe(
      diskSkill.replace(/\r\n/g, "\n"),
    );
  });

  it("preserves ApprovalContext fields on command-policy ask veto and exposes Writer.codemodeDir", async () => {
    let capturedContext: ApprovalContext | undefined;
    const wrapped = withCommandPolicy(
      async (_tc, ctx) => {
        capturedContext = ctx;
        return "allow";
      },
      () => ({
        enabled: true,
        rules: [{ name: "ask-git-push", pattern: "^git push", action: "ask" }],
      }),
    );

    const tc = toolCall({
      name: "exec_command",
      arguments: JSON.stringify({ cmd: "git push origin main" }),
      toolCallId: "cm_exec_1_c1",
    });
    const controller = new AbortController();
    const decision = await wrapped(tc, {
      codemode: {
        executionId: "cm_exec_1",
        entrypoint: "tool",
        parentToolCallId: "outer_call_1",
      },
      signal: controller.signal,
    });
    expect(decision).toBe("allow");
    expect(capturedContext).toEqual({
      codemode: {
        executionId: "cm_exec_1",
        entrypoint: "tool",
        parentToolCallId: "outer_call_1",
      },
      signal: controller.signal,
      reason: { kind: "policy", rule: "ask-git-push" },
    });

    const writer = new Writer({
      tracesDir: tmpDir,
      sessionId: "session-2026-12-02-abc",
      dateDir: "2026-12-02",
    });
    expect(writer.dateDir).toBe("2026-12-02");
    expect(writer.codemodeDir()).toBe(
      path.join(tmpDir, "2026-12-02", "session-2026-12-02-abc.codemode"),
    );
  });

  it("CodemodeFilePlan blocks symlinked .vault.toml targets, file/directory collisions, and non-directory ancestors", async () => {
    const backing = path.join(tmpDir, "backing-secret.dat");
    await fs.writeFile(backing, 'SECRET = "vault-value"\n');
    const vaultLink = path.join(tmpDir, ".vault.toml");
    let symlinkCreated = false;
    try {
      await fs.symlink(backing, vaultLink);
      symlinkCreated = true;
    } catch {
      symlinkCreated = false;
    }
    const plan = new CodemodeFilePlan(tmpDir, () => localFsPort, tmpDir);
    const signal = new AbortController().signal;
    if (symlinkCreated) {
      await expect(
        plan.stage("write_file", { file_path: ".vault.toml", content: "overwritten" }, signal),
      ).rejects.toMatchObject({ code: "plan_file_unreviewable" });
    }

    await plan.stage("write_file", { file_path: "parent-node", content: "file" }, signal);
    await expect(
      plan.stage("write_file", { file_path: "parent-node/child.txt", content: "nested" }, signal),
    ).rejects.toMatchObject({ code: "plan_file_unreviewable" });

    const regularFile = path.join(tmpDir, "existing.txt");
    await fs.writeFile(regularFile, "hello\n");
    await expect(
      plan.stage("write_file", { file_path: "existing.txt/sub.txt", content: "nested" }, signal),
    ).rejects.toMatchObject({ code: "plan_file_unreviewable" });
  });
});
