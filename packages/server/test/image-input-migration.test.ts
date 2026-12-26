/**
 * The image-input migration as the server runs it (library/project image-input-migration.ts has
 * the rule; this is the wiring: the ledger reaching the config store, the start running it after
 * the seeded-price migration, a new Project recorded at its creation).
 *
 * - Given a Project this server created and one an older version left on disk, both holding
 *   GPT Image 2.5 Flare marked without image input, when the server starts again, then the older
 *   Project's row loses the flag and the ledger records it, while the Project created here —
 *   recorded at its creation — keeps the flag it was given.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { projectConfigPath } from "@prismshadow/penguin-core";
import { IMAGE_INPUT_MIGRATION } from "@prismshadow/penguin-library-project/image-input-migration";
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
    .get(IMAGE_INPUT_MIGRATION, projectId) as
    { begun_at: string; finished_at: string | null } | undefined;
}

let t: TestApp | undefined;

afterEach(async () => {
  await t?.cleanup();
  t = undefined;
});

describe("the image-input migration at the server's start", () => {
  it("migrates a Project from an older version and leaves one created here alone", async () => {
    t = await createTestApp({ durableDatabase: true });
    const owner = apiClient(t.app, (await provisionUser(t.app, "image_input_owner")).cookie);
    const fresh = (
      (await (
        await owner.post("/api/projects", { projectId: "image_input_owner-fresh", name: "Fresh" })
      ).json()) as ProjectCreateResponse
    ).project.projectId;
    expect(ledgerRow(t, fresh)?.finished_at).toEqual(expect.any(String));

    // The Project created here: its GPT Image row marked without image input, as a user might.
    const raw = await t.deps.projectConfigService.readRaw(fresh);
    const others = (raw.models as Record<string, unknown>[]).filter(
      (m) => !(m.provider === "openai" && m.model_id === "gpt-image-2.5-flare"),
    );
    const marked = { provider: "openai", model_id: "gpt-image-2.5-flare", vision: false };
    await t.deps.projectConfigService.writeRaw(fresh, { ...raw, models: [...others, marked] });
    // A Project an older version left: only its file, no ledger row.
    const older = projectConfigPath(t.root, "older");
    await fs.mkdir(path.dirname(older), { recursive: true });
    await fs.writeFile(
      older,
      [
        'name = "Older"',
        "",
        "[[models]]",
        'provider = "openai"',
        'model_id = "gpt-image-2.5-flare"',
        "vision = false",
        "",
      ].join("\n"),
      "utf8",
    );

    t = await restartTestApp(t);

    const imageRow = async (projectId: string) =>
      (
        (await t!.deps.projectConfigService.readRaw(projectId)).models as Record<string, unknown>[]
      ).find((m) => m.provider === "openai" && m.model_id === "gpt-image-2.5-flare");
    expect(await imageRow("older")).not.toHaveProperty("vision");
    expect(ledgerRow(t, "older")?.finished_at).toEqual(expect.any(String));
    expect(await imageRow(fresh)).toMatchObject({ vision: false });
  });
});
