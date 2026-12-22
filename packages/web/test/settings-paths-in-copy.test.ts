/**
 * What the app tells people about where a setting is: every 「设置 › …」 and "Settings › …" in the
 * copy that ships (the dictionaries, the release notes, the plugins' and the CLI's messages) names
 * a page Settings has, by the name it has there. A page that moves or is renamed takes its
 * directions with it.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { SETTINGS_CATEGORIES } from "../src/lib/settings-categories";
import { zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** The source folders whose text people read: the Web App's, every plugin's, the libraries' CLI. */
const FOLDERS = [
  "packages/web/src/lib",
  "packages/cli/src",
  ...["plugins", "library"].flatMap((group) =>
    readdirSync(join(ROOT, group), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(group, entry.name, "src")),
  ),
];

function sources(folder: string): string[] {
  try {
    return readdirSync(join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) return entry.name === "test" ? [] : sources(path);
      return /\.tsx?$/.test(entry.name) ? [path] : [];
    });
  } catch {
    // A plugin of Skills alone has no source.
    return [];
  }
}

/** The names a direction may start with: every category's, in one language. */
const names = (d: typeof zh) =>
  SETTINGS_CATEGORIES.map((category) => d.settingsPage.categories[category].title);

/** The directions of a file's text, comments aside; the operating system's own settings too. */
function directions(text: string): string[] {
  return text
    .split("\n")
    .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
    .flatMap((line) =>
      [...line.matchAll(/(系统)?(设置|Settings) › (.*)/g)]
        .filter((m) => m[1] === undefined)
        .map((m) => `${m[2]} › ${m[3]!}`),
    );
}

it("directs people to pages Settings has", () => {
  const known = [
    ...names(zh).map((n) => `设置 › ${n}`),
    ...names(en).map((n) => `Settings › ${n}`),
  ];
  const wrong = FOLDERS.flatMap(sources).flatMap((path) =>
    directions(readFileSync(join(ROOT, path), "utf8"))
      .filter((direction) => !known.some((name) => direction.startsWith(name)))
      .map((direction) => `${relative(ROOT, join(ROOT, path))}: ${direction.slice(0, 40)}`),
  );
  expect(wrong).toEqual([]);
});
