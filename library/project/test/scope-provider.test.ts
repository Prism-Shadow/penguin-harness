import { describe, expect, it } from "vitest";
import { projectDir, projectRunDir } from "@prismshadow/penguin-core";
import { ProjectScopeProvider } from "../src/scope-provider.js";

describe("ProjectScopeProvider", () => {
  it("resolves project dir and runDir for project containers and returns null for other kinds", () => {
    const provider = new ProjectScopeProvider("/data");
    expect(provider.resolveLayout({ kind: "project", id: "alpha" })).toEqual({
      dir: projectDir("/data", "alpha"),
      runDir: projectRunDir("/data", "alpha"),
    });
    expect(provider.resolveLayout({ kind: "org", id: "alpha" })).toBeNull();
  });
});
