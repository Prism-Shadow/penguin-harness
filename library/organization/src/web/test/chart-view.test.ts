/**
 * chart-view.ts unit tests: the tone an employee's live state takes.
 */
import { describe, expect, it } from "vitest";
import { employeeStateTone } from "@prismshadow/penguin-library-organization/web/company/chart-view";

describe("employeeStateTone", () => {
  it("picks busy for running, attention for a budget pause, success on the desk", () => {
    expect(employeeStateTone("running")).toBe("busy");
    expect(employeeStateTone("paused")).toBe("attention");
    expect(employeeStateTone("idle")).toBe("muted");
  });
});
