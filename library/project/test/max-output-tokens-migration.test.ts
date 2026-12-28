/**
 * The one-time migration that gives built-in rows the model's own output limit
 * (max-output-tokens-migration.ts):
 * - Given a Project created before rows carried `max_output_tokens`, when the App starts, then a
 *   built-in row whose catalog row states a limit gets it, every other field as it was; a value
 *   already on the row, a built-in row with no stated limit and a custom row are left alone.
 * - Given a Project the migration finished, when the user removes the value and the App starts
 *   again, then nothing is written back.
 * - Given a write that fails, then the Project is not finished, and the next start migrates it.
 * - Given no ledger (a narrow service), the App start migrates nothing.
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
import {
  MAX_OUTPUT_TOKENS_MIGRATION,
  migrateMaxOutputTokensOnce,
} from "../src/max-output-tokens-migration.js";
import { makeTempRoot } from "./helpers.js";

const P = "output_limits";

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

/** A `[[models]]` row in TOML. */
function row(provider: string, modelId: string, extra: string[] = []): string {
  return ["[[models]]", `provider = "${provider}"`, `model_id = "${modelId}"`, ...extra, ""].join(
    "\n",
  );
}

/** A built-in row whose provider publishes a 64K output limit (Qianwen's Step 5). */
const STEP5 = ["qwen-pay-as-you-go", "stepfun/step-5"] as const;

describe("the output-limit migration", () => {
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
    await fs.writeFile(file, `name = "limits"\n\n${body}`, "utf8");
  }

  const service = (ledger?: ProjectDataMigrations) =>
    wire(ProjectConfigService, { paths: { root }, ...(ledger ? { dataMigrations: ledger } : {}) });

  const rowOf = async (svc: ProjectConfigService, provider: string, modelId: string) => {
    const models = (await svc.readRaw(P)).models as Record<string, unknown>[];
    return models.find((m) => m.provider === provider && m.model_id === modelId);
  };

  it("gives built-in rows the catalog's limit and leaves set values, unlisted and custom rows alone", async () => {
    await writeToml(
      [
        row(...STEP5, ["context_window = 1000000", "max_tokens = 100000"]),
        row("atlascloud", "qwen/qwen3.6-35b-a3b"),
        // A value already on the row, a built-in row whose limit nobody stated, a custom row.
        row("atlascloud", "deepseek-ai/deepseek-v4.1-flash", ["max_output_tokens = 8000"]),
        row("openai", "gpt-6.2-sol"),
        row("custom", "stepfun/step-5"),
      ].join("\n"),
    );
    const ledger = memoryLedger();
    const svc = service(ledger);

    await svc.migrateStoredConfigs();

    expect(await rowOf(svc, ...STEP5)).toEqual({
      provider: STEP5[0],
      model_id: STEP5[1],
      context_window: 1000000,
      max_tokens: 100000,
      max_output_tokens: 64000,
    });
    expect((await rowOf(svc, "atlascloud", "qwen/qwen3.6-35b-a3b"))?.max_output_tokens).toBe(65536);
    expect(
      (await rowOf(svc, "atlascloud", "deepseek-ai/deepseek-v4.1-flash"))?.max_output_tokens,
    ).toBe(8000);
    expect(await rowOf(svc, "openai", "gpt-6.2-sol")).not.toHaveProperty("max_output_tokens");
    expect(await rowOf(svc, "custom", "stepfun/step-5")).not.toHaveProperty("max_output_tokens");
    expect(ledger.get(MAX_OUTPUT_TOKENS_MIGRATION, P)?.finishedAt).not.toBeNull();
  });

  it("runs once: a value the user removes afterwards stays removed", async () => {
    await writeToml(row(...STEP5));
    const ledger = memoryLedger();
    const svc = service(ledger);
    await svc.migrateStoredConfigs();
    expect((await rowOf(svc, ...STEP5))?.max_output_tokens).toBe(64000);

    await writeToml(row(...STEP5));
    await svc.migrateStoredConfigs();

    expect(await rowOf(svc, ...STEP5)).not.toHaveProperty("max_output_tokens");
  });

  it("leaves a Project whose write failed unfinished, for the next start to migrate", async () => {
    await writeToml(row(...STEP5));
    const ledger = memoryLedger();
    const svc = service(ledger);
    const table = await svc.readRaw(P);

    await expect(
      migrateMaxOutputTokensOnce({
        ledger,
        projectId: P,
        table,
        write: () => Promise.reject(new Error("disk full")),
        clock: { now: () => new Date("2026-12-11T00:00:00.000Z") },
      }),
    ).rejects.toThrow("disk full");
    expect(ledger.get(MAX_OUTPUT_TOKENS_MIGRATION, P)).toEqual({
      begunAt: "2026-12-11T00:00:00.000Z",
      finishedAt: null,
    });
    expect(await rowOf(svc, ...STEP5)).not.toHaveProperty("max_output_tokens");

    await svc.migrateStoredConfigs();
    expect((await rowOf(svc, ...STEP5))?.max_output_tokens).toBe(64000);
    expect(ledger.get(MAX_OUTPUT_TOKENS_MIGRATION, P)?.finishedAt).not.toBeNull();
  });

  it("migrates nothing without a ledger", async () => {
    await writeToml(row(...STEP5));
    const svc = service();
    await svc.migrateStoredConfigs();
    expect(await rowOf(svc, ...STEP5)).not.toHaveProperty("max_output_tokens");
  });
});
