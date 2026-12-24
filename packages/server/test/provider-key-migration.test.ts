/**
 * The provider-key migration as the server runs it (library/project provider-key-migration.ts has
 * the rule; this is the wiring: the ledger and the file reaching it at the start, a new Project
 * recorded at its creation).
 *
 * - Given a Project this server created and one an older version left on disk, each with a key on
 *   one DeepSeek model, when the server starts again, then the older Project's key is its group's,
 *   read masked, while the key in the Project created here, given to one
 *   model by choice, stays on that model.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { projectConfigPath } from "@prismshadow/penguin-core";
import { PROVIDER_KEYS_MIGRATION } from "@prismshadow/penguin-library-project/provider-key-migration";
import type { ProjectCreateResponse } from "../src/api/types.js";
import {
  apiClient,
  createTestApp,
  provisionUser,
  restartTestApp,
  type TestApp,
} from "./helpers.js";

function ledgerRow(t: TestApp, projectId: string) {
  return t.deps.db
    .prepare(
      "SELECT begun_at, finished_at FROM project_data_migrations WHERE name = ? AND project_id = ?",
    )
    .get(PROVIDER_KEYS_MIGRATION, projectId) as
    { begun_at: string; finished_at: string | null } | undefined;
}

let t: TestApp | undefined;

afterEach(async () => {
  await t?.cleanup();
  t = undefined;
});

describe("the provider-key migration at the server's start", () => {
  it("migrates a Project from an older version and leaves one created here alone", async () => {
    const KEY = "sk-provider-keys-0123456789";
    t = await createTestApp({ durableDatabase: true });
    const { cookie } = await provisionUser(t.app, "provider_keys_owner");
    const fresh = (
      (await (
        await apiClient(t.app, cookie).post("/api/projects", {
          projectId: "provider_keys_owner-fresh",
          name: "Fresh",
        })
      ).json()) as ProjectCreateResponse
    ).project.projectId;
    expect(ledgerRow(t, fresh)?.finished_at).toEqual(expect.any(String));
    const keyed = { provider: "deepseek", model_id: "deepseek-flash", api_key: KEY };
    const raw = await t.deps.projectConfigService.readRaw(fresh);
    await t.deps.projectConfigService.writeRaw(fresh, { ...raw, models: [keyed] });
    // A Project an older version left: only its file, no ledger row.
    const older = projectConfigPath(t.root, "older");
    await fs.mkdir(path.dirname(older), { recursive: true });
    await fs.writeFile(
      older,
      [
        "[providers]",
        "",
        "# mine",
        "[[models]]",
        'provider = "deepseek"',
        'model_id = "deepseek-flash"',
        `api_key = "${KEY}"`,
        "",
      ].join("\n"),
      "utf8",
    );

    t = await restartTestApp(t);

    const migrated = await t.deps.projectConfigService.getModels("older");
    expect(migrated.providers.deepseek?.apiKeyMasked).toBe("sk-p…6789");
    expect(migrated.models.map((m) => m.effective.apiKeySource)).toContain("provider");
    expect(JSON.stringify(migrated)).not.toContain(KEY);
    expect(ledgerRow(t, "older")?.finished_at).toEqual(expect.any(String));
    const kept = await t.deps.projectConfigService.getModels(fresh);
    expect(kept.providers.deepseek?.apiKeyMasked).toBeUndefined();
    expect(kept.models[0]?.credential?.apiKeyMasked).toBe("sk-p…6789");
  });
});
