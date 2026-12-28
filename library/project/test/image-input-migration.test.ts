/**
 * The one-time migration of the image-input flag built-in image-generation rows still hold from
 * the catalog that marked them as taking no images (image-input-migration.ts):
 * - Given a Project whose GPT Image 2.5 Flare and OpenRouter Nano Banana 3 rows still hold the
 *   seeded `vision = false`, when the App starts, then they lose the flag, every other field of
 *   the row as it was. A listed row the user turned image input on for, a custom row and a row
 *   not listed keep what they hold.
 * - Given a Seedream 5.5 row still at both its previous price and its previous flag, when the App
 *   starts, then it gets the current price and loses the flag: the second migration is handed
 *   what the first wrote.
 * - Given a Project the migration finished, when the user turns image input off again and the
 *   App starts again, then the flag stands.
 * - Given a write that fails, then the Project is not finished, and the next start migrates it.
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
import { IMAGE_INPUT_MIGRATION, migrateImageInputFlagsOnce } from "../src/image-input-migration.js";
import { SEEDED_PRICES_MIGRATION } from "../src/seeded-price-migration.js";
import { makeTempRoot } from "./helpers.js";

const P = "image_input";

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
function row(provider: string, modelId: string, extra: string[] = []): string {
  return ["[[models]]", `provider = "${provider}"`, `model_id = "${modelId}"`, ...extra, ""].join(
    "\n",
  );
}

describe("the image-input migration", () => {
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
    await fs.writeFile(file, `name = "image input"\n\n${body}`, "utf8");
  }

  const service = (ledger: ProjectDataMigrations) =>
    wire(ProjectConfigService, { paths: { root }, dataMigrations: ledger });

  const rowOf = async (svc: ProjectConfigService, provider: string, modelId: string) => {
    const models = (await svc.readRaw(P)).models as Record<string, unknown>[];
    return models.find((m) => m.provider === provider && m.model_id === modelId);
  };

  it("drops the seeded flag on listed built-in rows still holding it and leaves every other row alone", async () => {
    await writeToml(
      [
        row("openai", "gpt-image-2.5-flare", ["vision = false", 'display_name = "Drawing"']),
        row("openrouter", "google/gemini-nano-banana-3", [
          "vision = false",
          "context_window = 32768",
        ]),
        // A listed row the user turned image input on for, a custom row of the same model id,
        // and a built-in row not listed (TokenDance's Seedream takes no images).
        row("openrouter", "bytedance-seed/seedream-5-0-flash", ["vision = true"]),
        row("custom", "gpt-image-2.5-flare", ["vision = false"]),
        row("tokendance", "seedream-5.0-lite", ["vision = false"]),
      ].join("\n"),
    );
    const ledger = memoryLedger();
    const svc = service(ledger);

    await svc.migrateStoredConfigs();

    expect(await rowOf(svc, "openai", "gpt-image-2.5-flare")).toEqual({
      provider: "openai",
      model_id: "gpt-image-2.5-flare",
      display_name: "Drawing",
    });
    // Seeded unpriced, it is also priced by the seeded-price migration that runs first.
    const banana = await rowOf(svc, "openrouter", "google/gemini-nano-banana-3");
    expect(banana).not.toHaveProperty("vision");
    expect(banana).toMatchObject({ context_window: 32768 });
    expect(await rowOf(svc, "openrouter", "bytedance-seed/seedream-5-0-flash")).toMatchObject({
      vision: true,
    });
    expect(await rowOf(svc, "custom", "gpt-image-2.5-flare")).toMatchObject({ vision: false });
    expect(await rowOf(svc, "tokendance", "seedream-5.0-lite")).toMatchObject({ vision: false });
    expect(ledger.get(IMAGE_INPUT_MIGRATION, P)?.finishedAt).not.toBeNull();
  });

  it("is handed what the seeded-price migration wrote, so a row both change keeps both changes", async () => {
    await writeToml(
      row("openrouter", "bytedance-seed/seedream-5-5", [
        "vision = false",
        "",
        "[models.pricing]",
        'unit = "usd_per_mtok"',
        "cache_read = 0",
        "cache_write = 0",
        "output = 4.790419",
      ]),
    );
    const ledger = memoryLedger();
    const svc = service(ledger);

    await svc.migrateStoredConfigs();

    const seedream = await rowOf(svc, "openrouter", "bytedance-seed/seedream-5-5");
    expect(seedream).not.toHaveProperty("vision");
    expect(seedream?.pricing).toMatchObject({ image: { cache_write: 8, output: 20 } });
    expect(ledger.get(SEEDED_PRICES_MIGRATION, P)?.finishedAt).not.toBeNull();
    expect(ledger.get(IMAGE_INPUT_MIGRATION, P)?.finishedAt).not.toBeNull();
  });

  it("runs once: image input turned off again after the migration stays off", async () => {
    await writeToml(row("openai", "gpt-image-2.5-flare", ["vision = false"]));
    const ledger = memoryLedger();
    const svc = service(ledger);
    await svc.migrateStoredConfigs();
    expect(await rowOf(svc, "openai", "gpt-image-2.5-flare")).not.toHaveProperty("vision");

    await writeToml(row("openai", "gpt-image-2.5-flare", ["vision = false"]));
    await svc.migrateStoredConfigs();

    expect(await rowOf(svc, "openai", "gpt-image-2.5-flare")).toMatchObject({ vision: false });
  });

  it("leaves a Project whose write failed unfinished, for the next start to migrate", async () => {
    await writeToml(row("openrouter", "google/gemini-nano-banana-2.1", ["vision = false"]));
    const ledger = memoryLedger();
    const svc = service(ledger);
    const table = await svc.readRaw(P);

    await expect(
      migrateImageInputFlagsOnce({
        ledger,
        projectId: P,
        table,
        write: () => Promise.reject(new Error("disk full")),
        clock: { now: () => new Date("2026-12-11T00:00:00.000Z") },
      }),
    ).rejects.toThrow("disk full");
    expect(ledger.get(IMAGE_INPUT_MIGRATION, P)).toEqual({
      begunAt: "2026-12-11T00:00:00.000Z",
      finishedAt: null,
    });
    expect(await rowOf(svc, "openrouter", "google/gemini-nano-banana-2.1")).toMatchObject({
      vision: false,
    });

    await svc.migrateStoredConfigs();
    expect(await rowOf(svc, "openrouter", "google/gemini-nano-banana-2.1")).not.toHaveProperty(
      "vision",
    );
    expect(ledger.get(IMAGE_INPUT_MIGRATION, P)?.finishedAt).not.toBeNull();
  });
});
