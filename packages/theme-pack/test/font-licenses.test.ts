/**
 * Every font the app ships carries its licence, as the OFL asks: a dependency
 * `@fontsource[-variable]/<family>` has its text copied to `fonts/LICENSES/<family>.txt`, a font
 * without a package stands in `vendored-fonts.json` with the licensor's own text.
 */
import { existsSync, globSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { expect, it } from "vitest";
import { FONT_CREDITS, ICON_CREDITS } from "../../kit/src/fonts/credits.js";
import { stripCssComments } from "../src/testing/index.js";
import { PACKAGE_DIR, SRC_DIR } from "./helpers/paths.js";

const FONTS = join(SRC_DIR, "fonts");
const LICENSES = join(FONTS, "LICENSES");
const NODE_MODULES = join(PACKAGE_DIR, "node_modules");
const FONT_PACKAGE = /^@fontsource(?:-variable)?\/([a-z0-9-]+)$/;
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));

const vendored = Object.values(
  json(join(FONTS, "vendored-fonts.json")) as Record<
    string,
    { family: string; files: string; license: string; licenseTitle: string }
  >,
);
const manifest = json(join(PACKAGE_DIR, "package.json"));
const packages = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).filter(
  (name) => FONT_PACKAGE.test(name),
);
const licenceOf = (name: string) => `${FONT_PACKAGE.exec(name)![1]}.txt`;
const kept = (dir: string) => readdirSync(dir).filter((name) => name.endsWith(".txt"));
/** As the repository stores text: LF, no trailing spaces, one final newline. */
const normal = (text: string) =>
  `${text
    .split(/\r\n?|\n/)
    .map((line) => line.trimEnd())
    .join("\n")
    .trimEnd()}\n`;

it("keeps one licence for each font, and none for a font that is gone", () => {
  const wanted = [...packages.map(licenceOf), ...vendored.map((font) => basename(font.license))];
  expect(kept(LICENSES).sort()).toEqual(wanted.sort());
});

it.each(packages)("%s: the text is the package's own, and one a bundled font may carry", (name) => {
  const dir = join(NODE_MODULES, name);
  const own = ["LICENSE", "LICENSE.txt", "LICENSE.md", "OFL.txt"].find((file) =>
    existsSync(join(dir, file)),
  );
  const text = readFileSync(join(LICENSES, licenceOf(name)), "utf8");
  expect(text).toBe(normal(readFileSync(join(dir, own!), "utf8")));
  expect(text).toMatch(/SIL OPEN FONT LICENSE|Apache License|Permission is hereby granted/i);
});

it.each(vendored)("$family, which has no package, names its licence", (font) => {
  expect(readFileSync(join(PACKAGE_DIR, font.license), "utf8")).toContain(font.licenseTitle);
});

it("loads and holds no font without a licence", () => {
  const isOurs = (path: string) =>
    path.endsWith(".woff2") &&
    vendored.some((font) => relative(PACKAGE_DIR, path).startsWith(font.files));
  const loaded = globSync("{fonts,themes}/**/*.css", { cwd: SRC_DIR }).flatMap((file) => {
    const path = join(SRC_DIR, file);
    const css = stripCssComments(readFileSync(path, "utf8"));
    return [...css.matchAll(/(?:url\(\s*|@import\s+)["']?([^"')]+)/g)]
      .map((m) => m[1]!.trim())
      .filter((to) => !to.startsWith("data:"))
      .map((to) => (to.startsWith("@") ? join(NODE_MODULES, to) : resolve(dirname(path), to)));
  });
  const known = (path: string) => {
    const [scope, name] = relative(NODE_MODULES, path).split("/");
    if (scope!.startsWith("@")) return packages.includes(`${scope}/${name}`);
    return /\.(css|webp|svg|png)$/.test(path) || isOurs(path);
  };
  expect(loaded.filter((path) => path.startsWith(NODE_MODULES)).length).toBeGreaterThan(0);
  expect(loaded.filter((path) => !known(path) || !existsSync(path))).toEqual([]);
  const held = globSync("src/**/*.{woff2,woff,ttf,otf,eot}", { cwd: PACKAGE_DIR });
  expect(held.filter((path) => !isOurs(join(PACKAGE_DIR, path)))).toEqual([]);
});

it("shows every licence on the Credits page, with the file's own text", () => {
  for (const [dir, credits] of [
    [LICENSES, FONT_CREDITS],
    [join(FONTS, "icons"), ICON_CREDITS],
  ] as const) {
    expect(credits.map((credit) => `${credit.id}.txt`).sort()).toEqual(kept(dir).sort());
    for (const { id, licenseText } of credits)
      expect(licenseText, id).toBe(readFileSync(join(dir, `${id}.txt`), "utf8"));
  }
});
