/**
 * What the site serves for an Agent to rebuild the home page's apps from, each of them.
 *
 * - Given the README's download commands, every file they fetch is served, and nothing else is
 *   needed to check them.
 * - Given the checksums, they are those of the files.
 * - Given a served source file, every import in it leads to a served file or to React.
 * - Given the README, nothing in it is left to fill in.
 * - Given somebody opens the folder in a browser, they read the README.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { recreateFiles } from "../scripts/recreate-plugin";
import { RECREATABLE } from "../src/components/recreate/address";
import type { RecreatableId } from "../src/components/recreate/address";

const text = (files: Map<string, string | Buffer>, name: string) => String(files.get(name));

/** The files the README's `curl` lines fetch. */
const fetched = (readme: string) =>
  [...readme.matchAll(/^curl .*?"\$BASE\/([^"{]*)(?:\{([^}]*)\}([^"]*))?"/gm)].flatMap(
    ([, before, names, after]) =>
      names === undefined ? [before!] : names.split(",").map((name) => `${before}${name}${after}`),
  );

describe.each(Object.keys(RECREATABLE) as RecreatableId[])("the files to rebuild %s from", (id) => {
  const files = recreateFiles(id);
  const readme = text(files, "README.md");
  const listed = text(files, "SHA256SUMS")
    .trim()
    .split("\n")
    .map((line) => line.split("  ") as [string, string]);

  it("are all fetched by the commands in the README, with their checksums", () => {
    expect(fetched(readme).sort()).toEqual(
      [...listed.map(([, name]) => name), "SHA256SUMS"].sort(),
    );
  });

  it("have the checksums that are served beside them", () => {
    for (const [sum, name] of listed)
      expect(createHash("sha256").update(files.get(name)!).digest("hex")).toBe(sum);
  });

  it("import only one another, by the names they are served under, and React", () => {
    const sources = [...files.keys()].filter((name) => /\.tsx?$/.test(name));
    expect(sources.length).toBeGreaterThan(0);
    for (const name of sources) {
      for (const [, wanted] of text(files, name).matchAll(/(?:from |import\()"([^"]+)"/g)) {
        if (wanted === "react") continue;
        const target = path.posix.join(path.posix.dirname(name), wanted!);
        expect(target).toMatch(/\.js$/);
        const there = [".ts", ".tsx"].some((end) => files.has(target.replace(/\.js$/, end)));
        expect(there, `${name} -> ${wanted}`).toBe(true);
      }
    }
  });

  it("have a README with nothing left to fill in", () => {
    expect(readme).not.toMatch(/\{\{|undefined/);
    expect(readme).toContain(RECREATABLE[id].name);
  });

  it("show the README to who opens the folder", () => {
    // Wherever the site is served, the links name whole paths in it.
    const page = text(recreateFiles(id, "/preview/"), "index.html");
    expect(page).toContain("## Build it");
    expect(page).toContain(`href="/preview/recreate/${id}/SHA256SUMS"`);
    expect(page).not.toContain("<current Agent id>");
  });
});

it("serves the page's own source, but for the ending of the imports", () => {
  const own = readFileSync(new URL("../src/sections/harness-os/game/play.ts", import.meta.url));
  const served = text(recreateFiles("night-racer"), "game/play.ts");
  expect(served.replaceAll('.js"', '"')).toBe(String(own));
});
