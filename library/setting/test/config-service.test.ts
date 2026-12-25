/**
 * Behavior tests for unified server configuration (`server-env`, `ConfigFile` /
 * `TomlConfigFile` / `YamlConfigFile`, and Scope-driven `Config` / `ConfigService`).
 *
 * - Given allowed core + deferred env vars (plus generic HOST/PORT), When checked, Then startup
 *   validation accepts them without error.
 * - Given any removed PENGUIN_* or MODELSCOPE_BRIDGE_URL env var, When checked, Then
 *   `assertNoRemovedServerEnv` throws `RemovedServerEnvError` naming the replacement.
 * - Given independent `TomlConfigFile` instances targeting the same file in the same process
 *   OR across 4 OS child processes, When they update different sections concurrently, Then OS
 *   and in-process locking serialize every write with zero lost sections, preserving unknown
 *   sections and mode `0600`.
 * - Given a corrupt TOML or YAML config file, When read or updated, Then `ConfigCorruptError`
 *   is thrown without overwriting the file on disk.
 * - Given `ConfigService` with mounted TOML/YAML backends along a Scope prefix chain
 *   (`[]` -> `["projects", "alpha"]` -> `["projects", "alpha", "agents", "writer"]`), When
 *   callers read via `get`, `inspect`, `at(scope)`, and subscribe via `onDidChange`, Then
 *   inheritance, targeted updates, `COMPAT(0.3.0)` getters, and prefix change notifications work
 *   uniformly without domain-specific methods on `Config`.
 */
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import {
  parseProjectConfigToml,
  projectConfigPath,
  renderProjectConfigToml,
  systemConfigPath,
  agentVaultPath,
} from "@prismshadow/penguin-core";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { wire } from "@prismshadow/penguin-core/kernel";
import type { BootstrapConfig } from "@prismshadow/penguin-library-http/host-ports";
import { ServerSettingsRepo } from "../src/repos/server-settings.js";
import {
  assertNoRemovedServerEnv,
  parseServerCliArgs,
  RemovedServerEnvError,
} from "../src/server-env.js";
import {
  ConfigCorruptError,
  configLockDir,
  ConfigValidationError,
  TomlConfigFile,
  YamlConfigFile,
} from "../src/config-file.js";
import { ConfigService } from "../src/config-service.js";

const execFileAsync = promisify(execFile);

const tempRoots: string[] = [];

async function makeTempRoot(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-config-service-"));
  tempRoots.push(dir);
  return dir;
}

function makeProjectFile(root: string, projectId: string): TomlConfigFile {
  return new TomlConfigFile(projectConfigPath(root, projectId), {
    parse: parseProjectConfigToml,
    render: renderProjectConfigToml,
    mode: 0o600,
    lockDir: configLockDir(root),
  });
}

