/**
 * A task that presents progress elsewhere can keep its checklist still. The current step
 * remains identifiable while a standalone step list still announces its own activity.
 */
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { StepLine } from "../src/components/feedback/step-line/step-line";
import { renderStatic } from "../src/testing";

describe("StepLine", () => {
  it("keeps the current step and its amount visible without a second activity indicator", () => {
    const steps = [
      { key: "prepare", name: "Prepare", state: "done" },
      { key: "fetch", name: "Download", state: "current", aside: "40%" },
      { key: "load", name: "Load", state: "pending" },
    ] as const;
    const standalone = renderStatic(createElement(StepLine, { steps }));
    expect(standalone).toContain('role="status" aria-label="Download"');
    const checklist = renderStatic(createElement(StepLine, { steps, variant: "checklist" }));
    expect(checklist).not.toContain("data-live");
    expect(checklist).toContain("40%");
    expect(checklist.match(/aria-current="step"/g)).toHaveLength(1);
  });
});
