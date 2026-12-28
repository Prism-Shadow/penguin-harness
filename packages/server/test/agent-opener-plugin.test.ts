import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  agentDir,
  isProjectConfigReadError,
  projectConfigPath,
  saveProjectConfig,
  systemConfigPath,
} from "@prismshadow/penguin-core";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { AgentOpener } from "@prismshadow/penguin-library-session/agent";
import { createTestApp } from "./helpers.js";

const PROJECT = "default_project";
const AGENT = "default_agent";

describe("AgentOpener app plugin", () => {
  it("reads fresh project config once per operation through DI AgentOpener and reuses runtime after same-mtime create", async () => {
    const t = await createTestApp();
    try {
      const projectCfgPath = projectConfigPath(t.root, PROJECT);
      const countProjectCfgReads = async <T>(
        fn: () => Promise<T>,
      ): Promise<{ value: T; reads: number }> => {
        const readFileSpy = vi.spyOn(fsp, "readFile");
        try {
          const value = await fn();
          const reads = readFileSpy.mock.calls.filter(([p]) => String(p) === projectCfgPath).length;
          return { value, reads };
        } finally {
          readFileSpy.mockRestore();
        }
      };

      await saveProjectConfig(t.root, PROJECT, {
        default_model: { provider: "anthropic", model_id: "claude-sonnet-4-6" },
        models: [{ provider: "anthropic", model_id: "claude-sonnet-4-6", context_window: 128_000 }],
      });

      const ws = path.join(t.root, "ws-di");
      await fsp.mkdir(ws, { recursive: true });
      const opener = t.deps.tree.api<AgentOpener>("AgentOpenerModule", "AgentOpener");
      const openSpy = vi.spyOn(opener, "openExisting");

      const first = await countProjectCfgReads(() =>
        t.deps.sessionService.createSession({ projectId: PROJECT, agentId: AGENT, workspace: ws }),
      );
      expect(first.reads).toBe(1);
      expect(first.value.provider).toBe("anthropic");
      expect(first.value.modelId).toBe("claude-sonnet-4-6");
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(openSpy).toHaveBeenLastCalledWith(
        agentDir(t.root, PROJECT, AGENT),
        expect.objectContaining({ projectConfig: expect.any(Function) }),
      );

      // Same-mtime replacement after warming the cache reads fresh config once, reuses the new
      // runtime on immediate preload, and invalidates the prior runtime.
      const stableAt = new Date("2026-01-01T00:00:00Z");
      await fsp.utimes(projectCfgPath, stableAt, stableAt);
      await t.deps.projectConfigService.readRaw(PROJECT);
      await saveProjectConfig(t.root, PROJECT, {
        default_model: { provider: "anthropic", model_id: "claude-haiku-4-5" },
        models: [
          { provider: "anthropic", model_id: "claude-sonnet-4-6", context_window: 128_000 },
          { provider: "anthropic", model_id: "claude-haiku-4-5", context_window: 128_000 },
        ],
      });
      await fsp.utimes(projectCfgPath, stableAt, stableAt);

      const sameMtime = await countProjectCfgReads(() =>
        t.deps.sessionService.createSession({ projectId: PROJECT, agentId: AGENT, workspace: ws }),
      );
      expect(sameMtime.reads).toBe(1);
      expect(sameMtime.value.modelId).toBe("claude-haiku-4-5");
      openSpy.mockClear();
      await t.deps.manager.preload(sameMtime.value.sessionId);
      expect(openSpy).not.toHaveBeenCalled();
      await t.deps.manager.preload(first.value.sessionId);
      expect(openSpy).toHaveBeenCalledTimes(1);

      // Malformed TOML surfaces as ProjectConfigReadError; missing file stays 400 no_default_model.
      await fsp.writeFile(projectCfgPath, "default_model = [broken\n", "utf8");
      await fsp.utimes(projectCfgPath, stableAt, stableAt);
      const corrupt = await countProjectCfgReads(() =>
        t.deps.sessionService
          .createSession({ projectId: PROJECT, agentId: AGENT, workspace: ws })
          .catch((e: unknown) => e),
      );
      expect(corrupt.reads).toBe(1);
      expect(corrupt.value).not.toBeInstanceOf(HttpError);
      expect(isProjectConfigReadError(corrupt.value)).toBe(true);

      t.deps.manager.sweepIdle(Date.now() + 60 * 60 * 1000, 1);
      const coldErr = await t.deps.manager.preload(first.value.sessionId).catch((e: unknown) => e);
      expect(coldErr).not.toBeInstanceOf(HttpError);
      expect(isProjectConfigReadError(coldErr)).toBe(true);

      await fsp.rm(projectCfgPath);
      await expect(
        t.deps.sessionService.createSession({ projectId: PROJECT, agentId: AGENT, workspace: ws }),
      ).rejects.toMatchObject({ status: 400, code: "no_default_model" });
    } finally {
      await t.cleanup();
    }
  });

  it("asks the server's hook grants about a Session the plugin opens", async () => {
    vi.stubEnv("PENGUIN_SESSION_HOOK_GRANTS", "review");
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const reviews = () =>
      stderr.mock.calls
        .map(([line]) => String(line))
        .filter((line) => line.includes("session_hook_review"))
        .map((line) => JSON.parse(line) as Record<string, string>);
    const t = await createTestApp();
    try {
      await saveProjectConfig(t.root, PROJECT, {
        default_model: { provider: "anthropic", model_id: "claude-sonnet-4-6" },
        models: [{ provider: "anthropic", model_id: "claude-sonnet-4-6", context_window: 128_000 }],
      });
      const ws = path.join(t.root, "ws-hooks");
      await fsp.mkdir(path.join(ws, ".codex"), { recursive: true });
      await fsp.writeFile(
        path.join(ws, ".codex", "hooks.json"),
        JSON.stringify({
          hooks: { SessionStart: [{ hooks: [{ type: "command", command: "echo hello" }] }] },
        }),
      );
      const open = (client: "web" | "api") =>
        t.deps.sessionService.createSession({
          projectId: PROJECT,
          agentId: AGENT,
          workspace: ws,
          client,
        });
      await open("api");
      expect(reviews()).toEqual([]);
      await open("web");
      expect(reviews()).toEqual([
        expect.objectContaining({ projectId: PROJECT, agentId: AGENT, event: "SessionStart" }),
      ]);
    } finally {
      stderr.mockRestore();
      vi.unstubAllEnvs();
      await t.cleanup();
    }
  });

  it("maps missing vs invalid Agent config vs raw I/O errors without switch retries", async () => {
    const t = await createTestApp();
    try {
      await saveProjectConfig(t.root, PROJECT, {
        default_model: { provider: "anthropic", model_id: "claude-sonnet-4-6" },
        models: [{ provider: "anthropic", model_id: "claude-sonnet-4-6", context_window: 128_000 }],
      });
      const ws = path.join(t.root, "ws-errors");
      await fsp.mkdir(ws, { recursive: true });
      const s1 = await t.deps.sessionService.createSession({
        projectId: PROJECT,
        agentId: AGENT,
        workspace: ws,
      });

      const opener = t.deps.tree.api<AgentOpener>("AgentOpenerModule", "AgentOpener");
      const openSpy = vi.spyOn(opener, "openExisting");
      const switchTarget = { provider: "anthropic", modelId: "claude-haiku-4-5" };

      // Invalid Agent ID is rejected before opening; missing Agent returns 404 without creating it.
      await expect(
        t.deps.sessionService.createSession({ projectId: PROJECT, agentId: "../escape" }),
      ).rejects.toThrow();
      expect(openSpy).not.toHaveBeenCalled();

      await expect(
        t.deps.sessionService.createSession({ projectId: PROJECT, agentId: "never_provisioned" }),
      ).rejects.toMatchObject({ status: 404, code: "agent_not_found" });
      expect(fs.existsSync(agentDir(t.root, PROJECT, "never_provisioned"))).toBe(false);

      // Damaged system_config.yaml: 409 invalid_agent_config naming agent_state/system_config.yaml
      // and details { projectId, agentId }, without host paths, reset promises, or file overwrites.
      const cfgPath = systemConfigPath(t.root, PROJECT, AGENT);
      const validCfg = await fsp.readFile(cfgPath, "utf8");
      t.deps.manager.sweepIdle(Date.now() + 60 * 60 * 1000, 1);

      // Case 1: unparseable YAML syntax. Opening fails with 409 without touching the file, and
      // both getConfig and resetConfig fail with an unhandled parse error (HTTP 500).
      const malformedYaml = "system_prompt: [broken\n";
      await fsp.writeFile(cfgPath, malformedYaml, "utf8");
      const malformedCreate = await t.deps.sessionService
        .createSession({ projectId: PROJECT, agentId: AGENT, workspace: ws })
        .catch((e: unknown) => e);
      expect(malformedCreate).toBeInstanceOf(HttpError);
      expect(malformedCreate).toMatchObject({
        status: 409,
        code: "invalid_agent_config",
        details: { projectId: PROJECT, agentId: AGENT },
      });
      expect((malformedCreate as HttpError).message).toContain("agent_state/system_config.yaml");
      expect((malformedCreate as HttpError).message).not.toContain(t.root);
      expect((malformedCreate as HttpError).message).not.toMatch(/\breset\b/i);
      expect(await fsp.readFile(cfgPath, "utf8")).toBe(malformedYaml);
      await expect(t.deps.agentConfigService.getConfig(PROJECT, AGENT)).rejects.not.toBeInstanceOf(
        HttpError,
      );
      await expect(
        t.deps.agentConfigService.resetConfig(PROJECT, AGENT),
      ).rejects.not.toBeInstanceOf(HttpError);
      expect(await fsp.readFile(cfgPath, "utf8")).toBe(malformedYaml);

      // Case 2: valid YAML with non-string/missing system_prompt. Opening and cold switch still
      // return 409 without retry or overwriting the file, while resetConfig can parse and reset it.
      const invalidFieldYaml = "system_prompt:\n  - invalid\n";
      await fsp.writeFile(cfgPath, invalidFieldYaml, "utf8");
      const invalidCreate = await t.deps.sessionService
        .createSession({ projectId: PROJECT, agentId: AGENT, workspace: ws })
        .catch((e: unknown) => e);
      expect(invalidCreate).toBeInstanceOf(HttpError);
      expect(invalidCreate).toMatchObject({
        status: 409,
        code: "invalid_agent_config",
        details: { projectId: PROJECT, agentId: AGENT },
      });
      expect((invalidCreate as HttpError).message).toContain("agent_state/system_config.yaml");
      expect((invalidCreate as HttpError).message).not.toContain(t.root);
      expect((invalidCreate as HttpError).message).not.toMatch(/\breset\b/i);

      openSpy.mockClear();
      const invalidSwitch = await t.deps.manager
        .startSwitch(s1.sessionId, switchTarget)
        .catch((e: unknown) => e);
      expect(invalidSwitch).toBeInstanceOf(HttpError);
      expect(invalidSwitch).toMatchObject({
        status: 409,
        code: "invalid_agent_config",
        details: { projectId: PROJECT, agentId: AGENT },
      });
      expect((invalidSwitch as HttpError).message).toContain("agent_state/system_config.yaml");
      expect((invalidSwitch as HttpError).message).not.toContain(t.root);
      expect((invalidSwitch as HttpError).message).not.toMatch(/\breset\b/i);
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(await fsp.readFile(cfgPath, "utf8")).toBe(invalidFieldYaml);
      await expect(t.deps.agentConfigService.resetConfig(PROJECT, AGENT)).resolves.toBeUndefined();

      // Repairing system_config.yaml lets the next create succeed without stale opener state.
      await fsp.writeFile(cfgPath, validCfg, "utf8");
      const repaired = await t.deps.sessionService.createSession({
        projectId: PROJECT,
        agentId: AGENT,
        workspace: ws,
      });
      expect(repaired.agentId).toBe(AGENT);

      // Raw I/O open error: propagated unchanged without retry.
      openSpy.mockClear();
      const eacces = Object.assign(new Error("permission denied"), { code: "EACCES" });
      openSpy.mockRejectedValueOnce(eacces);
      const ioErr = await t.deps.manager
        .startSwitch(s1.sessionId, switchTarget)
        .catch((e: unknown) => e);
      expect(ioErr).toBe(eacces);
      expect(ioErr).not.toBeInstanceOf(HttpError);
      expect(openSpy).toHaveBeenCalledTimes(1);

      // Missing system_config.yaml on cold switch: 404 agent_not_found without retry or side effects.
      await fsp.rm(cfgPath);
      openSpy.mockClear();
      await expect(t.deps.manager.startSwitch(s1.sessionId, switchTarget)).rejects.toMatchObject({
        status: 404,
        code: "agent_not_found",
      });
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(fs.existsSync(cfgPath)).toBe(false);
    } finally {
      await t.cleanup();
    }
  });
});
