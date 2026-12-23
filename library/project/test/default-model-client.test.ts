/**
 * Loading the default model's client ahead of the first request (src/default-model-client.ts).
 * That a started server does it is packages/server/test/default-model-client.test.ts.
 *
 * It is a convenience of the start, so nothing about the config may make it fail:
 *
 * - Given no default model, a default model without a key, a default that is not among the
 *   Project's models, or a config file that cannot be read, `load` resolves.
 */
import fs from "node:fs/promises";
import path from "node:path";
import {
  DEFAULT_PROJECT_ID,
  projectConfigPath,
  type ProjectConfig,
} from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DefaultModelClientLoader } from "../src/default-model-client.js";
import { ProjectConfigService } from "../src/project-config-service.js";
import { makeTempRoot } from "./helpers.js";

const MODEL = { provider: "openai", model_id: "gpt-test" };

describe("loading the default model's client", () => {
  let root: string;
  beforeEach(async () => {
    root = await makeTempRoot();
    vi.stubEnv("OPENAI_API_KEY", undefined);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await fs.rm(root, { recursive: true, force: true });
  });

  async function load(config: ProjectConfig | string): Promise<void> {
    const projectConfig = wire(ProjectConfigService, { paths: { root } });
    if (typeof config === "string") {
      const file = projectConfigPath(root, DEFAULT_PROJECT_ID);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, config);
    } else {
      await projectConfig.writeRaw(DEFAULT_PROJECT_ID, { ...config });
    }
    await wire(DefaultModelClientLoader, { projectConfig }).load();
  }

  it.each<[string, ProjectConfig | string]>([
    ["no default model", { models: [MODEL] }],
    ["a default model without a key", { default_model: MODEL, models: [MODEL] }],
    ["a default that is not among the models", { default_model: MODEL, models: [] }],
    ["a config that cannot be read", "default_model = {"],
  ])("does nothing worse than nothing with %s", async (_name, config) => {
    await expect(load(config)).resolves.toBeUndefined();
  });
});
