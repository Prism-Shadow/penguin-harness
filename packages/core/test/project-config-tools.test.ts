/**
 * The `[tools]` table of `.project_config.toml`: the models bound to plugins' tools, an open
 * table core keeps but reads no key of.
 *
 * - Given a binding, it is written as one inline line under `[tools]` and survives the CLI's
 *   load → save round trip (the loader keeps known keys only).
 * - Given a member that is not a `{ provider, model_id }` pair, the load drops it and goes on.
 * - Given a model removed with `config model remove`, every binding naming it goes with it, and
 *   the others stay.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  addModel,
  loadProjectConfig,
  parseProjectConfigToml,
  projectConfigPath,
  removeModel,
  saveProjectConfig,
  setDefaultModel,
  setProviderConnection,
  setVisionModel,
} from "../src/index.js";

const PROJECT = "p1";
let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-tools-"));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe("the [tools] table", () => {
  it("writes a binding inline and keeps it through a load and save", async () => {
    await addModel(root, PROJECT, { provider: "custom", model_id: "image-model" });
    const cfg = await loadProjectConfig(root, PROJECT);
    cfg.tools = { t2i: { provider: "custom", model_id: "image-model" } };
    await saveProjectConfig(root, PROJECT, cfg);
    await saveProjectConfig(root, PROJECT, await loadProjectConfig(root, PROJECT));
    const text = await fs.readFile(projectConfigPath(root, PROJECT), "utf8");
    expect(text).toContain('[tools]\nt2i = { provider = "custom", model_id = "image-model" }');
    expect((await loadProjectConfig(root, PROJECT)).tools).toEqual({
      t2i: { provider: "custom", model_id: "image-model" },
    });
  });

  it("drops a member that is not a pair and loads the rest", async () => {
    const file = projectConfigPath(root, PROJECT);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(
      file,
      [
        "[tools]",
        'broken = "image-model"',
        't2s = { provider = "custom", model_id = "voice-model" }',
        "",
        "[[models]]",
        'provider = "custom"',
        'model_id = "voice-model"',
        "",
      ].join("\n"),
    );
    const cfg = await loadProjectConfig(root, PROJECT);
    expect(cfg.tools).toEqual({ t2s: { provider: "custom", model_id: "voice-model" } });
    expect(cfg.models).toHaveLength(1);
  });

  it("unbinds what named a removed model and keeps the other bindings", async () => {
    await addModel(root, PROJECT, { provider: "custom", model_id: "image-model" });
    await addModel(root, PROJECT, { provider: "custom", model_id: "voice-model" });
    const cfg = await loadProjectConfig(root, PROJECT);
    cfg.tools = {
      t2i: { provider: "custom", model_id: "image-model" },
      i2i: { provider: "custom", model_id: "image-model" },
      t2s: { provider: "custom", model_id: "voice-model" },
    };
    await saveProjectConfig(root, PROJECT, cfg);
    await removeModel(root, PROJECT, { provider: "custom", model_id: "image-model" });
    expect((await loadProjectConfig(root, PROJECT)).tools).toEqual({
      t2s: { provider: "custom", model_id: "voice-model" },
    });
  });

  it("mutators keep [tools], unknown keys, and explicit credential clears", async () => {
    const file = projectConfigPath(root, PROJECT);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(
      file,
      [
        'name = "Project Alpha"',
        'account_note = "keep-account-metadata"',
        'default_model = { provider = "custom", model_id = "m1" }',
        "",
        "[tools]",
        't2i = { provider = "custom", model_id = "image-model" }',
        "",
        "[providers.custom]",
        'api_key = "sk-group"',
        'created_at = "2026-01-01T00:00:00Z"',
        "",
        "[[models]]",
        'provider = "custom"',
        'model_id = "m1"',
        'api_key = "sk-row"',
        'created_at = "2026-01-01T00:00:00Z"',
        'base_url = "https://old.example/v1"',
        "audio_input = true",
        'custom_row_tag = "keep-me"',
        "",
        "[[models]]",
        'provider = "custom"',
        'model_id = "m2"',
        "",
        "[[models]]",
        'provider = "custom"',
        'model_id = "m3"',
        "vision = false",
        "",
      ].join("\n"),
    );

    await expect(
      setVisionModel(root, PROJECT, { provider: "custom", model_id: "m3" }),
    ).rejects.toThrow(/not supporting images/);

    expect(
      (await setDefaultModel(root, PROJECT, { provider: "custom", model_id: "m2" })).default_model,
    ).toEqual({ provider: "custom", model_id: "m2" });
    expect(
      (await setVisionModel(root, PROJECT, { provider: "custom", model_id: "m1" })).vision_model,
    ).toEqual({ provider: "custom", model_id: "m1" });
    await addModel(root, PROJECT, {
      provider: "custom",
      model_id: "m1",
      api_key: null,
      base_url: "https://new.example/v1",
    });
    await addModel(root, PROJECT, {
      provider: "custom",
      model_id: "m2",
      pricing: { image: {} },
    });
    await setProviderConnection(root, PROJECT, "custom", { api_key: null });
    await removeModel(root, PROJECT, { provider: "custom", model_id: "m3" });

    const raw = parseProjectConfigToml(await fs.readFile(file, "utf8"));
    expect(raw.account_note).toBe("keep-account-metadata");
    expect(raw.default_model).toEqual({ provider: "custom", model_id: "m2" });
    expect(raw.vision_model).toEqual({ provider: "custom", model_id: "m1" });
    expect(raw.tools).toEqual({ t2i: { provider: "custom", model_id: "image-model" } });
    expect(raw.providers).toEqual({});
    const rows = raw.models as Array<Record<string, unknown>>;
    expect(rows.map((m) => m.model_id)).toEqual(["m1", "m2"]);
    expect(rows[0]).toMatchObject({ custom_row_tag: "keep-me" });
    expect(rows[0]?.api_key).toBeUndefined();
    expect(rows[0]?.created_at).toBeUndefined();
    expect(rows[0]?.audio_input).toBeUndefined();
    expect(rows[1]?.pricing).toBeUndefined();
  });
});
