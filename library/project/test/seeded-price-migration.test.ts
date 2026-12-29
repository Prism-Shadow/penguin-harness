/**
 * The one-time migration of the prices built-in rows still hold from the catalog before the split
 * by modality (seeded-price-migration.ts):
 * - Given a Project whose DeepSeek search, Penguin Go search and Seedream rows still hold the
 *   previous catalog's price, when the App starts, then they get the current catalog's price,
 *   modality tables included, every other field of the row as it was; so does a built-in row the
 *   previous catalog left unpriced and that still has no price. A row whose price the user changed
 *   and a custom row are left alone.
 * - Given a Project the migration finished, when the user writes an old price back and the App
 *   starts again, then nothing is rewritten.
 * - Given a write that fails, then the Project is not finished, and the next start migrates it.
 * - Given no ledger (a narrow service), the App start migrates nothing.
 * - Given a Project the image-input, output-limit, gateway-key and Penguin Go off-peak migrations
 *   also change, when the App starts, then the five run in that order, each handed what the one before
 *   it wrote, and every change is kept.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { projectConfigPath } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import type {
  ProjectDataMigrationRow,
  ProjectDataMigrations,
} from "@prismshadow/penguin-library-setting";
import { ProjectConfigService } from "../src/project-config-service.js";
import { SEEDED_PRICES_MIGRATION, migrateSeededPricesOnce } from "../src/seeded-price-migration.js";
import { MAX_OUTPUT_TOKENS_MIGRATION } from "../src/max-output-tokens-migration.js";
import { GATEWAY_KEY_MIGRATION } from "../src/gateway-key-migration.js";
import { IMAGE_INPUT_MIGRATION } from "../src/image-input-migration.js";
import { PENGUIN_GO_OFF_PEAK_MIGRATION } from "../src/penguin-go-off-peak-migration.js";
import type { ModelOffPeak, ModelOffPeakSchedules } from "@prismshadow/penguin-library-model";
import { DEEPSEEK_OFF_PEAK } from "@prismshadow/penguin-library-model/model-catalog/catalog";
import { makeTempRoot } from "./helpers.js";

const P = "seeded_prices";

/** The ledger as the server keeps it (project_data_migrations), in memory. */
function memoryLedger(): ProjectDataMigrations & { rows: Map<string, ProjectDataMigrationRow> } {
  const rows = new Map<string, ProjectDataMigrationRow>();
  const key = (name: string, projectId: string) => `${name}\u0000${projectId}`;
  return {
    rows,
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

/** The schedules as the server keeps them (model_off_peak), in memory. */
function memorySchedules(): ModelOffPeakSchedules {
  const byProject = new Map<string, ModelOffPeak[]>();
  const list = (projectId: string) => byProject.get(projectId) ?? [];
  return {
    get: (projectId, provider, modelId) =>
      list(projectId).find((s) => s.provider === provider && s.modelId === modelId)?.schedule,
    list,
    replaceAll: (projectId, rows) => void byProject.set(projectId, [...rows]),
    replaceProvider: (projectId, provider, rows) =>
      void byProject.set(projectId, [
        ...list(projectId).filter((s) => s.provider !== provider),
        ...rows,
      ]),
  };
}

/** A `[[models]]` row in TOML: its keys, then its `[models.pricing]` (unit and three prices). */
function row(
  provider: string,
  modelId: string,
  prices: [number, number, number] | null,
  extra: string[] = [],
): string {
  return [
    "[[models]]",
    `provider = "${provider}"`,
    `model_id = "${modelId}"`,
    ...extra,
    ...(prices === null
      ? []
      : [
          "",
          "[models.pricing]",
          'unit = "usd_per_mtok"',
          `cache_read = ${prices[0]}`,
          `cache_write = ${prices[1]}`,
          `output = ${prices[2]}`,
        ]),
    "",
  ].join("\n");
}

/** What the previous catalog seeded: DeepSeek's search at ¥5 per million prompt Tokens, stored in USD. */
const DEEPSEEK_SEARCH_SEED: [number, number, number] = [0.714286, 0.714286, 0];

describe("the seeded-price migration", () => {
  let root: string;

  beforeEach(async () => {
    root = await makeTempRoot();
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  async function writeToml(body: string): Promise<void> {
    const file = projectConfigPath(root, P);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, `name = "prices"\n\n${body}`, "utf8");
  }

  const service = (ledger?: ProjectDataMigrations) =>
    wire(ProjectConfigService, { paths: { root }, ...(ledger ? { dataMigrations: ledger } : {}) });

  const pricingOf = async (svc: ProjectConfigService, provider: string, modelId: string) => {
    const models = (await svc.readRaw(P)).models as Record<string, unknown>[];
    return models.find((m) => m.provider === provider && m.model_id === modelId)?.pricing;
  };

  it("runs after it the image-input, output-limit, gateway-key and off-peak migrations, keeping every change", async () => {
    await writeToml(
      [
        '[providers.penguin-go]\napi_key = "pg-test-key"\n',
        row("deepseek", "deepseek-search", DEEPSEEK_SEARCH_SEED),
        row("qwen-pay-as-you-go", "stepfun/step-5", null),
        row("openai", "gpt-image-2.5-flare", null, ["vision = false"]),
        row("penguin-go", "deepseek-flash", [0.005714, 0.285714, 1.142857]),
      ].join("\n"),
    );
    const ledger = memoryLedger();
    const schedules = memorySchedules();
    const svc = wire(ProjectConfigService, {
      paths: { root },
      dataMigrations: ledger,
      offPeakSchedules: schedules,
    });

    await svc.migrateStoredConfigs();

    const models = (await svc.readRaw(P)).models as Record<string, unknown>[];
    expect(models.find((m) => m.model_id === "deepseek-search")?.pricing).toHaveProperty("tool");
    expect(models.find((m) => m.model_id === "stepfun/step-5")).toMatchObject({
      max_output_tokens: 64000,
    });
    expect(models.find((m) => m.model_id === "gpt-image-2.5-flare")).not.toHaveProperty("vision");
    expect(schedules.get(P, "penguin-go", "deepseek-flash")).toEqual(DEEPSEEK_OFF_PEAK);
    // Each migration records itself as it runs, so the ledger's order is the order they ran in.
    const ran = [...ledger.rows].map(([key, entry]) => [
      key.split("\u0000")[0],
      entry.finishedAt !== null,
    ]);
    expect(ran).toEqual([
      [SEEDED_PRICES_MIGRATION, true],
      [IMAGE_INPUT_MIGRATION, true],
      [MAX_OUTPUT_TOKENS_MIGRATION, true],
      [GATEWAY_KEY_MIGRATION, true],
      [PENGUIN_GO_OFF_PEAK_MIGRATION, true],
    ]);
  });

  it("gives built-in rows still at their previous seed, priced or not, the current price and leaves every other row alone", async () => {
    await writeToml(
      [
        row("deepseek", "deepseek-search", DEEPSEEK_SEARCH_SEED, ['display_name = "Web search"']),
        row("penguin-go", "deepseek-search", [0, 714.285714, 0]),
        row("openrouter", "bytedance-seed/seedream-5-5", [0, 0, 4.790419]),
        // A built-in row the previous catalog seeded unpriced.
        row("google", "gemini-3.8-flash-tts", null),
        // The user's own price for a seeded row, and custom rows priced and unpriced.
        row("tokendance", "deepseek-search", [0.714286, 0.714286, 0.1]),
        row("custom", "deepseek-search", DEEPSEEK_SEARCH_SEED),
        row("custom", "gemini-3.8-flash-tts", null),
      ].join("\n"),
    );
    const ledger = memoryLedger();
    const svc = service(ledger);

    await svc.migrateStoredConfigs();

    const perCall = { unit: "usd_per_mtok", cache_read: 0, cache_write: 0, output: 0 };
    expect(await pricingOf(svc, "deepseek", "deepseek-search")).toEqual({
      ...perCall,
      tool: { output: 0.000714286 },
    });
    expect(await pricingOf(svc, "penguin-go", "deepseek-search")).toEqual({
      ...perCall,
      tool: { output: 0.000714286 },
    });
    expect(await pricingOf(svc, "openrouter", "bytedance-seed/seedream-5-5")).toEqual({
      ...perCall,
      // The reference images it is sent, priced per image, and the images it makes.
      image: { cache_write: 8, output: 20 },
    });
    const models = (await svc.readRaw(P)).models as Record<string, unknown>[];
    expect(models.find((m) => m.provider === "deepseek")).toMatchObject({
      display_name: "Web search",
    });
    expect(await pricingOf(svc, "tokendance", "deepseek-search")).toEqual({
      unit: "usd_per_mtok",
      cache_read: 0.714286,
      cache_write: 0.714286,
      output: 0.1,
    });
    expect(await pricingOf(svc, "google", "gemini-3.8-flash-tts")).toEqual({
      unit: "usd_per_mtok",
      cache_read: 1,
      cache_write: 1,
      output: 0,
      audio: { output: 18 },
    });
    expect(await pricingOf(svc, "custom", "gemini-3.8-flash-tts")).toBeUndefined();
    expect(await pricingOf(svc, "custom", "deepseek-search")).toMatchObject({
      cache_read: 0.714286,
      output: 0,
    });
    expect(ledger.get(SEEDED_PRICES_MIGRATION, P)?.finishedAt).not.toBeNull();
  });

  it("runs once: an old price written back after the migration stands", async () => {
    await writeToml(row("deepseek", "deepseek-search", DEEPSEEK_SEARCH_SEED));
    const ledger = memoryLedger();
    const svc = service(ledger);
    await svc.migrateStoredConfigs();
    expect(await pricingOf(svc, "deepseek", "deepseek-search")).toHaveProperty("tool");

    await writeToml(row("deepseek", "deepseek-search", DEEPSEEK_SEARCH_SEED));
    await svc.migrateStoredConfigs();

    expect(await pricingOf(svc, "deepseek", "deepseek-search")).not.toHaveProperty("tool");
  });

  it("leaves a Project whose write failed unfinished, for the next start to migrate", async () => {
    await writeToml(row("deepseek", "deepseek-search", DEEPSEEK_SEARCH_SEED));
    const ledger = memoryLedger();
    const svc = service(ledger);
    const table = await svc.readRaw(P);

    await expect(
      migrateSeededPricesOnce({
        ledger,
        projectId: P,
        table,
        write: () => Promise.reject(new Error("disk full")),
        clock: { now: () => new Date("2026-12-10T00:00:00.000Z") },
      }),
    ).rejects.toThrow("disk full");
    expect(ledger.get(SEEDED_PRICES_MIGRATION, P)).toEqual({
      begunAt: "2026-12-10T00:00:00.000Z",
      finishedAt: null,
    });

    await svc.migrateStoredConfigs();
    expect(await pricingOf(svc, "deepseek", "deepseek-search")).toHaveProperty("tool");
    expect(ledger.get(SEEDED_PRICES_MIGRATION, P)?.finishedAt).not.toBeNull();
  });

  it("migrates nothing without a ledger", async () => {
    await writeToml(row("deepseek", "deepseek-search", DEEPSEEK_SEARCH_SEED));
    const svc = service();
    await svc.migrateStoredConfigs();
    expect(await pricingOf(svc, "deepseek", "deepseek-search")).not.toHaveProperty("tool");
  });
});
