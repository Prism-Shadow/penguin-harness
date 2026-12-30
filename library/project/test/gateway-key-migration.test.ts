/**
 * A gateway's key stored without its address (library/project gateway-key-migration.ts).
 *
 * - Given a table with the key alone and rows that each store the catalog's address, the table takes
 *   the catalog's connection and the rows follow it; a row on another protocol keeps that.
 * - Given all the catalog's models of any built-in gateway, some of them on another path of its
 *   host, each has the key afterwards and runs where it ran, on the protocol it had.
 * - Given no rows yet, the table takes the connection too, for the models added next.
 * - Given a row on another host, or without an address of its own, nothing moves.
 * - Given a group without a key, one with an address, or a vendor's, nothing moves.
 * - Given a file without the fault, a start leaves it byte for byte; given one with it, everything
 *   else in it is kept, and the next start writes nothing.
 * - Given a write that fails, the start goes on, the file is whole, no key is in the log, and the
 *   next start repairs it.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  projectConfigPath,
  type ModelEntry,
  type ProviderConnection,
} from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import type {
  ProjectDataMigrationRow,
  ProjectDataMigrations,
} from "@prismshadow/penguin-library-setting";
import { ProjectConfigService } from "../src/project-config-service.js";
import { makeTempRoot } from "./helpers.js";
import {
  effectiveConnection,
  providerConnectionShape,
} from "@prismshadow/penguin-core/model-connection";
import { MODEL_PROVIDERS } from "@prismshadow/penguin-library-model/model-catalog";
import {
  catalogGroupConnection,
  catalogModelEntries,
} from "@prismshadow/penguin-library-model/model-catalog/seed";
import { migrateGatewayKeys } from "../src/gateway-key-migration.js";

const GATEWAY = catalogGroupConnection("openrouter")!;
const KEY = { api_key: "sk-made-up", created_at: "2026-12-29T00:00:00.000Z" };
const row = (model_id: string, extra: object = {}) => ({
  provider: "openrouter",
  model_id,
  ...extra,
});

describe("a gateway's key stored without its address", () => {
  it("takes the catalog's connection, and the rows on it follow", () => {
    const table = {
      providers: { openrouter: { ...KEY } },
      models: [row("a", GATEWAY), row("b", { ...GATEWAY, client_type: "openai-chat" })],
    };
    expect(migrateGatewayKeys(table)).toBe(1);
    expect(table).toEqual({
      providers: { openrouter: { ...KEY, ...GATEWAY } },
      models: [row("a"), row("b", { client_type: "openai-chat" })],
    });
    expect(migrateGatewayKeys(table)).toBe(0);
  });

  const gateways = MODEL_PROVIDERS.map((p) => p.id).filter(
    (id) => catalogGroupConnection(id)?.base_url !== undefined,
  );
  /** What each of a group's models is asked with. */
  const connections = (table: { providers: object; models: ModelEntry[] }, id: string) =>
    table.models.map((model) => {
      const { baseUrl, clientType, apiKey } = effectiveConnection(
        {
          provider: id,
          modelId: model.model_id,
          baseUrl: model.base_url,
          clientType: model.client_type,
        },
        providerConnectionShape((table.providers as Record<string, ProviderConnection>)[id]),
      );
      return { id: model.model_id, baseUrl, clientType, apiKey };
    });

  it.each(gateways)("brings the key to every model that the catalog has of %s", (id) => {
    const models = catalogModelEntries({}).filter((m) => m.provider === id);
    const table = { providers: { [id]: { ...KEY } }, models };
    const before = connections(table, id);
    expect(before.length).toBeGreaterThan(0);
    expect(before.every((model) => model.apiKey === undefined)).toBe(true);
    expect(migrateGatewayKeys(table)).toBe(1);
    expect(connections(table, id)).toEqual(
      before.map((model) => ({ ...model, apiKey: KEY.api_key })),
    );
    expect(migrateGatewayKeys(table)).toBe(0);
  });

  it("leaves the address on a model that is on another path of the gateway's host", () => {
    const kept = (id: string) => {
      const models = catalogModelEntries({}).filter((m) => m.provider === id);
      migrateGatewayKeys({ providers: { [id]: { ...KEY } }, models });
      return models.filter((m) => m.base_url !== undefined).length;
    };
    expect(gateways).toEqual(expect.arrayContaining(["tokendance", "opencode-go"]));
    expect(kept("tokendance")).toBeGreaterThan(0);
    expect(kept("opencode-go")).toBeGreaterThan(0);
    expect(kept("openrouter")).toBe(0);
  });

  it("takes it before any model is there", () => {
    const table = { providers: { openrouter: { ...KEY } }, models: [] };
    migrateGatewayKeys(table);
    expect(table.providers.openrouter).toEqual({ ...KEY, ...GATEWAY });
  });

  it.each([
    [
      "a model that has no address of its own",
      { openrouter: { ...KEY } },
      [row("a", GATEWAY), row("b")],
    ],
    [
      "models that are all on another host",
      { openrouter: { ...KEY } },
      [row("a", { base_url: "https://proxy.example/v1" })],
    ],
    [
      "models on different addresses",
      { openrouter: { ...KEY } },
      [row("a", GATEWAY), row("b", { ...GATEWAY, base_url: "https://proxy.example/v1" })],
    ],
    [
      "models of which one is on another port",
      { openrouter: { ...KEY } },
      [row("a", GATEWAY), row("b", { base_url: "https://openrouter.ai:8443/api/v1" })],
    ],
    ["a group without a key", { openrouter: { client_type: "openai-chat" } }, [row("a", GATEWAY)]],
    [
      "a group with an address",
      { openrouter: { ...KEY, base_url: "https://proxy.example/v1" } },
      [row("a", GATEWAY)],
    ],
    ["a vendor's own group", { openai: { ...KEY } }, []],
  ])("leaves %s as it is", (_what, providers, models) => {
    const table = { providers, models };
    const before = structuredClone(table);
    expect(migrateGatewayKeys(table)).toBe(0);
    expect(table).toEqual(before);
  });
});

