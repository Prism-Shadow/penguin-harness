import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  collectScopedChangelog,
  extractVersionNotes,
  mergeMonthlyReleaseNotes,
} from "../plugin-changelog.mjs";

function makeTempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-plugin-changelog-"));
  fs.mkdirSync(path.join(dir, "changelog", "unreleased"), { recursive: true });
  fs.mkdirSync(path.join(dir, "plugins", "demo-plugin"), { recursive: true });
  return dir;
}

describe("scripts/plugin-changelog.mjs", () => {
  it("collects path-scoped entries from changelog/unreleased and extracts via keep-a-changelog", () => {
    const root = makeTempRepo();
    fs.writeFileSync(
      path.join(root, "changelog", "unreleased", "2026-12-03-demo.md"),
      [
        "# Demo plugin feature",
        "",
        "- **Date:** 2026-12-03",
        "- **Type:** feature",
        "- **Scope:** `plugins/demo-plugin`, `server`",
        "- **PR:** [#42](https://github.com/Prism-Shadow/penguin-harness/pull/42)",
        "",
        "Added demo capability.",
        "",
      ].join("\n"),
    );
    fs.writeFileSync(
      path.join(root, "changelog", "unreleased", "2026-12-03-other.md"),
      [
        "# Unrelated change",
        "",
        "- **Date:** 2026-12-03",
        "- **Type:** fix",
        "- **Scope:** `plugins/other-plugin`",
        "",
        "Should not match demo-plugin.",
        "",
      ].join("\n"),
    );

    const collected = collectScopedChangelog({
      rootDir: root,
      scopeDir: "plugins/demo-plugin",
      version: "0.1.0",
      date: "2026-12-03",
    });
    expect(collected.matchedCount).toBe(1);
    expect(collected.output).toContain("## [0.1.0] - 2026-12-03");
    expect(collected.output).toContain("### Added");
    expect(collected.output).toContain("Demo plugin feature: Added demo capability.");
    expect(collected.output).not.toContain("Unrelated change");

    const extracted = extractVersionNotes({
      rootDir: root,
      scopeDir: "plugins/demo-plugin",
      version: "0.1.0",
    });
    expect(extracted.version).toBe("0.1.0");
    expect(extracted.body).toContain("### Added");
    expect(extracted.body).toContain(
      "[#42](https://github.com/Prism-Shadow/penguin-harness/pull/42)",
    );

    expect(() =>
      extractVersionNotes({
        rootDir: root,
        scopeDir: "plugins/demo-plugin",
        version: "0.2.0",
      }),
    ).toThrow(/Version 0\.2\.0 not found/);
  });

  it("idempotently merges and updates entries inside monthly rolling release notes", () => {
    const first = mergeMonthlyReleaseNotes({
      existingBody: "",
      pkg: "agent-state-gix",
      version: "0.1.0",
      tag: "agent-state-gix/v0.1.0",
      notes: "### Added\n\n- Initial release",
      month: "2026-12",
    });
    expect(first).toContain("2026-12");
    expect(first).toContain("## agent-state-gix `v0.1.0`");

    const second = mergeMonthlyReleaseNotes({
      existingBody: first,
      pkg: "agent-state-gitcl",
      version: "0.1.0",
      tag: "agent-state-gitcl/v0.1.0",
      notes: "### Added\n\n- CLI engine",
      month: "2026-12",
    });
    expect(second).toContain("## agent-state-gitcl `v0.1.0`");
    expect(second).toContain("## agent-state-gix `v0.1.0`");

    // Re-running same pkg@version updates in place rather than duplicating.
    const updated = mergeMonthlyReleaseNotes({
      existingBody: second,
      pkg: "agent-state-gix",
      version: "0.1.0",
      tag: "agent-state-gix/v0.1.0",
      notes: "### Added\n\n- Updated initial release",
      month: "2026-12",
    });
    expect(updated.match(/<!-- plugin-release:agent-state-gix@0\.1\.0 -->/g)?.length).toBe(1);
    expect(updated).toContain("Updated initial release");
    expect(updated).toContain("## agent-state-gitcl `v0.1.0`");
  });
});
