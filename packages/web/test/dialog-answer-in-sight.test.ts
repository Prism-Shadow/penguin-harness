/**
 * What a dialog answers to its buttons stands over its footer, outside the body that scrolls. At the
 * end of the fields it is below the visible part of a long form, and the press seems to do nothing.
 *
 * The scan reads every screen of the app, the libraries and the plugins, and finds a body that ends
 * in an alert or in an error outside a field.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scanSourceRoots } from "../../ui/src/testing/source-roots";
import { REPO_ROOT } from "./helpers/roots";

const LAST =
  /(?:<\/Alert>|<ErrorLine\b[^<]*\/>|<\/FieldError>)\s*\)?\}?\s*(?:<\/Field(?:Group|Set)>\s*)*<\/DialogBody>/g;

const endsInAnswer = (text: string) => [...text.matchAll(LAST)].length;

const roots = Object.fromEntries([
  ["packages/web/src", join(REPO_ROOT, "packages/web/src")],
  ...["library", "plugins"].flatMap((group) =>
    readdirSync(join(REPO_ROOT, group))
      .map((name) => `${group}/${name}/src/web`)
      .filter((dir) => existsSync(join(REPO_ROOT, dir)))
      .map((dir) => [dir, join(REPO_ROOT, dir)]),
  ),
]) as Record<string, string>;

describe("a dialog's answer", () => {
  it.each([
    [
      "an alert at the end of the fields",
      "{refused && (<Alert>…</Alert>\n)}\n</FieldGroup>\n</DialogBody>",
    ],
    ["an error line", "{e && <ErrorLine message={e} />}</FieldGroup></DialogBody>"],
    ["an error of no field", "<FieldError>{failed}</FieldError></FieldGroup></DialogBody>"],
  ])("is seen as %s", (_what, source) => {
    expect(endsInAnswer(source)).toBe(1);
  });

  it.each([
    ["a field's own error", "<FieldError>{error}</FieldError></Field></FieldGroup></DialogBody>"],
    ["an answer over the footer", "</DialogBody><FieldError>{failed}</FieldError><DialogFooter>"],
  ])("lets %s be", (_what, source) => {
    expect(endsInAnswer(source)).toBe(0);
  });

  it("is never the last line of the part that scrolls", () => {
    const scan = scanSourceRoots(roots, { repoRoot: REPO_ROOT, extensions: [".tsx"] });
    expect(scan.files.filter((file) => file.text.includes("<DialogBody")).length).toBeGreaterThan(
      20,
    );
    expect(scan.files.filter((file) => endsInAnswer(file.text) > 0).map((file) => file.id)).toEqual(
      [],
    );
  });
});
