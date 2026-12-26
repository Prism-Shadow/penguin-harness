/**
 * No screen looks for "the dialog" in the whole document: one that waits on a page that was left is
 * there too, and often first, so its field would be asked instead of the one on screen.
 * `inOpenDialog` and `focusFirstInvalid` (lib/kit-layers.ts) look in the page in front.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scanSourceRoots } from "../../ui/src/testing/source-roots";
import { REPO_ROOT } from "./helpers/roots";

const LOOKS_FOR_A_DIALOG =
  /document\s*\.querySelector(?:All)?(?:<[^>]*>)?\(\s*["'`]\[data-slot="(?:alert-)?(?:dialog|sheet)-/;

describe("the dialog in front", () => {
  it("is what the scan means", () => {
    expect(`document
      .querySelector<HTMLElement>('[data-slot="dialog-content"] [aria-invalid="true"]')`).toMatch(
      LOOKS_FOR_A_DIALOG,
    );
    expect(`inOpenDialog('[data-slot="dialog-body"] input')`).not.toMatch(LOOKS_FOR_A_DIALOG);
  });

  it("is never looked up in the whole document", () => {
    const roots = Object.fromEntries(
      ["packages/web/src", "library", "plugins"].map((dir) => [dir, join(REPO_ROOT, dir)]),
    );
    const { files } = scanSourceRoots(roots, { repoRoot: REPO_ROOT, extensions: [".ts", ".tsx"] });
    const screens = files.filter(({ id }) => !id.includes("/test/"));
    expect(screens.map(({ id }) => id)).toContain("library/model/src/web/models/models-page.tsx");
    expect(screens.filter(({ text }) => LOOKS_FOR_A_DIALOG.test(text)).map(({ id }) => id)).toEqual(
      [],
    );
  });
});
