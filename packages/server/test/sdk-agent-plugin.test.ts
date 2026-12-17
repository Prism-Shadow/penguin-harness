import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { agentDir, saveProjectConfig } from "@prismshadow/penguin-core";
import type { SdkAgentAcquisition } from "@prismshadow/penguin-library-session/sdk-agent";
import { createTestApp } from "./helpers.js";

describe("L2 SDK Agent app plugin", () => {
  it("routes creation, missing-Agent 404, and cold restore through DI SdkAgentAcquisition", async () => {
    const t = await createTestApp();
    try {
      const projectId = "default_project";
      const agentId = "default_agent";
      await saveProjectConfig(t.root, projectId, {
        default_model: { provider: "anthropic", model_id: "claude-sonnet-4-6" },
        models: [{ provider: "anthropic", model_id: "claude-sonnet-4-6", context_window: 128_000 }],
      });

      const sdk = t.deps.tree.api<SdkAgentAcquisition>("SdkAgentModule", "SdkAgentAcquisition");
      const openSpy = vi.spyOn(sdk, "openExisting");

      await expect(
        t.deps.sessionService.createSession({ projectId, agentId: "never_provisioned" }),
      ).rejects.toMatchObject({ status: 404, code: "agent_not_found" });
      expect(fs.existsSync(agentDir(t.root, projectId, "never_provisioned"))).toBe(false);

      const ws = path.join(t.root, "ws-di");
      await fsp.mkdir(ws, { recursive: true });
      openSpy.mockClear();

      const expected = { root: t.root, projectId, agentId };
      const s1 = await t.deps.sessionService.createSession({ projectId, agentId, workspace: ws });
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(openSpy).toHaveBeenLastCalledWith(expected, expect.any(Object));

      t.deps.manager.sweepIdle(Date.now() + 60 * 60 * 1000, 1);
      await t.deps.manager.preload(s1.sessionId);
      expect(openSpy).toHaveBeenCalledTimes(2);
      expect(openSpy).toHaveBeenLastCalledWith(expected, expect.any(Object));
    } finally {
      await t.cleanup();
    }
  });
});
