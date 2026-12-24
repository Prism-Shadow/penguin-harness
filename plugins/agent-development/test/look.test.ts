/**
 * look.mjs of the penguin-plugin Skill draws a page in an installed browser and says what is wrong
 * with it. Each fault a person would see is named once, with its element; a sound page gets no line,
 * the two kinds that once cried wolf included (small targets, controls without a name).
 * A machine without a browser is told apart from a page without faults.
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("../skills/penguin-plugin/scripts/look.mjs", import.meta.url));
const browser = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find((file) => existsSync(file));

interface Looked {
  code: number;
  out: string;
  err: string;
}
const look = (args: string[], env: NodeJS.ProcessEnv = {}): Promise<Looked> =>
  new Promise((resolve) => {
    execFile(
      process.execPath,
      [script, ...args],
      { env: { ...process.env, ...env } },
      (error, out, err) =>
        resolve({ code: typeof error?.code === "number" ? error.code : 0, out, err }),
    );
  });
const page = (body: string, css = ""): string =>
  `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><meta name="viewport" content="width=device-width"><style>body{font:16px sans-serif;margin:24px;color:#222;background:#fff}${css}</style>${body}`)}`;

const SOUND = page(
  `<header><h1>Stock</h1></header><main><p>12 items</p><button aria-label="Close" class="x">×</button>
   <svg tabindex="0" width="60" height="20"><rect width="20" height="20"/></svg>
   <span class="sr">Only for a screen reader, far too long to be seen</span>
   <label>Temperature <input inputmode="decimal"></label></main>`,
  `.x{width:16px;height:16px;padding:0} .sr{position:absolute;width:1px;height:1px;overflow:hidden;white-space:nowrap}
   svg:focus-visible,button:focus-visible,input:focus-visible{outline:2px solid #06c;outline-offset:2px}`,
);
const FAULTY = page(
  `<header><h1>Stock</h1></header>
   <main><p class="pale">Nothing here yet</p><button class="go">Save it</button>
   <select><option>A very long name of a meeting that nobody shortened, with the whole of its agenda in it</option></select>
   <label>Amount <input id="amount" inputmode="decimal"></label>
   <label>Note <input id="note" type="text" maxlength="20"></label></main>
   <script>amount.addEventListener("input", () => { amount.value = amount.value.replace(/[^0-9.]/g, ""); });</script>`,
  `main{padding-left:30px} .pale{color:#bbb} .go{background:#222;color:#fff;border:0;padding:8px}
   .go:hover{background:#eee} button:focus{outline:none} select{width:600px}`,
);

describe.skipIf(browser === undefined)("the look at a drawn page", { timeout: 90_000 }, () => {
  it("finds nothing on a sound page", async () => {
    const seen = await look(["--url", SOUND]);
    expect(seen.err).toBe("");
    expect(seen.out).toContain("Nothing wrong found.");
    expect(seen.code).toBe(0);
  });

  it("names what a person would see, each fault once, with its element", async () => {
    const { code, out } = await look(["--url", FAULTY]);
    expect(code).toBe(1);
    const lines = out.split("\n").filter((line) => /^\d+\. /.test(line));
    for (const part of [
      /<p\.pale>.*hard to read: 1\.9:1/,
      /under the pointer.*<button\.go>.*as good as gone/,
      /\[narrow.*<select>.*outside the page at 390 px/,
      /<h1>.*starts at 24 px and the content under it at 54 px/,
      /with Tab.*<button\.go>.*same with and without/,
      /<input#amount>.*“-5” into “5”/,
      /<input#note>.*after 20 characters/,
    ])
      expect(
        lines.filter((line) => part.test(line)),
        String(part),
      ).toHaveLength(1);
  });

  it("runs the script it is given first, and waits for it", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "look-test-"));
    try {
      const file = path.join(dir, "fill.js");
      await writeFile(
        file,
        `await new Promise((done) => setTimeout(done, 50));
         document.querySelector("main").insertAdjacentHTML("beforeend", '<p id="late" style="color:#ccc">Added late</p>');`,
      );
      const { out } = await look(["--url", SOUND, "--do", file]);
      expect(out).toMatch(/<p#late>.*hard to read/);
      expect(out).not.toContain("Seen only as it opens");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("the look without what it needs", () => {
  it("says how to call it outside a Session", async () => {
    const env = { PENGUIN_API_URL: "", PENGUIN_API_TOKEN: "", PENGUIN_PROJECT_ID: "" };
    const { code, err } = await look(["agent", "app"], env);
    expect(code).toBe(2);
    expect(err).toContain("Usage: node look.mjs");
  });
});
