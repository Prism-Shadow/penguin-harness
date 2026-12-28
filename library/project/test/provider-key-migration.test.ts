/**
 * The one-time migration of API keys from single models to their group (provider-key-migration.ts).
 * - Given models of one group holding the same key, when the App starts, then the key is the
 *   group's, dated by the latest of theirs, and each of them still runs on it. The file's
 *   comments, unknown fields and line endings stay, and so do its other lines.
 * - Given a group whose models hold different keys, or that has a key already, when the App
 *   starts, then the file is the one it was.
 * - Given a model on another host, or in `custom`, then it keeps its key to itself.
 * - Given a model without a key that runs on another key from the environment, that its server
 *   takes without one, or whose requests go to another host than the keyed models', then the
 *   group gets no key. The same holds for a file from before group settings, and for "Restore
 *   defaults", which still saves a key that only a model it deletes holds.
 * - Given a Project the migration finished, when the user gives one model a key of its own and
 *   the App starts again, then the key stays on that model.
 * - Given a write that fails, or a start cut short after the write, then the next start finishes
 *   the migration with the same result.
 * - Given the file is saved while it is being migrated, then that save is kept and its keys are
 *   the ones that move; a file that never stops changing is left to the next start.
 * - Given a file laid out so that the edit does not hold, or that does not parse, then it is left
 *   as it is. Nothing logged or thrown holds a key.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  effectiveConnection,
  parseProjectConfigToml,
  projectConfigFromTable,
  projectConfigPath,
} from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import type {
  ProjectDataMigrationRow,
  ProjectDataMigrations,
} from "@prismshadow/penguin-library-setting";
import { ProjectConfigService } from "../src/project-config-service.js";
import {
  PROVIDER_KEYS_MIGRATION,
  migrateProviderKeysOnce,
  moveRowKeysToProviders,
} from "../src/provider-key-migration.js";
import { makeTempRoot } from "./helpers.js";

const P = "provider_keys";
const KEY = "sk-shared-0123456789";
const OTHER = "sk-other-9876543210";

/** The ledger as the server keeps it (project_data_migrations), in memory. */
function memoryLedger(): ProjectDataMigrations {
  const rows = new Map<string, ProjectDataMigrationRow>();
  const key = (name: string, projectId: string) => `${name}\u0000${projectId}`;
  return {
    get: (name, projectId) => rows.get(key(name, projectId)) ?? null,
    begin: (name, projectId, at) => {
      if (!rows.has(key(name, projectId)))
        rows.set(key(name, projectId), { begunAt: at, finishedAt: null });
    },
    finish: (name, projectId, at) => {
      const row = rows.get(key(name, projectId)) ?? { begunAt: at, finishedAt: null };
      rows.set(key(name, projectId), { ...row, finishedAt: row.finishedAt ?? at });
    },
  };
}

/** A `[[models]]` row in TOML. */
const row = (provider: string, modelId: string, ...extra: string[]): string =>
  ["[[models]]", `provider = "${provider}"`, `model_id = "${modelId}"`, ...extra, ""].join("\n");
const file = (...parts: string[]): string => ["[providers]", "", ...parts].join("\n");

/** Each model's key as the resolver answers it for the file. */
function keysInUse(source: string): Record<string, string | undefined> {
  const cfg = projectConfigFromTable("test", parseProjectConfigToml(source));
  return Object.fromEntries(
    cfg.models.map((m) => [
      `${m.provider}/${m.model_id}`,
      effectiveConnection(
        {
          provider: m.provider,
          modelId: m.model_id,
          baseUrl: m.base_url,
          clientType: m.client_type,
          apiKey: m.api_key,
        },
        {
          baseUrl: cfg.providers?.[m.provider]?.base_url,
          clientType: cfg.providers?.[m.provider]?.client_type,
          apiKey: cfg.providers?.[m.provider]?.api_key,
        },
      ).apiKey,
    ]),
  );
}

