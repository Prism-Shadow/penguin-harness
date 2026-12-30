/**
 * The rules about a page's design (library/ui-rules/rules, one file each) against the program that
 * measures them, look-design.mjs: every rule finds its own bad example, and none says anything about
 * a good one. Pages that were refused before are found too (./refused-pages.ts), and a page that is
 * still loading is said to be not judged. A rule without a check, or a check without a rule, fails.
 */
import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LOADING, REFUSED } from "./refused-pages.js";

const here = (file: string) => fileURLToPath(new URL(file, import.meta.url));
const rules = here("../../../library/ui-rules/rules/");
const scripts = here("../skills/penguin-plugin/scripts/");
const browser = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find((file) => existsSync(file));

const files = readdirSync(rules).filter((file) => file.endsWith(".md") && file !== "README.md");
const example = (text: string, kind: "Bad" | "Good") =>
  new RegExp(`## ${kind}\\n\\n\`\`\`html\\n([^]*?)\\n\`\`\``).exec(text)![1]!;
const said = (html: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const url = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><meta name="viewport" content="width=device-width">${html}`)}`;
    execFile(
      process.execPath,
      [path.join(scripts, "look.mjs"), "--url", url, "--design"],
      (_, out, err) => {
        if (err !== "" || !out.startsWith("Looked at")) reject(new Error(err || out));
        else resolve(out);
      },
    );
  });

const look = async (html: string) =>
  [...(await said(html)).matchAll(/^\d+\. .* \[([a-z-]+)\]$/gm)].map((m) => m[1]!);
const ids = files.map((name) => name.slice(0, -3));

describe("the rules about design", () => {
  it("each has a check, and each check a rule", () => {
    const measured = readFileSync(path.join(scripts, "look-design.mjs"), "utf8");
    const checks = new Set([...measured.matchAll(/\badd\(\s*"([a-z-]+)"/g)].map((m) => m[1]!));
    expect([...checks].sort()).toEqual(files.map((file) => file.slice(0, -3)).sort());
    for (const file of files)
      expect(readFileSync(path.join(rules, file), "utf8")).toContain(
        `\nid: ${file.slice(0, -3)}\n`,
      );
  });

  describe.skipIf(browser === undefined)("in a drawn page", { timeout: 240_000 }, () => {
    it.each(files)("%s finds its bad example and leaves the good one", async (file) => {
      const text = readFileSync(path.join(rules, file), "utf8");
      const [bad, good] = await Promise.all([
        look(example(text, "Bad")),
        look(example(text, "Good")),
      ]);
      expect(bad.filter((id) => ids.includes(id))).toEqual([file.slice(0, -3)]);
      expect(good.filter((id) => ids.includes(id))).toEqual([]);
    });

    it.each(REFUSED)("$rule finds $page, and is silent once it is repaired", async (one) => {
      const [bad, good] = await Promise.all([look(one.bad), look(one.good)]);
      expect(bad.filter((id) => ids.includes(id))).toEqual([one.rule]);
      expect(good.filter((id) => ids.includes(id))).toEqual([]);
    });

    it("a page that is still loading is not judged", async () => {
      expect(await said(LOADING)).toMatch(/^Design not judged \[wide\]: it still shows/m);
    });
  });
});
