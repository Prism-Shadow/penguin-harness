/**
 * Argument completion behavior for `/permissions` (`commands.ts`).
 *
 * - Given `/permissions` with an empty or whitespace argument, when argument completions are
 *   requested, all four approval modes (`always-ask`, `read-only`, `allow-all`, `deny-all`) are
 *   offered.
 * - Given a partial, shared, or differently cased prefix, when argument completions are requested,
 *   the matching lowercase modes are offered so Tab/Enter completes them.
 * - Given an already-exact approval mode (including trailing space), when argument completions are
 *   requested, `null` is returned so Enter submits immediately instead of re-completing the same
 *   value.
 * - Given an unknown prefix, when argument completions are requested, `null` is returned.
 */
import { describe, expect, it } from "vitest";
import { buildTuiSlashCommands } from "../src/tui/commands.js";
import { getTuiCopy } from "../src/tui/copy.js";

function completePermissions(prefix: string) {
  const cmd = buildTuiSlashCommands({ copy: getTuiCopy("en"), getModels: () => [] }).find(
    (entry) => entry.name === "permissions",
  );
  if (!cmd?.getArgumentCompletions) {
    throw new Error("missing /permissions argument completions");
  }
  return cmd.getArgumentCompletions(prefix);
}

describe("/permissions argument completions", () => {
  it("lists all four approval modes when no prefix is typed", () => {
    const expected = ["always-ask", "read-only", "allow-all", "deny-all"].map((mode) => ({
      value: mode,
      label: mode,
    }));
    expect(completePermissions("")).toEqual(expected);
    expect(completePermissions("   ")).toEqual(expected);
  });

  it("retains prefix and case-normalizing completions for incomplete input", () => {
    expect(completePermissions("a")).toEqual([
      { value: "always-ask", label: "always-ask" },
      { value: "allow-all", label: "allow-all" },
    ]);
    expect(completePermissions("read")).toEqual([{ value: "read-only", label: "read-only" }]);
    expect(completePermissions("READ-ONLY")).toEqual([{ value: "read-only", label: "read-only" }]);
  });

  it("returns null once the argument already matches any approval mode exactly", () => {
    for (const mode of ["always-ask", "read-only", "allow-all", "deny-all"]) {
      expect(completePermissions(mode)).toBeNull();
      expect(completePermissions(`${mode} `)).toBeNull();
    }
  });

  it("returns null when no approval mode matches the prefix", () => {
    expect(completePermissions("unknown")).toBeNull();
  });
});