describe("moving a file's row keys to their groups", () => {
  it("moves the key every keyed model of a group shares, and leaves every other line as it was", () => {
    const source = [
      "# My models. Do not touch!",
      'name = "Lab"',
      "",
      "[providers.openrouter]",
      'base_url = "https://openrouter.ai/api/v1" # the gateway',
      "",
      "# --- models ---",
      "[[models]]",
      'provider = "deepseek"',
      'model_id = "deepseek-flash"',
      `api_key = "${KEY}" # from the team vault`,
      'created_at = "2026-05-01T00:00:00.000Z"',
      'my_note = "kept"',
      "",
      "[[models]]",
      'provider = "deepseek"',
      'model_id = "deepseek-v4-pro"',
      `api_key = '${KEY}'`,
      'created_at = "2026-06-01T00:00:00.000Z"',
      "",
      row("deepseek", "deepseek-search"),
      row("openrouter", "z-ai/glm-5.3", `api_key = "${OTHER}"`),
    ].join("\r\n");
    const edited = moveRowKeysToProviders(source.replace(/\r?\n/g, "\r\n"), {});
    expect(edited?.split("\r\n")).toEqual(
      [
        "# My models. Do not touch!",
        'name = "Lab"',
        "",
        "[providers.openrouter]",
        `api_key = "${OTHER}"`,
        'base_url = "https://openrouter.ai/api/v1" # the gateway',
        "",
        "[providers.deepseek]",
        `api_key = "${KEY}"`,
        'created_at = "2026-06-01T00:00:00.000Z"',
        "",
        "# --- models ---",
        "[[models]]",
        'provider = "deepseek"',
        'model_id = "deepseek-flash"',
        "# from the team vault",
        'my_note = "kept"',
        "",
        "[[models]]",
        'provider = "deepseek"',
        'model_id = "deepseek-v4-pro"',
        "",
        row("deepseek", "deepseek-search"),
        row("openrouter", "z-ai/glm-5.3"),
      ].flatMap((part) => part.split("\n")),
    );
    expect(keysInUse(edited!)).toEqual({
      "deepseek/deepseek-flash": KEY,
      "deepseek/deepseek-v4-pro": KEY,
      "deepseek/deepseek-search": KEY,
      "openrouter/z-ai/glm-5.3": OTHER,
    });
    expect(moveRowKeysToProviders(edited!, {})).toBeNull();
  });

  it("moves nothing where a group's models hold different keys, or the group has one", () => {
    expect(
      moveRowKeysToProviders(
        file(
          row("deepseek", "a", `api_key = "${KEY}"`),
          row("deepseek", "b", `api_key = "${KEY}"`),
          row("deepseek", "c", `api_key = "${OTHER}"`),
          row("deepseek", "keyless"),
        ),
        {},
      ),
    ).toBeNull();
    expect(
      moveRowKeysToProviders(
        [
          "[providers.deepseek]",
          `api_key = "${OTHER}"`,
          "",
          row("deepseek", "a", `api_key = "${KEY}"`),
        ].join("\n"),
        {},
      ),
    ).toBeNull();
  });

  it("leaves a key on a model of another host, and every key of custom", () => {
    const away = row(
      "deepseek",
      "away",
      'base_url = "https://proxy.example/v1"',
      `api_key = "${OTHER}"`,
    );
    const custom = row(
      "custom",
      "mine",
      'base_url = "https://mine.example/v1"',
      `api_key = "${KEY}"`,
    );
    const edited = moveRowKeysToProviders(
      file(
        away,
        custom,
        row("custom", "bare", `api_key = "${KEY}"`),
        row("deepseek", "a", `api_key = "${KEY}"`),
      ),
      {},
    );
    expect(edited).toContain(away);
    expect(edited).toContain(custom);
    expect(keysInUse(edited!)).toEqual({
      "deepseek/away": OTHER,
      "custom/mine": KEY,
      "custom/bare": KEY,
      "deepseek/a": KEY,
    });
    expect(Object.keys(parseProjectConfigToml(edited!).providers as object)).toEqual(["deepseek"]);
  });

  it("gives a group no key where a model without one runs on another from the environment", () => {
    const source = file(
      row("deepseek", "deepseek-flash", `api_key = "${KEY}"`),
      row("deepseek", "deepseek-v4-pro"),
    );
    expect(moveRowKeysToProviders(source, { DEEPSEEK_API_KEY: OTHER })).toBeNull();
    expect(moveRowKeysToProviders(source, { DEEPSEEK_API_KEY: KEY })).not.toBeNull();
    expect(moveRowKeysToProviders(source, {})).not.toBeNull();
  });

  it("gives a group no key where a model without one is served without a key", () => {
    const vllm = ["[providers.vllm]", 'base_url = "http://10.0.0.5:8000/v1"'];
    const source = [
      ...[...vllm, 'client_type = "openai-chat-vllm-adapter"', ""],
      row("vllm", "guarded", `api_key = "${KEY}"`),
      row("vllm", "open"),
    ].join("\n");
    expect(moveRowKeysToProviders(source, {})).toBeNull();
  });

  it("gives a group no key where a model without one sends its requests to another host", () => {
    // A group with no base URL: each protocol's client goes to its own vendor's endpoint.
    const source = file(
      row("my-lab", "claude-opus-5", 'client_type = "anthropic"', `api_key = "${KEY}"`),
      row("my-lab", "gemini-3.8-pro", 'client_type = "google-genai"'),
    );
    expect(moveRowKeysToProviders(source, {})).toBeNull();
  });

  it("leaves a file it cannot edit in place, and names no key about one that does not parse", () => {
    const inline = `providers = {}\nmodels = [{ provider = "deepseek", model_id = "a", api_key = "${KEY}" }]\n`;
    expect(moveRowKeysToProviders(inline, {})).toBe("unedited");
    let message = "";
    try {
      moveRowKeysToProviders(`api_key = "${KEY}" = broken`, {});
    } catch (err) {
      message = String(err);
    }
    expect(message).not.toBe("");
    expect(message).not.toContain(KEY);
  });
});

