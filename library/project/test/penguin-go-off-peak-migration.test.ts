/**
 * The one-time migration that gives a Project already connected to Penguin Go its DeepSeek rows'
 * off-peak schedules (penguin-go-off-peak-migration.ts):
 * - Given a Project connected before schedules were stored, holding Penguin Go's list price
 *   (the catalog's only to six decimals), when the App starts, then its DeepSeek rows are priced
 *   half off-peak; a schedule already stored stays, and rows without a built-in schedule, and
 *   other groups' rows, get none.
 * - Given a Project never connected to Penguin Go, then nothing is stored.
 * - Given a Project the migration finished, when its schedules are cleared (Restore defaults)
 *   and the App starts again, then nothing is written back.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { projectConfigPath } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import type { ModelOffPeak, ModelOffPeakSchedules } from "@prismshadow/penguin-library-model";
import { DEEPSEEK_OFF_PEAK } from "@prismshadow/penguin-library-model/model-catalog/catalog";
import type {
  ProjectDataMigrationRow,
  ProjectDataMigrations,
} from "@prismshadow/penguin-library-setting";
import { ProjectConfigService } from "../src/project-config-service.js";
import { PENGUIN_GO_OFF_PEAK_MIGRATION } from "../src/penguin-go-off-peak-migration.js";
import { makeTempRoot } from "./helpers.js";

const P = "go_connected";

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

/** A `[[models]]` row in TOML. */
function row(provider: string, modelId: string, extra: string[] = []): string {
  return ["[[models]]", `provider = "${provider}"`, `model_id = "${modelId}"`, ...extra, ""].join(
    "\n",
  );
}

/** Penguin Go's list price for DeepSeek V4.1 Flash, as connecting it wrote it (2026-12-14). */
const GO_FLASH_PRICE =
  "pricing = { cache_read = 0.00571428571429, cache_write = 0.285714285714, output = 1.14285714286 }";

/** A schedule of the user's own, unlike the built-in one. */
const OTHER = { rate: 0.25, utcOffsetMinutes: 0, peakDays: [1], peakHours: [[0, 1]] } as const;

describe("the Penguin Go off-peak migration", () => {
  let root: string;

  beforeEach(async () => {
    root = await makeTempRoot();
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  async function writeToml(body: string, connected: boolean): Promise<void> {
    const file = projectConfigPath(root, P);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const group = connected ? '[providers.penguin-go]\napi_key = "pg-test-key"\n\n' : "";
    await fs.writeFile(file, `name = "go"\n\n${group}${body}`, "utf8");
  }

  const service = (ledger: ProjectDataMigrations, offPeakSchedules: ModelOffPeakSchedules) =>
    wire(ProjectConfigService, { paths: { root }, dataMigrations: ledger, offPeakSchedules });

  const tiersOf = async (svc: ProjectConfigService, provider: string, modelId: string) =>
    (await svc.getPricing(P, provider, modelId))!;

  it("prices a connected Project's DeepSeek rows half off-peak, keeping a stored schedule", async () => {
    await writeToml(
      [
        row("penguin-go", "deepseek-flash", [GO_FLASH_PRICE]),
        row("penguin-go", "deepseek-v4-pro"),
        row("penguin-go", "gemini-3.8-flash"),
        row("deepseek", "deepseek-v4-flash", [
          "pricing = { cache_read = 1, cache_write = 2, output = 3 }",
        ]),
      ].join("\n"),
      true,
    );
    const ledger = memoryLedger();
    const schedules = memorySchedules();
    schedules.replaceAll(P, [
      { provider: "penguin-go", modelId: "deepseek-v4-pro", schedule: OTHER },
    ]);
    const svc = service(ledger, schedules);
    // Before the start: Go's price is not the catalog's to the digit, so no tier applies.
    const before = await tiersOf(svc, "penguin-go", "deepseek-flash");
    expect(before.offPeak).toEqual(before.peak);

    await svc.migrateStoredConfigs();

    const flash = await tiersOf(svc, "penguin-go", "deepseek-flash");
    expect(flash.schedule).toEqual(DEEPSEEK_OFF_PEAK);
    // Half of each rate, to the six decimals of a USD a stored rate keeps.
    expect(flash.offPeak.output).toBeCloseTo(flash.peak.output / 2, 5);
    expect(flash.offPeak.cacheWrite).toBeCloseTo(flash.peak.cacheWrite / 2, 5);
    expect(flash.offPeak.cacheRead).toBeCloseTo(flash.peak.cacheRead / 2, 6);
    expect(schedules.get(P, "penguin-go", "deepseek-v4-pro")).toEqual(OTHER);
    expect(schedules.get(P, "penguin-go", "gemini-3.8-flash")).toBeUndefined();
    expect(schedules.get(P, "deepseek", "deepseek-v4-flash")).toBeUndefined();
    expect(ledger.get(PENGUIN_GO_OFF_PEAK_MIGRATION, P)?.finishedAt).not.toBeNull();
  });

  it("stores nothing for a Project never connected to Penguin Go", async () => {
    await writeToml(row("penguin-go", "deepseek-flash", [GO_FLASH_PRICE]), false);
    const ledger = memoryLedger();
    const schedules = memorySchedules();

    await service(ledger, schedules).migrateStoredConfigs();

    expect(schedules.list(P)).toEqual([]);
    expect(ledger.get(PENGUIN_GO_OFF_PEAK_MIGRATION, P)?.finishedAt).not.toBeNull();
  });

  it("runs once: schedules cleared afterwards stay cleared", async () => {
    await writeToml(row("penguin-go", "deepseek-flash", [GO_FLASH_PRICE]), true);
    const ledger = memoryLedger();
    const schedules = memorySchedules();
    const svc = service(ledger, schedules);
    await svc.migrateStoredConfigs();
    expect(schedules.get(P, "penguin-go", "deepseek-flash")).toEqual(DEEPSEEK_OFF_PEAK);

    schedules.replaceAll(P, []);
    await svc.migrateStoredConfigs();

    expect(schedules.list(P)).toEqual([]);
  });
});
