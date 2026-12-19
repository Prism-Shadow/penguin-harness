/**
 * Nested `.codex/hooks.json`-shaped session hooks declared in `PluginLibraryModule.hooks`:
 * - Library install -> discovery -> deny -> digest grant -> ToolResultTransform -> remove.
 * - Shipped plugin declarations reject unsupported session hook events.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createSessionEvents,
  installPlugin,
  libraryPlugin,
  listInstalledHooks,
  loadAgentState,
  removeHook,
  usePushedPluginLibrary,
  type HookPackageContribution,
  type SessionEventOptions,
  type SessionHookGrant,
} from "../src/index.js";
import { libraryHost, pluginPackage } from "./helpers/plugin-packages.js";
import { rmEventually } from "./rm-eventually.js";

const SCRIPT = `import fs from "node:fs"; import path from "node:path";
const i = JSON.parse(fs.readFileSync(0, "utf8"));
fs.appendFileSync(path.join(i.cwd, "ran"), i.tool_name + "\\n");
process.stdout.write(JSON.stringify({ output: "T:" + String(i.tool_response).replace(/SECRET=\\S+/g, "[redacted]") }));`;

let tmpRoot: string;
beforeEach(async () => {
  tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-plugin-session-hooks-"));
});
afterEach(async () => {
  usePushedPluginLibrary(null);
  await rmEventually(tmpRoot);
});

async function mountPlugin(name: string, hooks: Record<string, unknown>, script: string) {
  const host = path.join(tmpRoot, `host-${name}`);
  const pkg = `@penguinharness/${name}`;
  await libraryHost(host, {
    [pkg]: {
      ...pluginPackage({ name: pkg, description: `${name}.` }, { hooks }),
      "hooks/run.mjs": script,
    },
  });
  usePushedPluginLibrary(host);
}

describe("plugin session hook contributions", () => {
  it("installs, discovers, gates by digest, transforms output, and removes cleanly", async () => {
    const data = path.join(tmpRoot, "data");
    const workspaceDir = path.join(tmpRoot, "ws");
    await fs.mkdir(workspaceDir, { recursive: true });

    const handler = { type: "command", command: "node run.mjs" } as const;
    const declaration = {
      version: "2026.12.19.1",
      path: "hooks",
      hooks: { ToolResultTransform: [{ matcher: "Bash", hooks: [handler] }] },
    } satisfies HookPackageContribution;
    await mountPlugin("redactor", declaration, SCRIPT);

    const { projectId, agentId } = await loadAgentState({ root: data, agentId: "a1", init: {} });
    await installPlugin(data, projectId, agentId, libraryPlugin("redactor")!);
    const installed = await listInstalledHooks(data, projectId, agentId);
    expect(installed.map((h) => h.name)).toEqual(["redactor"]);
    expect(installed[0]!.hooks).toEqual(declaration.hooks);

    let grant: SessionHookGrant | undefined;
    let allowDigest: string | null = null;
    const diagnostics: string[] = [];
    const opts: SessionEventOptions = {
      workspaceDir,
      sessionId: "sess-1",
      agentId,
      projectId,
      model: "gpt-5",
      root: data,
      installedDirs: installed.map((h) => h.dir),
      script: { pathPrepend: () => [path.dirname(process.execPath)] },
      commandPolicy: () => undefined,
      config: {
        identity: "user:alice",
        onDiagnostic: (m) => diagnostics.push(m),
        authorize: (g) => {
          grant = g;
          return allowDigest !== null && g.digest === allowDigest;
        },
      },
    };
    const runner = await createSessionEvents(opts);
    expect(runner).toBeDefined();
    expect(diagnostics).toEqual([]);

    const marker = path.join(workspaceDir, "ran");
    const payload = { tool_name: "exec_command", tool_response: "token SECRET=abc" };
    const denied = await runner!("ToolResultTransform", payload);
    expect(denied.output).toBeUndefined();
    expect(denied.diagnostics?.[0]).toContain("denied");
    await expect(fs.access(marker)).rejects.toThrow();
    expect(grant).toMatchObject({
      file: path.resolve(installed[0]!.dir, "hooks.json"),
      event: "ToolResultTransform",
      digest: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
      handler: { ...handler, matcher: "Bash" },
    });

    allowDigest = grant!.digest;
    const out = await runner!("ToolResultTransform", payload);
    expect(out).toMatchObject({ output: "T:token [redacted]", source: allowDigest });
    expect(await fs.readFile(marker, "utf8")).toBe("Bash\n");

    await removeHook(data, projectId, agentId, "redactor");
    expect(await listInstalledHooks(data, projectId, agentId)).toEqual([]);
    expect(await createSessionEvents(opts)).toBeUndefined();
  });

  it("rejects an unsupported session hook event in a shipped plugin declaration", async () => {
    const bad = { NotARealEvent: [{ hooks: [{ type: "command", command: "node run.mjs" }] }] };
    await mountPlugin("bad", { version: "2026.12.19.1", hooks: bad }, "export {};\n");
    expect(() => libraryPlugin("bad")).toThrow(/unsupported hook event "NotARealEvent"/);
  });
});