afterEach(async () => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("server-env validation and CLI arg parsing", () => {
  it("accepts the 4 core + 3 deferred env vars and ignores generic HOST/PORT", () => {
    expect(() =>
      assertNoRemovedServerEnv({
        PENGUIN_HOME: "/tmp/p",
        PENGUIN_TRUST_PROXY: "1",
        PENGUIN_SEED_ADMIN_PASSWORD: "secret-password-1234",
        PENGUIN_CLI_ENTRY: "/opt/penguin/dist/penguin.js",
        PENGUIN_PORT_FILE: "/tmp/p/port",
        PENGUIN_SUPERVISED: "1",
        PENGUIN_SERVE_CHILD: "1",
        HOST: "0.0.0.0",
        PORT: "9999",
      }),
    ).not.toThrow();
  });

  it("rejects removed server env vars with RemovedServerEnvError and guidance", () => {
    let caught: unknown;
    try {
      assertNoRemovedServerEnv({
        PENGUIN_HOME: "/tmp/p",
        PENGUIN_WEB_DB: "/tmp/other.db",
        PENGUIN_UPDATE_CHECK: "off",
        MODELSCOPE_BRIDGE_URL: "https://example.test",
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(RemovedServerEnvError);
    const err = caught as RemovedServerEnvError;
    expect(err.entries.map((entry) => entry.name)).toEqual([
      "PENGUIN_WEB_DB",
      "MODELSCOPE_BRIDGE_URL",
      "PENGUIN_UPDATE_CHECK",
    ]);
    expect(err.message).toContain("PENGUIN_WEB_DB");
    expect(err.message).toContain("PENGUIN_UPDATE_CHECK");
  });

  it("parses valid server CLI flags and rejects invalid port or profile values", () => {
    expect(
      parseServerCliArgs([
        "--host",
        "0.0.0.0",
        "--port=7368",
        "--web-dist",
        "/srv/web",
        "--dev-app-port",
        "7365",
        "--profile",
        "dev",
        "--machine",
      ]),
    ).toEqual({
      host: "0.0.0.0",
      port: 7368,
      webDist: "/srv/web",
      devAppPort: 7365,
      profile: "dev",
      machine: true,
    });

    expect(() => parseServerCliArgs(["--port", "abc"])).toThrow(/Invalid port/);
    expect(() => parseServerCliArgs(["--dev-app-port", "0"])).toThrow(/--dev-app-port/);
    expect(() => parseServerCliArgs(["--profile", "staging"])).toThrow(/--profile/);
  });
});

describe("ConfigFile (TomlConfigFile / YamlConfigFile)", () => {
  it("serializes concurrent writes across independent TomlConfigFile instances and preserves unknown sections", async () => {
    const root = await makeTempRoot();
    const fileA = makeProjectFile(root, "alpha");
    const fileB = makeProjectFile(root, "alpha");
    await fs.mkdir(path.dirname(fileA.path), { recursive: true });
    await fs.writeFile(fileA.path, '[future_section]\nflag = "keep-me"\n', "utf8");

    const seen: Array<string | null> = [];
    const unsubscribe = fileA.watch((ev) => {
      if (ev.section === "command_policy") throw new Error("boom-watcher");
      seen.push(ev.section);
    }, null);
    const seenAll: Array<string | null> = [];
    const unsubscribeAll = fileB.watch((ev) => {
      seenAll.push(ev.section);
    }, null);

    await Promise.all([
      fileA.updateSection("command_policy", async () => {
        await new Promise((r) => setTimeout(r, 25));
        return { value: { enabled: true }, result: true };
      }),
      fileB.updateSection("plugins", async () => {
        await new Promise((r) => setTimeout(r, 5));
        return { value: { all: { demo: "*" } }, result: true };
      }),
    ]);

    unsubscribe();
    unsubscribeAll();

    const finalTable = await fileA.readTable();
    expect(finalTable?.future_section).toEqual({ flag: "keep-me" });
    expect(finalTable?.command_policy).toEqual({ enabled: true });
    expect(finalTable?.plugins).toEqual({ all: { demo: "*" } });
    expect(seen).toEqual(["plugins"]);
    expect(seenAll).toEqual(["command_policy", "plugins"]);

    if (process.platform !== "win32") {
      const stat = await fs.stat(fileA.path);
      expect(stat.mode & 0o777).toBe(0o600);
    }
    expect(await fs.readdir(path.dirname(fileA.path))).toEqual([".project_config.toml"]);
  });

  it("serializes concurrent multi-process writes via OS file lock with zero lost sections", async () => {
    const root = await makeTempRoot();
    const configPath = projectConfigPath(root, "multi");
    const lockDir = configLockDir(root);
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, '[seed]\nowner = "root"\n', "utf8");

    const workerScript = path.join(root, "worker.mjs");
    const moduleUrl = new URL("../dist/config-file.js", import.meta.url).href;
    await fs.writeFile(
      workerScript,
      [
        `import { TomlConfigFile } from ${JSON.stringify(moduleUrl)};`,
        `const [filePath, lockDir, section] = process.argv.slice(2);`,
        `const file = new TomlConfigFile(filePath, { mode: 0o600, lockDir });`,
        `await file.updateSection(section, async () => {`,
        `  await new Promise((r) => setTimeout(r, 20));`,
        `  return { value: { writer: section, pid: process.pid }, result: true };`,
        `});`,
      ].join("\n"),
      "utf8",
    );

    const sections = ["proc_a", "proc_b", "proc_c", "proc_d"];
    await Promise.all(
      sections.map((section) =>
        execFileAsync(process.execPath, [workerScript, configPath, lockDir, section]),
      ),
    );

    const finalTable = await new TomlConfigFile(configPath, { lockDir }).readTable();
    expect(finalTable?.seed).toEqual({ owner: "root" });
    for (const section of sections) {
      expect(finalTable?.[section]).toMatchObject({ writer: section });
    }
  });

  it("fails closed on corrupt TOML without overwriting the file", async () => {
    const root = await makeTempRoot();
    const file = makeProjectFile(root, "broken");
    const brokenText = "not valid = [toml\n";
    await fs.mkdir(path.dirname(file.path), { recursive: true });
    await fs.writeFile(file.path, brokenText, "utf8");

    await expect(file.readTable()).rejects.toBeInstanceOf(ConfigCorruptError);
    await expect(
      file.updateSection("plugins", () => ({ value: { all: {} }, result: null })),
    ).rejects.toBeInstanceOf(ConfigCorruptError);
    expect(await fs.readFile(file.path, "utf8")).toBe(brokenText);
  });

  it("preserves comments on YAML updates and removes emptied TOML vault files", async () => {
    const root = await makeTempRoot();
    const yamlFile = new YamlConfigFile(systemConfigPath(root, "alpha", "writer"), {
      lockDir: configLockDir(root),
    });
    await fs.mkdir(path.dirname(yamlFile.path), { recursive: true });
    await fs.writeFile(yamlFile.path, "# Keep this header comment\nmodel_id: demo\n", "utf8");

    await yamlFile.update("author", "user");

    const updatedYaml = await fs.readFile(yamlFile.path, "utf8");
    expect(updatedYaml).toContain("# Keep this header comment");
    expect(updatedYaml).toContain("author: user");
    expect(yamlFile.get("author")).toBe("user");

    const vaultFile = new TomlConfigFile(agentVaultPath(root, "alpha", "writer"), {
      mode: 0o600,
      lockDir: configLockDir(root),
    });
    await vaultFile.updateTable(() => ({
      table: { API_TOKEN: "secret" },
      result: undefined,
      changed: true,
    }));
    expect(await vaultFile.readTable()).toEqual({ API_TOKEN: "secret" });

    await vaultFile.updateTable(() => ({
      table: {},
      result: undefined,
      changed: true,
      deleteFile: true,
    }));
    expect(await vaultFile.readTable()).toBeNull();
  });

  it("rejects dotted descent into existing scalars or arrays and respects followSymlinks=false", async () => {
    const root = await makeTempRoot();
    const tomlFile = new TomlConfigFile(path.join(root, "config.toml"), {
      lockDir: configLockDir(root),
    });
    await tomlFile.updateTable(() => ({
      table: { models: [{ name: "a" }], scalar: "keep" },
      result: undefined,
    }));

    await expect(tomlFile.update("models.0.name", "b")).rejects.toBeInstanceOf(
      ConfigValidationError,
    );
    await expect(tomlFile.update("scalar.child", "b")).rejects.toBeInstanceOf(
      ConfigValidationError,
    );
    expect(await tomlFile.readTable()).toEqual({ models: [{ name: "a" }], scalar: "keep" });

    if (process.platform !== "win32") {
      const target = path.join(root, "shared-template.toml");
      const link = path.join(root, "org_config.toml");
      await fs.writeFile(target, 'name = "template"\n', "utf8");
      await fs.symlink(target, link);

      const noFollow = new TomlConfigFile(link, {
        lockDir: configLockDir(root),
        followSymlinks: false,
      });
      await noFollow.update("name", "local-override");

      expect((await fs.lstat(link)).isSymbolicLink()).toBe(false);
      expect(await fs.readFile(target, "utf8")).toBe('name = "template"\n');
      expect(noFollow.get("name")).toBe("local-override");
    }
  });
});

describe("ConfigService (Scope-driven Config)", () => {
  it("merges values along Scope prefix chains, supports at(scope) and onDidChange, and preserves COMPAT(0.3.0) getters", async () => {
    const root = await makeTempRoot();
    const db = openDatabase(":memory:");
    try {
      const settings = wire(ServerSettingsRepo, { db });
      const runtime: BootstrapConfig = {
        root,
        host: "127.0.0.1",
        port: 7364,
        dbPath: ":memory:",
        webDist: "/tmp/web",
        previewOrigin: "https://legacy-preview.example",
        penguinGoOrigin: "https://go.penguin.ooo",
        modelscopeBridgeUrl: "https://go.penguin.ooo/modelscope",
        seedAdminPassword: "seed-password-1234",
        authSessionTtlMs: 30 * 24 * 60 * 60 * 1000,
        authSessionRenewMs: 29 * 24 * 60 * 60 * 1000,
        desktopToken: null,
        portFile: null,
        trustProxy: true,
        pluginMarketUrl: "https://legacy-market.example/market.json",
        cliEntry: "/opt/penguin/dist/penguin.js",
      };
      const config = wire(ConfigService, { runtime, settings });
      config.setup();

      // Mount project (TOML) and agent (YAML) scopes without Config knowing their paths
      const unmountProject = config.mount((scope) =>
        scope.length === 2 && scope[0] === "projects" ? makeProjectFile(root, scope[1]!) : null,
      );
      const unmountAgent = config.mount((scope) =>
        scope.length === 4 && scope[0] === "projects" && scope[2] === "agents"
          ? new YamlConfigFile(systemConfigPath(root, scope[1]!, scope[3]!), {
              lockDir: configLockDir(root),
            })
          : null,
      );

      // HMR fallback when server_settings has no override yet
      expect(config.get("preview_origin")).toBe("https://legacy-preview.example");
      expect(config.previewOrigin).toBe("https://legacy-preview.example");
      expect(config.get("plugin_market_url")).toBe("https://legacy-market.example/market.json");
      expect(config.pluginMarketUrl).toBe("https://legacy-market.example/market.json");
      expect(config.get("seed_admin_password")).toBe("seed-password-1234");
      expect(config.seedAdminPassword).toBe("seed-password-1234");

      const projectScope = ["projects", "alpha"] as const;
      const agentScope = ["projects", "alpha", "agents", "writer"] as const;
      const agentCfg = config.at(agentScope);

      const affectedAgent: Array<string | null> = [];
      const unsub = agentCfg.onDidChange((ev) => {
        if (ev.affects("timeout_ms", agentScope)) affectedAgent.push(ev.key);
      });

      // Server -> Project -> Agent inheritance chain
      await config.update("timeout_ms", 10_000);
      expect(agentCfg.get<number>("timeout_ms")).toBe(10_000);

      await config.update("timeout_ms", 20_000, projectScope);
      expect(agentCfg.get<number>("timeout_ms")).toBe(20_000);

      await agentCfg.update("timeout_ms", 30_000);
      expect(agentCfg.get<number>("timeout_ms")).toBe(30_000);

      const inspected = agentCfg.inspect("timeout_ms");
      expect(inspected.value).toBe(30_000);
      expect(inspected.layers).toEqual([
        { scope: [], value: 10_000 },
        { scope: ["projects", "alpha"], value: 20_000 },
        { scope: ["projects", "alpha", "agents", "writer"], value: 30_000 },
      ]);
      expect(affectedAgent).toEqual(["timeout_ms", "timeout_ms", "timeout_ms"]);

      // Unmounted scopes fail closed instead of inventing files on disk
      await expect(config.update("x", 1, ["unknown", "scope"])).rejects.toBeInstanceOf(
        ConfigValidationError,
      );

      // Root DB overrides take precedence for COMPAT(0.3.0) getters too
      await config.update("preview_origin", "https://preview.example");
      await config.update("plugin_market_url", null);
      expect(config.previewOrigin).toBe("https://preview.example");
      expect(config.pluginMarketUrl).toBeNull();

      // Live runtime port update is reflected immediately, and bootstrap keys reject persisted updates
      runtime.port = 8123;
      expect(config.get("port")).toBe(8123);
      expect(config.port).toBe(8123);
      await expect(config.update("port", 9999)).rejects.toBeInstanceOf(ConfigValidationError);

      // Invalid or non-string preview_origin normalizes safely to null
      await config.update("preview_origin", "not a url");
      expect(config.get("preview_origin")).toBeNull();
      expect(config.previewOrigin).toBeNull();
      await config.update("preview_origin", true);
      expect(config.get("preview_origin")).toBeNull();
      expect(config.previewOrigin).toBeNull();

      unsub();
      unmountAgent();
      unmountProject();
      config.dispose();
    } finally {
      db.close();
    }
  });
});
