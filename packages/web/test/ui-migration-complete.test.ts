/**
 * Guard: every Desktop & Web UI source tree (`packages/desktop/src`, `packages/web/src`,
 * `library/<domain>/src/web`, `plugins/<plugin>/src/web`, and `packages/ui/src/components`)
 * renders standardized compound primitives (`@prismshadow/penguin-ui/primitives`) and named
 * icons (`@prismshadow/penguin-ui/icons`).
 *
 * - Given the full repository source trees, when `scripts/verify-ui-migration.mjs` parses them
 *   with TypeScript's AST and symbol exports, it exits 0 with zero legacy JSX tags, zero leaked
 *   root primitive imports, and zero inline `ICONS.*` JSX attributes.
 * - Given adversarial inputs — namespace imports (`import * as UI`), aliased legacy imports
 *   (`import { Modal as M }`), spread attributes on `CardHeader` or `Tabs`, bracket `ICONS["x"]`
 *   indexing, and unrelated local `function Menu()` declarations — the AST audit flags every
 *   evasion and ignores local non-UI components.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- verify-ui-migration.mjs is an untyped Node verification module
import { auditSourceText } from "../../../scripts/verify-ui-migration.mjs";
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

  it("catches namespace imports, aliased legacy tags, prop spreads, and bracket ICONS indexing while ignoring local components", () => {
    const namespaceAndAlias = auditSourceText({
      rel: "packages/web/src/features/example.tsx",
      text: `
        import * as UI from "@prismshadow/penguin-ui";
        import { Modal as M, ICONS as I } from "@prismshadow/penguin-ui";
        import { CardHeader as CH, Tabs as T } from "@prismshadow/penguin-ui/primitives";
        import { IconGlyph } from "@prismshadow/penguin-ui/icons";
        export function Demo(props: Record<string, unknown>) {
          return (
            <div>
              <UI.Notice tone="info">hi</UI.Notice>
              <M open title="t" onClose={() => {}}>b</M>
              <CH {...props} />
              <T {...props} />
              <IconGlyph d={I["plus"]} />
              <IconGlyph d={UI.ICONS.trash} />
              <IconGlyph {...{ d: I["plus"] }} />
              <IconGlyph d={Object.values(I)[0]} />
            </div>
          );
        }
      `,
      checkImports: true,
    });
    expect(namespaceAndAlias.leakedImportViolations).toHaveLength(2);
    expect(namespaceAndAlias.legacyTagViolations).toEqual([
      "packages/web/src/features/example.tsx:9 renders legacy <UI.Notice> (Notice)",
      "packages/web/src/features/example.tsx:10 renders legacy <M> (Modal)",
      "packages/web/src/features/example.tsx:11 spreads props onto <CH {...}> (pass explicit compound slots)",
      "packages/web/src/features/example.tsx:12 spreads props onto <T {...}> (pass explicit value/onValueChange)",
    ]);
    expect(namespaceAndAlias.inlineIconsViolations).toEqual([
      'packages/web/src/features/example.tsx:13 passes inline ICONS reference ({I["plus"]}) on <IconGlyph>',
      "packages/web/src/features/example.tsx:14 passes inline ICONS reference ({UI.ICONS.trash}) on <IconGlyph>",
      'packages/web/src/features/example.tsx:15 passes inline ICONS reference ({...{ d: I["plus"] }}) on <IconGlyph>',
      "packages/web/src/features/example.tsx:16 passes inline ICONS reference ({Object.values(I)[0]}) on <IconGlyph>",
    ]);

    const localMenu = auditSourceText({
      rel: "packages/web/src/features/local.tsx",
      text: `
        function Menu({ children }: { children?: React.ReactNode }) {
          return <nav>{children}</nav>;
        }
        export const View = () => <Menu>local</Menu>;
      `,
      checkImports: true,
    });
    expect(localMenu.legacyTagViolations).toEqual([]);
    expect(localMenu.leakedImportViolations).toEqual([]);
    expect(localMenu.inlineIconsViolations).toEqual([]);

    const uiLocalMenuImport = auditSourceText({
      rel: "packages/ui/src/components/custom/panel.tsx",
      text: `
        import { Menu } from "./local-helper";
        export const Panel = () => <Menu>not overlays/menu</Menu>;
      `,
      checkImports: false,
    });
    expect(uiLocalMenuImport.legacyTagViolations).toEqual([]);

    const uiLegacyMenuImport = auditSourceText({
      rel: "packages/ui/src/components/custom/panel.tsx",
      text: `
        import { Menu } from "../overlays/menu/menu";
        export const Panel = () => <Menu label="legacy">item</Menu>;
      `,
      checkImports: false,
    });
    expect(uiLegacyMenuImport.legacyTagViolations).toEqual([
      "packages/ui/src/components/custom/panel.tsx:3 renders legacy <Menu> (Menu)",
    ]);
  });
});
