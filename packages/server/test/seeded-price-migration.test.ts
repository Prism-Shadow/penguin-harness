/**
 * The seeded-price migration as the server runs it (library/project seeded-price-migration.ts
 * has the rule; this is the wiring: the ledger reaching the config store, the start running it,
 * a new Project recorded at its creation).
 *
 * - Given a Project this server created and one an older version left on disk, both holding
 *   DeepSeek search at the previous catalog's price, when the server starts again, then the older
 *   Project's row gets the per-call price and the ledger records it, while the Project created
 *   here — recorded at its creation — keeps the price it was given.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { projectConfigPath } from "@prismshadow/penguin-core";
import { SEEDED_PRICES_MIGRATION } from "@prismshadow/penguin-library-project/seeded-price-migration";
import type { ProjectCreateResponse } from "../src/api/types.js";
import {
  apiClient,
  createTestApp,
  provisionUser,
  restartTestApp,
  type TestApp,
} from "./helpers.js";

/** DeepSeek search as the previous catalog seeded it: ¥5 per million prompt Tokens, in USD. */
const OLD_SEED = { unit: "usd_per_mtok", cache_read: 0.714286, cache_write: 0.714286, output: 0 };

function ledgerRow(t: TestApp, projectId: string) {
  return t.deps.db
    .prepare(
      "SELECT begun_at, finished_at FROM project_data_migrations WHERE name = ? AND project_id = ?",
    )
    .get(SEEDED_PRICES_MIGRATION, projectId) as
    { begun_at: string; finished_at: string | null } | undefined;
}

let t: TestApp | undefined;

afterEach(async () => {
  await t?.cleanup();
  t = undefined;
});

describe("the seeded-price migration at the server's start", () => {
  it("migrates a Project from an older version and leaves one created here alone", async () => {
    t = await createTestApp({ durableDatabase: true });
    const owner = apiClient(t.app, (await provisionUser(t.app, "seeded_owner")).cookie);
    const fresh = (
      (await (
        await owner.post("/api/projects", { projectId: "seeded_owner-fresh", name: "Fresh" })
      ).json()) as ProjectCreateResponse
    ).project.projectId;
    expect(ledgerRow(t, fresh)?.finished_at).toEqual(expect.any(String));

    // The Project created here: its search row put back at the old price, as a user might.
    const raw = await t.deps.projectConfigService.readRaw(fresh);
    const others = (raw.models as Record<string, unknown>[]).filter(
      (m) => !(m.provider === "deepseek" && m.model_id === "deepseek-search"),
    );
    const oldRow = { provider: "deepseek", model_id: "deepseek-search", pricing: OLD_SEED };
    await t.deps.projectConfigService.writeRaw(fresh, { ...raw, models: [...others, oldRow] });
    // A Project an older version left: only its file, no ledger row.
    const older = projectConfigPath(t.root, "older");
    await fs.mkdir(path.dirname(older), { recursive: true });
    await fs.writeFile(
      older,
      [
        'name = "Older"',
        "",
        "[[models]]",
        'provider = "deepseek"',
        'model_id = "deepseek-search"',
        "",
        "[models.pricing]",
        'unit = "usd_per_mtok"',
        "cache_read = 0.714286",
        "cache_write = 0.714286",
        "output = 0",
        "",
      ].join("\n"),
      "utf8",
    );

    t = await restartTestApp(t);

    const searchPricing = async (projectId: string) =>
      (
        (await t!.deps.projectConfigService.readRaw(projectId)).models as Record<string, unknown>[]
      ).find((m) => m.provider === "deepseek" && m.model_id === "deepseek-search")?.pricing;
    expect(await searchPricing("older")).toEqual({
      unit: "usd_per_mtok",
      cache_read: 0,
      cache_write: 0,
      output: 0,
      tool: { output: 0.000714286 },
    });
    expect(ledgerRow(t, "older")?.finished_at).toEqual(expect.any(String));
    expect(await searchPricing(fresh)).toEqual(OLD_SEED);
  });
});
