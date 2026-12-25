/**
 * Scenarios:
 * - Given removed server env vars, When assertNoRemovedServerEnv runs, Then it throws
 *   RemovedServerEnvError naming each var and its replacement; allowed 4+3 env vars and
 *   generic HOST/PORT are accepted without error.
 * - Given CLI startup flags (--host, --port, --web-dist, --dev-app-port, --profile, --machine),
 *   When parseServerCliArgs runs, Then valid values parse and invalid ports/profiles throw.
 * - Given concurrent section updates to one .project_config.toml, When both run through
 *   ConfigFileCoordinator, Then both sections persist without clobbering each other or unknown
 *   sections, and mode 0600 is enforced on POSIX.
 * - Given a corrupt TOML or YAML config file, When ConfigFileCoordinator reads or updates it,
 *   Then it throws ConfigCorruptError and leaves the file untouched on disk.
 * - Given an Agent system_config.yaml with user comments, When updateYamlDocument modifies one
 *   key, Then comments and untouched keys remain intact.
 * - Given an emptied .vault.toml update with deleteFile=true, When updateTable completes, Then
 *   the file is removed.
 * - Given a throwing watcher alongside a healthy watcher, When a file commit succeeds, Then the
 *   commit stands and the healthy watcher still runs.
 * - Given ConfigService wired over runtime Config and ServerSettingsRepo, When settings exist in
 *   DB vs only on an older runtime Config (HMR Option B fallback), Then DB overrides win and
 *   auth policy exposes seedAdminPassword + TTL/renew without leaking value origin.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { wire } from "@prismshadow/penguin-core/kernel";
import type { Config } from "@prismshadow/penguin-library-http/host-ports";
import { ServerSettingsRepo } from "../src/repos/server-settings.js";
import {
  AUTH_SESSION_RENEW_MS_KEY,
  AUTH_SESSION_TTL_MS_KEY,
  ConfigService,
  DEFAULT_AUTH_SESSION_RENEW_MS,
  DEFAULT_AUTH_SESSION_TTL_MS,
} from "../src/config-service.js";
import { ConfigCorruptError, ConfigFileCoordinator } from "../src/config-file-coordinator.js";
import {
  RemovedServerEnvError,
  assertNoRemovedServerEnv,
  parseServerCliArgs,
} from "../src/server-env.js";

const tempDirs: string[] = [];

async function makeTempRoot(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-config-service-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("server-env validation and CLI flag parsing", () => {
  it("accepts the 4 core + 3 deferred env vars and ignores generic HOST/PORT", () => {
    expect(() =>
      assertNoRemovedServerEnv({
        PENGUIN_HOME: "/tmp/p",
        PENGUIN_TRUST_PROXY: "1",
        PENGUIN_SEED_ADMIN_PASSWORD: "secret-password",
        PENGUIN_CLI_ENTRY: "/opt/penguin/cli.js",
        PENGUIN_PORT_FILE: "/tmp/port",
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
        PENGUIN_WEB_DB: "/tmp/other.db",
        PENGUIN_UPDATE_CHECK: "off",
        MODELSCOPE_BRIDGE_URL: "https://example.test",
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(RemovedServerEnvError);
    const err = caught as RemovedServerEnvError;
    expect(err.entries.map((e) => e.name)).toEqual([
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
        "server",
        "--host",
        "0.0.0.0",
        "--port=7368",
        "--web-dist",
        "/opt/web",
        "--dev-app-port",
        "7365",
        "--profile=dev",
        "--machine",
      ]),
    ).toEqual({
      host: "0.0.0.0",
      port: 7368,
      webDist: "/opt/web",
      devAppPort: 7365,
      profile: "dev",
      machine: true,
    });
    expect(() => parseServerCliArgs(["--port", "abc"])).toThrow(/Invalid port/);
    expect(() => parseServerCliArgs(["--dev-app-port", "0"])).toThrow(/Invalid port/);
    expect(() => parseServerCliArgs(["--profile", "staging"])).toThrow(/Invalid --profile/);
  });
});

describe("ConfigFileCoordinator", () => {
  it("serializes concurrent section updates to .project_config.toml and preserves unknown sections", async () => {
    const root = await makeTempRoot();
    const coord = new ConfigFileCoordinator(root);
    const scope = { kind: "project" as const, projectId: "demo_project" };

    await coord.updateTable(scope, () => ({
      table: { name: "Demo", custom_section: { keep: true } },
      result: undefined,
      changed: true,
    }));

    const seen: string[] = [];
    coord.watch(scope, null, () => {
      throw new Error("boom watcher");
    });
    coord.watch(scope, null, (evt) => {
      seen.push(evt.section ?? "*");
    });

    await Promise.all([
      coord.updateSection(scope, "command_policy", async () => {
        await new Promise((r) => setTimeout(r, 15));
        return { value: { enabled: true }, result: true, changed: true };
      }),
      coord.updateSection(scope, "plugins", async () => {
        await new Promise((r) => setTimeout(r, 5));
        return { value: { all: { demo: "*" } }, result: true, changed: true };
      }),
    ]);

    const finalTable = await coord.readTable(scope);
    expect(finalTable?.name).toBe("Demo");
    expect(finalTable?.custom_section).toEqual({ keep: true });
    expect(finalTable?.command_policy).toEqual({ enabled: true });
    expect(finalTable?.plugins).toEqual({ all: { demo: "*" } });
    expect(seen).toEqual(["command_policy", "plugins"]);

    if (process.platform !== "win32") {
      const stat = await fs.stat(coord.resolvePath(scope));
      expect(stat.mode & 0o777).toBe(0o600);
    }
  });

  it("fails closed on corrupt TOML without overwriting the file", async () => {
    const root = await makeTempRoot();
    const coord = new ConfigFileCoordinator(root);
    const scope = { kind: "project" as const, projectId: "broken_proj" };
    const file = coord.resolvePath(scope);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const broken = "not = [valid toml\n";
    await fs.writeFile(file, broken, "utf8");

    await expect(coord.readTable(scope)).rejects.toBeInstanceOf(ConfigCorruptError);
    await expect(
      coord.updateSection(scope, "plugins", () => ({
        value: { all: {} },
        result: undefined,
        changed: true,
      })),
    ).rejects.toBeInstanceOf(ConfigCorruptError);
    expect(await fs.readFile(file, "utf8")).toBe(broken);
  });

  it("preserves comments on Agent system_config.yaml and removes emptied .vault.toml", async () => {
    const root = await makeTempRoot();
    const coord = new ConfigFileCoordinator(root);
    const agentScope = { kind: "agent" as const, projectId: "p1", agentId: "a1" };
    const yamlFile = coord.resolvePath(agentScope);
    await fs.mkdir(path.dirname(yamlFile), { recursive: true });
    await fs.writeFile(yamlFile, "# keep this comment\nname: Alpha\ncustom: 42\n", "utf8");

    await coord.updateYamlDocument(agentScope, (doc) => {
      doc!.set("name", "Beta");
      return { result: undefined, changed: true };
    });
    const updatedYaml = await fs.readFile(yamlFile, "utf8");
    expect(updatedYaml).toContain("# keep this comment");
    expect(updatedYaml).toContain("name: Beta");
    expect(updatedYaml).toContain("custom: 42");

    const vaultScope = { kind: "agent-vault" as const, projectId: "p1", agentId: "a1" };
    await coord.updateTable(vaultScope, () => ({
      table: { API_KEY: "secret" },
      result: undefined,
      changed: true,
    }));
    expect(await coord.readTable(vaultScope)).toEqual({ API_KEY: "secret" });
    await coord.updateTable(vaultScope, () => ({
      table: {},
      result: undefined,
      changed: true,
      deleteFile: true,
    }));
    expect(await coord.readTable(vaultScope)).toBeNull();
  });
});

describe("ConfigService", () => {
  it("resolves auth policy and server settings with DB overrides and HMR Option B fallback", async () => {
    const root = await makeTempRoot();
    const db = openDatabase(":memory:");
    try {
      const settings = wire(ServerSettingsRepo, { db });
      const runtimeConfig: Config = {
        root,
        host: "127.0.0.1",
        port: 7364,
        dbPath: ":memory:",
        webDist: "/tmp/web",
        previewOrigin: "https://legacy-preview.example.com",
        penguinGoOrigin: "https://legacy-go.example.com",
        modelscopeBridgeUrl: "https://legacy-ms.example.com/bridge",
        seedAdminPassword: "pinned-seed-password",
        authSessionTtlMs: DEFAULT_AUTH_SESSION_TTL_MS,
        authSessionRenewMs: DEFAULT_AUTH_SESSION_RENEW_MS,
        desktopToken: null,
        acceptOwnOrigin: false,
        portFile: null,
        trustProxy: true,
        pluginMarketUrl: "https://legacy-market.example.com/index.json",
      };
      const service = wire(ConfigService, { config: runtimeConfig, settings });
      service.setup();

      // Falls back to runtime bootstrap values when DB has no override (HMR Option B).
      expect(service.getAuthConfig()).toEqual({
        seedAdminPassword: "pinned-seed-password",
        authSessionTtlMs: DEFAULT_AUTH_SESSION_TTL_MS,
        authSessionRenewMs: DEFAULT_AUTH_SESSION_RENEW_MS,
      });
      expect(service.getPreviewOrigin()).toBe("https://legacy-preview.example.com");
      expect(service.getPenguinGoOrigin()).toBe("https://legacy-go.example.com");
      expect(service.getModelScopeBridgeUrl()).toBe("https://legacy-ms.example.com/bridge");
      expect(service.getPluginMarketUrl()).toBe("https://legacy-market.example.com/index.json");
      expect(service.getUpdateCheckEnabled()).toBe(true);

      // DB overrides take precedence without consumers caring about origin.
      settings.set(AUTH_SESSION_TTL_MS_KEY, JSON.stringify(60_000));
      settings.set(AUTH_SESSION_RENEW_MS_KEY, JSON.stringify(30_000));
      service.setPreviewOrigin("https://preview.new.example.com");
      service.setUpdateCheckEnabled(false);
      service.setPluginMarketUrl(null);

      expect(service.getAuthConfig()).toEqual({
        seedAdminPassword: "pinned-seed-password",
        authSessionTtlMs: 60_000,
        authSessionRenewMs: 30_000,
      });
      expect(service.getPreviewOrigin()).toBe("https://preview.new.example.com");
      expect(service.getUpdateCheckEnabled()).toBe(false);
      expect(service.getPluginMarketUrl()).toBeNull();
    } finally {
      db.close();
    }
  });
});