describe("the provider-key migration of a Project", () => {
  let root: string;
  let logged: string;

  beforeEach(async () => {
    root = await makeTempRoot();
    vi.stubEnv("DEEPSEEK_API_KEY", "");
    logged = "";
    for (const level of ["log", "warn", "error"] as const) {
      vi.spyOn(console, level).mockImplementation((...args) => void (logged += args.join(" ")));
    }
  });
  afterEach(async () => {
    expect(logged).not.toMatch(/sk-(shared|other)/);
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await fs.rm(root, { recursive: true, force: true });
  });

  const SOURCE = file(
    "# kept",
    row("deepseek", "deepseek-flash", "max_output_tokens = 1000", `api_key = "${KEY}"`),
    row("deepseek", "deepseek-v4-pro", "max_output_tokens = 1000", `api_key = "${KEY}"`),
  );
  const read = () => fs.readFile(projectConfigPath(root, P), "utf8");
  async function write(text: string): Promise<void> {
    await fs.mkdir(path.dirname(projectConfigPath(root, P)), { recursive: true });
    await fs.writeFile(projectConfigPath(root, P), text, "utf8");
  }
  const start = async (ledger: ProjectDataMigrations) => {
    const svc = wire(ProjectConfigService, { paths: { root }, dataMigrations: ledger });
    await svc.migrateStoredConfigs();
    return svc;
  };

  it("runs once: the group has the key, and a key given to one model later stays on it", async () => {
    await write(SOURCE);
    const ledger = memoryLedger();
    const svc = await start(ledger);
    expect(await svc.getGroupBalanceKey(P, "deepseek")).toBe(KEY);
    const migrated = await read();
    expect(migrated).toContain("# kept");
    expect(migrated.split(KEY)).toHaveLength(2);
    if (process.platform !== "win32") {
      expect((await fs.stat(projectConfigPath(root, P))).mode & 0o777).toBe(0o600);
    }

    const later = migrated
      .replace(`api_key = "${KEY}"\n`, "")
      .replace('model_id = "deepseek-flash"', `model_id = "deepseek-flash"\napi_key = "${OTHER}"`);
    await write(later);
    await start(ledger);
    expect(await read()).toBe(later);
  });

  it("holds for a file from before group settings: a model on the environment's key stays on it", async () => {
    const old = [
      row("deepseek", "deepseek-flash", `api_key = "${KEY}"`),
      row("deepseek", "deepseek-v4-pro"),
      row("deepseek", "away", 'base_url = "https://proxy.example/v1"', `api_key = "${KEY}"`),
    ].join("\n");
    const before = keysInUse(old);
    vi.stubEnv("DEEPSEEK_API_KEY", OTHER);
    await write(old);
    await start(memoryLedger());
    expect(keysInUse(await read())).toMatchObject(before);
    // With no other key in the environment, the group gets the one its keyed model has.
    vi.stubEnv("DEEPSEEK_API_KEY", "");
    await write(old);
    await start(memoryLedger());
    expect(keysInUse(await read())).toMatchObject({ ...before, "deepseek/deepseek-v4-pro": KEY });
  });

  it("holds for Restore defaults, for the key of a model it deletes as well", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", OTHER);
    const restored = async (...rows: string[]) => {
      await write(file(...rows));
      const svc = wire(ProjectConfigService, { paths: { root } });
      await svc.syncPresets(P, "restore");
      return keysInUse(await read());
    };
    expect(
      await restored(
        row("deepseek", "deepseek-flash", `api_key = "${KEY}"`),
        row("deepseek", "deepseek-v4-pro"),
      ),
    ).toMatchObject({ "deepseek/deepseek-flash": KEY, "deepseek/deepseek-v4-pro": undefined });
    // The other models run on the environment's key: they stay on it, and the key goes with its model.
    const only = row("deepseek", "deepseek-v4-flash", `api_key = "${KEY}"`);
    expect(await restored(only)).toMatchObject({ "deepseek/deepseek-flash": undefined });
    // With none in the environment the key becomes the group's.
    vi.stubEnv("DEEPSEEK_API_KEY", "");
    expect(await restored(only)).toMatchObject({ "deepseek/deepseek-flash": KEY });
  });

  it("keeps a save made while it runs, and moves the keys that save holds", async () => {
    const newer = SOURCE.replaceAll(KEY, OTHER).replace("# kept", "# saved meanwhile");
    const disk = { text: SOURCE, saves: [newer] };
    const deps = {
      projectId: P,
      // The user's editor saves right after each of the migration's first reads.
      read: async () => {
        const seen = disk.text;
        disk.text = disk.saves.shift() ?? disk.text;
        return seen;
      },
      write: async (text: string) => void (disk.text = text),
      env: {},
      now: () => "2026-12-23T00:00:00.000Z",
    };
    const ledger = memoryLedger();
    await migrateProviderKeysOnce({ ...deps, ledger });
    expect(disk.text).toContain("# saved meanwhile");
    expect(keysInUse(disk.text)).toEqual(keysInUse(newer));
    expect(ledger.get(PROVIDER_KEYS_MIGRATION, P)?.finishedAt).not.toBeNull();

    let saves = 0;
    const restless = memoryLedger();
    const writes: string[] = [];
    await expect(
      migrateProviderKeysOnce({
        ...deps,
        ledger: restless,
        read: async () => `${SOURCE}\n# save ${(saves += 1)}`,
        write: async (text) => void writes.push(text),
      }),
    ).rejects.toThrow("kept changing");
    expect(writes).toEqual([]);
    expect(restless.get(PROVIDER_KEYS_MIGRATION, P)?.finishedAt).toBeNull();
  });

  it("finishes at the next start after a write that failed, or a stop before it was recorded", async () => {
    let stored = SOURCE;
    const ledger = memoryLedger();
    const deps = {
      ledger,
      projectId: P,
      read: async () => stored,
      env: {},
      now: () => "2026-12-23T00:00:00.000Z",
    };
    const fails = async () => Promise.reject(new Error("disk full"));
    await expect(migrateProviderKeysOnce({ ...deps, write: fails })).rejects.toThrow("disk full");
    expect(ledger.get(PROVIDER_KEYS_MIGRATION, P)?.finishedAt).toBeNull();

    await expect(
      migrateProviderKeysOnce({
        ...deps,
        write: async (text) => {
          stored = text;
          throw new Error("stopped here");
        },
      }),
    ).rejects.toThrow("stopped here");
    const written = stored;
    await migrateProviderKeysOnce({ ...deps, write: fails });
    expect(stored).toBe(written);
    expect(keysInUse(stored)).toEqual(keysInUse(SOURCE));
    expect(ledger.get(PROVIDER_KEYS_MIGRATION, P)?.finishedAt).not.toBeNull();
  });
});
