/**
 * Guard: every Desktop & Web UI source tree (`packages/desktop/src`, `packages/web/src`,
 * `library/<domain>/src/web`, `plugins/<plugin>/src/web`, and `packages/ui/src/components`)
 * renders standardized compound primitives (`@prismshadow/penguin-ui/primitives`) and named
 * icons (`@prismshadow/penguin-ui/icons`).
 *
 * - Given the full repository source trees, when `scripts/verify-ui-migration.mjs` parses them
 *   with TypeScript's AST and symbol exports, it exits 0 with zero legacy JSX tags, zero leaked
 *   root primitive imports, and zero inline `ICONS.*` JSX attributes.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "./helpers/roots";

describe("UI migration completeness across Desktop, Web, Library, Plugins, and UI components", () => {
  it("reports 100% migration with zero legacy JSX tags or leaked root primitive imports", () => {
    const out = execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, "scripts/verify-ui-migration.mjs")],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    expect(out).toContain("verify-ui-migration: 100% MIGRATED (0 violations).");
  });
});
