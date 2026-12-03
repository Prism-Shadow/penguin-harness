/**
 * The adapter's eval surface.
 *
 * - The Codex eval module re-exports exactly the shared cell's public values.
 * - The eval image still comes from the adapter's own configuration.
 */
import { describe, expect, it } from "vitest";
import * as sharedCell from "@prismshadow/rsi-eval-cell";
import { resolveConfig } from "../src/config.js";
import * as adapterCell from "../src/drivers/codex/eval.js";

describe("eval cell re-export", () => {
  it("exposes the shared cell values and nothing else", () => {
    expect(Object.keys(adapterCell).sort()).toEqual([
      "DEFAULT_EVAL_IMAGE",
      "collectArtifacts",
      "dockerBackend",
      "dockerEvalCommand",
      "inspectIsolation",
      "runEvaluation",
      "sweepEvalCells",
      "writeUnderRoot",
    ]);
    for (const name of Object.keys(adapterCell) as Array<keyof typeof adapterCell>) {
      expect(adapterCell[name]).toBe(sharedCell[name]);
    }
  });

  it("reads the eval image from options", () => {
    expect(resolveConfig({ driver: "codex", evalImage: "custom:1" }).evalImage).toBe("custom:1");
  });
});
