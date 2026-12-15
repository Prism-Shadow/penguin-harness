/**
 * A model row's prices by modality in `.project_config.toml`, as the usage pricing reads them:
 * - the three scalars are the text price, and `[models.pricing.<image|video|audio>]` and
 *   `[models.pricing.tool]` price the rest;
 * - a table written before modality prices existed reads as text prices alone;
 * - a row priced only per call (a web search) is a priced row, its text prices 0.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { projectConfigPath } from "@prismshadow/penguin-core";
import { ProjectConfigService } from "../src/project-config-service.js";
import { makeTempRoot } from "./helpers.js";
import { wire } from "@prismshadow/penguin-core/kernel";

const P = "project-modality-prices";

describe("model prices by modality", () => {
  let root: string;
  let svc: ProjectConfigService;

  beforeEach(async () => {
    root = await makeTempRoot();
    svc = wire(ProjectConfigService, { paths: { root } });
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  async function writeToml(body: string): Promise<void> {
    const file = projectConfigPath(root, P);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, `name = "prices"\n\n${body}`, "utf8");
  }

  it("prices image Tokens from the image table and tool calls per call, beside the text price", async () => {
    await writeToml(
      [
        "[[models]]",
        'provider = "custom"',
        'model_id = "picture-model"',
        "",
        "[models.pricing]",
        'unit = "usd_per_mtok"',
        "cache_read = 0.5",
        "cache_write = 1.5",
        "output = 7.5",
        "",
        "[models.pricing.image]",
        "output = 30",
        "",
        "[models.pricing.tool]",
        "output = 0.01",
      ].join("\n"),
    );
    const rates = {
      cacheRead: 0.5,
      cacheWrite: 1.5,
      output: 7.5,
      image: { output: 30 },
      tool: { output: 0.01 },
    };
    expect(await svc.getPricing(P, "custom", "picture-model")).toEqual({
      peak: rates,
      offPeak: rates,
    });
  });

  it("reads a table from before modality prices as text prices alone", async () => {
    await writeToml(
      [
        "[[models]]",
        'provider = "custom"',
        'model_id = "text-model"',
        "",
        "[models.pricing]",
        'unit = "usd_per_mtok"',
        "cache_read = 1",
        "cache_write = 2",
        "output = 3",
      ].join("\n"),
    );
    const rates = { cacheRead: 1, cacheWrite: 2, output: 3 };
    expect(await svc.getPricing(P, "custom", "text-model")).toEqual({
      peak: rates,
      offPeak: rates,
    });
  });

  it("prices a row that bills only per call, its text prices 0", async () => {
    await writeToml(
      [
        "[[models]]",
        'provider = "custom"',
        'model_id = "search-model"',
        "",
        "[models.pricing.tool]",
        "output = 0.005",
      ].join("\n"),
    );
    const rates = { cacheRead: 0, cacheWrite: 0, output: 0, tool: { output: 0.005 } };
    expect(await svc.getPricing(P, "custom", "search-model")).toEqual({
      peak: rates,
      offPeak: rates,
    });
  });
});