describe("a Project's file at the server's start", () => {
  const P = "gateway_key";
  const SECRET = "sk-made-up-never-in-a-log";
  let root: string;
  let file: string;
  let logged: ReturnType<typeof vi.spyOn>[];

  beforeEach(async () => {
    root = await makeTempRoot();
    file = projectConfigPath(root, P);
    await fs.mkdir(path.dirname(file), { recursive: true });
    logged = (["error", "warn", "log", "info"] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {}),
    );
  });
  afterEach(async () => {
    expect(JSON.stringify(logged.map((spy) => spy.mock.calls))).not.toContain(SECRET);
    vi.restoreAllMocks();
    await fs.rm(root, { recursive: true, force: true });
  });

  function memoryLedger(): ProjectDataMigrations {
    const rows = new Map<string, ProjectDataMigrationRow>();
    const row = (name: string, id: string) => rows.get(`${name}/${id}`);
    return {
      get: (name, id) => row(name, id) ?? null,
      begin: (name, id, at) =>
        void rows.set(`${name}/${id}`, row(name, id) ?? { begunAt: at, finishedAt: null }),
      finish: (name, id, at) =>
        void rows.set(`${name}/${id}`, { begunAt: row(name, id)?.begunAt ?? at, finishedAt: at }),
    };
  }
  /** A start of the server: a service of its own, with the ledger that is kept. */
  const service = (ledger: ProjectDataMigrations) =>
    wire(ProjectConfigService, { paths: { root }, dataMigrations: ledger });

  const toml = (table: string, address: string) => `# Mine: hands off
unknown_key = "kept"
name = "Harbour"

[providers.openrouter]   # the gateway
${table}api_key = "${SECRET}"
note = "typed by hand"

[[models]]
model_id = "made-up/one"
provider = "openrouter"
base_url = "${address}"
client_type = "${GATEWAY.client_type}"
colour = "teal"
`;
  const FAULTY = toml("", GATEWAY.base_url!);

  it.each([
    [
      "whose gateway has its address",
      toml(`base_url = "${GATEWAY.base_url}"\n`, GATEWAY.base_url!),
    ],
    ["whose models are on another host", toml("", "https://proxy.example/v1")],
  ])("leaves a file %s byte for byte", async (_what, text) => {
    await fs.writeFile(file, text);
    const before = await fs.stat(file, { bigint: true });
    const ledger = memoryLedger();
    await service(ledger).migrateStoredConfigs();
    await service(ledger).migrateStoredConfigs();
    expect(await fs.readFile(file, "utf8")).toBe(text);
    const after = await fs.stat(file, { bigint: true });
    expect([after.ino, after.mtimeNs]).toEqual([before.ino, before.mtimeNs]);
  });

  it("repairs the fault, keeps every other field, and writes nothing at the next start", async () => {
    await fs.writeFile(file, FAULTY);
    const ledger = memoryLedger();
    await service(ledger).migrateStoredConfigs();
    expect(await service(ledger).readRaw(P)).toEqual({
      unknown_key: "kept",
      name: "Harbour",
      providers: { openrouter: { api_key: SECRET, note: "typed by hand", ...GATEWAY } },
      models: [{ model_id: "made-up/one", provider: "openrouter", colour: "teal" }],
    });
    const text = await fs.readFile(file, "utf8");
    // The same without the ledger's word: the repaired file has nothing left to repair.
    for (const next of [ledger, memoryLedger()]) {
      const write = vi.spyOn(ProjectConfigService.prototype, "writeRaw");
      await service(next).migrateStoredConfigs();
      expect(write).not.toHaveBeenCalled();
      write.mockRestore();
    }
    expect(await fs.readFile(file, "utf8")).toBe(text);
  });

  it("goes on when the disk is full, and repairs the file at the next start", async () => {
    await fs.writeFile(file, FAULTY);
    const ledger = memoryLedger();
    const svc = service(ledger);
    const write = vi
      .spyOn(svc, "writeRaw")
      .mockRejectedValue(new Error("ENOSPC: no space left on device, write"));
    await svc.migrateStoredConfigs();
    expect(write).toHaveBeenCalledOnce();
    expect(logged[0]!.mock.calls.flat().join()).toContain("the next start tries again");
    expect(await fs.readFile(file, "utf8")).toBe(FAULTY);
    // What the failed write was given is not what is read from here on.
    expect((await svc.readRaw(P)).providers).toEqual({
      openrouter: { api_key: SECRET, note: "typed by hand" },
    });
    await service(ledger).migrateStoredConfigs();
    expect((await service(ledger).readRaw(P)).providers).toMatchObject({ openrouter: GATEWAY });
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "goes on when the folder takes no writes, and leaves nothing beside the file",
    async () => {
      await fs.writeFile(file, FAULTY);
      const folder = path.dirname(file);
      const names = await fs.readdir(folder);
      await fs.chmod(folder, 0o555);
      try {
        await service(memoryLedger()).migrateStoredConfigs();
      } finally {
        await fs.chmod(folder, 0o755);
      }
      expect(logged[0]!.mock.calls.flat().join()).toContain("the next start tries again");
      expect(await fs.readFile(file, "utf8")).toBe(FAULTY);
      expect(await fs.readdir(folder)).toEqual(names);
    },
  );

  it("names no key when the file can't be read", async () => {
    const broken = `${FAULTY}api_key = "${SECRET}\n`;
    await fs.writeFile(file, broken);
    await service(memoryLedger()).migrateStoredConfigs();
    expect(await fs.readFile(file, "utf8")).toBe(broken);
    const error = await service(memoryLedger())
      .readRaw(P)
      .catch((err: unknown) => err as Error);
    expect(error).toBeInstanceOf(Error);
    expect(inspect(error, { depth: 9, showHidden: true })).not.toContain(SECRET);
  });
});
