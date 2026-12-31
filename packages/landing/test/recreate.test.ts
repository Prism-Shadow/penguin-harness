/**
 * What the site serves for an Agent to rebuild the racing game from.
 *
 * - Given the README's download commands, every file they fetch is served, and nothing else is
 *   needed to check them.
 * - Given the checksums, they are those of the files.
 * - Given a served source file, every import in it leads to a served file or to React.
 * - Given somebody opens the folder in a browser, they read the README.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { recreateFiles } from "../scripts/recreate-plugin";

const files = recreateFiles();
const text = (name: string) => String(files.get(name));
const listed = text("SHA256SUMS")
  .trim()
  .split("\n")
  .map((line) => line.split("  ") as [string, string]);

/** The files the README's `curl` lines fetch. */
const fetched = [...text("README.md").matchAll(/"\$BASE\/([^"{]*)\{([^}]*)\}([^"]*)"/g)].flatMap(
  ([, before, names, after]) => names!.split(",").map((name) => `${before}${name}${after}`),
);

describe("the files to rebuild the game from", () => {
  it("are all fetched by the commands in the README, with their checksums", () => {
    expect(fetched.sort()).toEqual([...listed.map(([, name]) => name), "SHA256SUMS"].sort());
  });

  it("have the checksums that are served beside them", () => {
    for (const [sum, name] of listed)
      expect(createHash("sha256").update(files.get(name)!).digest("hex")).toBe(sum);
  });

  it("import only one another, by the names they are served under, and React", () => {
    const sources = [...files.keys()].filter((name) => /\.tsx?$/.test(name));
    expect(sources.length).toBeGreaterThan(0);
    for (const name of sources) {
      for (const [, wanted] of text(name).matchAll(/(?:from |import\()"([^"]+)"/g)) {
        if (wanted === "react") continue;
        const target = path.posix.join(path.posix.dirname(name), wanted!);
        expect(target).toMatch(/\.js$/);
        expect(files.has(target.replace(/\.js$/, ".ts")), `${name} -> ${wanted}`).toBe(true);
      }
    }
  });

  it("are the section's own, but for the ending of the imports", () => {
    const own = readFileSync(new URL("../src/sections/harness-os/game/play.ts", import.meta.url));
    expect(text("game/play.ts").replaceAll('.js"', '"')).toBe(String(own));
  });

  it("show the README to who opens the folder", () => {
    expect(text("index.html")).toContain("racing game through a city at night");
    expect(text("index.html")).not.toContain("<current Agent id>");
    // Wherever the site is served, the links name whole paths in it.
    const page = String(recreateFiles("/preview/").get("index.html"));
    expect(page).toContain('href="/preview/recreate/night-racer/race.tsx"');
  });
});
