/**
 * The MCP connection test under the sandbox.
 *
 * - Given the sandbox on, the local server a test starts goes through the backend, under the
 *   policy a new Session gets.
 */
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import type { SandboxPolicy } from "@prismshadow/penguin-core/plugin";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import type { SandboxService } from "@prismshadow/penguin-library-sandbox/service";
import { apiClient, createTestApp, loginAdmin } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const FIXTURE = fileURLToPath(
  new URL("../../core/test/fixtures/mcp-stdio-server.mjs", import.meta.url),
);

describe("the MCP connection test under the sandbox", () => {
  let app: TestApp | undefined;
  afterEach(() => app?.cleanup());

  it("starts a local server through the backend, under the policy of a new Session", async () => {
    const confined: { argv: string[]; policy: SandboxPolicy }[] = [];
    const plugins = new PluginHost();
    plugins.use({
      specifier: "recording-backend",
      replaces: [],
      modules: [
        {
          manifest: parseManifest({
            name: "RecordingBackend",
            requires: {},
            provides: {},
            contributes: {
              "SandboxModule.providers": [
                {
                  id: "recording.provider",
                  name: "recording",
                  dimensions: ["fs-write", "network", "mask-paths", "closed-temp"],
                },
              ],
            },
            children: [],
          }),
          create: () => ({
            api: {},
            bind: {
              "recording.provider": {
                dimensions: ["fs-write", "network", "mask-paths", "closed-temp"],
                confine(argv: readonly string[], policy: SandboxPolicy) {
                  confined.push({ argv: [...argv], policy });
                  return {
                    argv: [...argv],
                    enforcement: "full",
                    denialSignatures: [],
                    runnerFailureRules: [],
                  };
                },
              },
            },
          }),
        },
      ],
    });
    app = await createTestApp({ plugins });
    const admin = apiClient(app.app, (await loginAdmin(app.app)).cookie);
    await app.deps.tree.api<SandboxService>("SandboxModule", "sandbox").whenReady();
    const saved = await admin.put("/api/admin/plugin-config", {
      name: "sandbox",
      values: { enabled: true, defaultPreset: "read-only" },
    });
    expect(saved.status).toBe(200);

    const res = await admin.post(
      "/api/projects/default_project/agents/default_agent/config/mcp-test",
      { name: "fx", config: { command: process.execPath, args: [FIXTURE] } },
    );
    expect(await res.json()).toMatchObject({ ok: true });
    expect(confined).toHaveLength(1);
    expect(confined[0]).toMatchObject({
      argv: [process.execPath, FIXTURE],
      policy: { mode: "read-only" },
    });
  });
});
