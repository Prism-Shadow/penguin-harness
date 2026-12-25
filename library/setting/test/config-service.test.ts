/**
 * Behavior tests for unified server configuration (`server-env`, `ConfigFile` /
 * `TomlConfigFile` / `YamlConfigFile`, and `Config` / `ConfigService`).
 *
 * - Given allowed core + deferred env vars (plus generic HOST/PORT), When checked, Then startup
 *   validation accepts them without error.
 * - Given any removed PENGUIN_* or MODELSCOPE_BRIDGE_URL env var, When checked, Then
 *   `assertNoRemovedServerEnv` throws `RemovedServerEnvError` naming the replacement.
 * - Given independent `TomlConfigFile` instances targeting the same `.project_config.toml` in
 *   the same process OR across multiple OS child processes, When they update different sections
 *   concurrently, Then OS + in-process locking serializes every write with zero lost sections
 *   and preserves unknown sections and mode `0600`.
 * - Given a corrupt TOML or YAML config file, When read or updated, Then `ConfigCorruptError`
 *   is thrown without overwriting the file on disk.
 * - Given `ConfigService` over `BootstrapConfig` + SQLite `Settings`, When DB overrides are
 *   absent or present, Then both the new `Config` methods and `COMPAT(0.3.0)` getters resolve
 *   consistently with HMR fallback semantics.
 */
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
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
  agentConfigFile,
  agentVaultConfigFile,
  ConfigCorruptError,
  projectConfigFile,
  TomlConfigFile,
} from "../src/config-file.js";
import { ConfigService } from "../src/config-service.js";

const execFileAsync = promisify(execFile);

const tempRoots: string[] = [];

async function makeTempRoot(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-config-service-"));
  tempRoots.push(dir);
  return dir;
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
    // Two separate instances pointing at the same canonical file must still serialize cleanly.
    const fileA = projectConfigFile(root, "alpha");
    const fileB = projectConfigFile(root, "alpha");
    await fs.mkdir(path.dirname(fileA.path), { recursive: true });
    await fs.writeFile(fileA.path, '[future_section]\nflag = "keep-me"\n', "utf8");

    const seen: Array<string | null> = [];
    const unsubscribe = fileA.watch((ev) => {
      if (ev.section === "command_policy") throw new Error("boom-watcher");
      seen.push(ev.section);
    });
    const seenAll: Array<string | null> = [];
    const unsubscribeAll = fileB.watch((ev) => {
      seenAll.push(ev.section);
    });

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
    // Even though fileA's watcher threw on command_policy, fileB's watcher still observed both in FIFO order.
    expect(seen).toEqual(["plugins"]);
    expect(seenAll).toEqual(["command_policy", "plugins"]);

    if (process.platform !== "win32") {
      const stat = await fs.stat(fileA.path);
      expect(stat.mode & 0o777).toBe(0o600);
    }
    // Lockfiles live under `<root>/.locks/`, never polluting the project directory.
    expect(await fs.readdir(path.dirname(fileA.path))).toEqual([".project_config.toml"]);
  });

  it("serializes concurrent multi-process writes via OS file lock with zero lost sections", async () => {
    const root = await makeTempRoot();
    const configPath = projectConfigFile(root, "multi").path;
    const lockDir = path.join(root, ".locks");
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, '[seed]\nowner = "root"\n', "utf8");

    const workerScript = path.join(root, "worker.mjs");
    const moduleUrl = new URL("../dist/config-file.js", import.meta.url).href;
    await fs.writeFile(
      workerScript,
      [
        `import { TomlConfigFile } from ${JSON.stringify(moduleUrl)};`,
        `const [filePath, lockDir, section] = process.argv.slice(2);`,
        `const file = new TomlConfigFile(filePath, { format: "project", mode: 0o600, lockDir });`,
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

    const finalTable = await new TomlConfigFile(configPath, {
      format: "project",
      lockDir,
    }).readTable();
    expect(finalTable?.seed).toEqual({ owner: "root" });
    for (const section of sections) {
      expect(finalTable?.[section]).toMatchObject({ writer: section });
    }
  });

  it("fails closed on corrupt TOML without overwriting the file", async () => {
    const root = await makeTempRoot();
    const file = projectConfigFile(root, "broken");
    const brokenText = "not valid = [toml\n";
    await fs.mkdir(path.dirname(file.path), { recursive: true });
    await fs.writeFile(file.path, brokenText, "utf8");

    await expect(file.readTable()).rejects.toBeInstanceOf(ConfigCorruptError);
    await expect(
      file.updateSection("plugins", () => ({ value: { all: {} }, result: null })),
    ).rejects.toBeInstanceOf(ConfigCorruptError);
    expect(await fs.readFile(file.path, "utf8")).toBe(brokenText);
  });

  it("preserves comments on Agent system_config.yaml and removes emptied .vault.toml", async () => {
    const root = await makeTempRoot();
    const yamlFile = agentConfigFile(root, "alpha", "writer");
    await fs.mkdir(path.dirname(yamlFile.path), { recursive: true });
    await fs.writeFile(yamlFile.path, "# Keep this header comment\nmodel_id: demo\n", "utf8");

    await yamlFile.updateDocument((doc) => {
      doc!.set("author", "user");
      return { result: true, changed: true };
    });

    const updatedYaml = await fs.readFile(yamlFile.path, "utf8");
    expect(updatedYaml).toContain("# Keep this header comment");
    expect(updatedYaml).toContain("author: user");

    const vaultFile = agentVaultConfigFile(root, "alpha", "writer");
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
});

describe("ConfigService (Config)", () => {
  it("resolves typed methods and COMPAT(0.3.0) getters consistently with DB overrides and HMR fallback", async () => {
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

      // HMR fallback when server_settings has no override yet
      expect(config.getPreviewOrigin()).toBe("https://legacy-preview.example");
      expect(config.previewOrigin).toBe("https://legacy-preview.example");
      expect(config.getPluginMarketUrl()).toBe("https://legacy-market.example/market.json");
      expect(config.pluginMarketUrl).toBe("https://legacy-market.example/market.json");
      expect(config.getUpdateCheckEnabled()).toBe(true);
      expect(config.getAuthConfig().seedAdminPassword).toBe("seed-password-1234");
      expect(config.seedAdminPassword).toBe("seed-password-1234");

      // DB overrides take precedence for both new methods and COMPAT(0.3.0) getters
      config.setPreviewOrigin("https://preview.example");
      config.setPluginMarketUrl(null);
      config.setUpdateCheckEnabled(false);

      expect(config.getPreviewOrigin()).toBe("https://preview.example");
      expect(config.previewOrigin).toBe("https://preview.example");
      expect(config.getPluginMarketUrl()).toBeNull();
      expect(config.pluginMarketUrl).toBeNull();
      expect(config.getUpdateCheckEnabled()).toBe(false);

      // Live runtime port update (written by listen callback) is reflected immediately
      runtime.port = 8123;
      expect(config.getBootstrap().port).toBe(8123);
      expect(config.port).toBe(8123);
      expect(config.projectFile("alpha").path).toBe(projectConfigFile(root, "alpha").path);
    } finally {
      db.close();
    }
  });
});
