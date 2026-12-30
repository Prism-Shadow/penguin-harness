/**
 * The compositions of the penguin-plugin Skill are copied as they stand, so each one
 * - compiles as a page of an app, with the server's compiler against the kit of this commit;
 * - gets no hint and no finding of the UI rules, as no page made from it should;
 * - says at its top when to take it, and names only files that are there;
 * - draws each of its states, and its example data without a fault that look.mjs finds.
 * The handler part compiles where its comment says to put it. What it does: ask-agent-handler.test.ts.
 */
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { scan } from "@prismshadow/penguin-library-ui-rules";
import { compileWorkbench } from "../../../library/workbench/src/compile.js";
import { installHarnessTypes } from "../../../library/workbench/src/harness-types.js";
import { findHints } from "../../../library/workbench/src/page-hints.js";
import type { WorkbenchFolder } from "../../../library/workbench/src/store.js";
import { compile, COMPOSITIONS, EXAMPLES, examples, names, serve } from "./compositions/page.js";

const skill = path.join(COMPOSITIONS, "..");
const repo = path.join(skill, "../../../..");
const read = (file: string) => readFileSync(path.join(COMPOSITIONS, file), "utf8");
const root = mkdtempSync(path.join(os.tmpdir(), "penguin-compositions-"));
let made: Awaited<ReturnType<typeof compile>>;
beforeAll(async () => {
  made = await compile(root);
}, 180_000);
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("the finished pages to look at", () => {
  it.each(examples)("%s compiles, and gets no hint", (name) => {
    expect([...made.files.keys()]).toContain(`ui/example-${name}.js`);
    const page = {
      path: "ui/app.tsx",
      text: readFileSync(path.join(EXAMPLES, name, "app.tsx"), "utf8"),
    };
    const components = Object.keys(made.runtime.manifest.kit!.parts!);
    expect(findHints({ pages: [page], components })).toEqual([]);
  });

  it("each has a wide picture and one on a phone, kept as text", async () => {
    const folder = path.join(root, "pictures");
    const script = path.join(skill, "scripts/examples.mjs");
    const { stdout } = await promisify(execFile)(process.execPath, [script, folder]);
    const files = stdout.trim().split("\n");
    expect(files.map((file) => path.basename(file)).sort()).toEqual(
      examples.flatMap((name) => [`${name}-phone.webp`, `${name}-wide.webp`]).sort(),
    );
    for (const file of files) expect(readFileSync(file).toString("latin1", 8, 12)).toBe("WEBP");
  });
});

/** Those that show how a page gets an area and a drawing of its own: the only colors written out. */
const DRAWN = ["lead", "list-and-detail", "steps"];

describe("the compositions", () => {
  it("each compile as a page of an app", () => {
    for (const name of names) expect([...made.files.keys()]).toContain(`ui/${name}.js`);
  });

  it.each(names)("%s is written as the rules ask", (name) => {
    const page = { path: `ui/${name}.tsx`, text: read(`${name}.tsx`) };
    const components = Object.keys(made.runtime.manifest.kit!.parts!);
    expect(components).toContain("Button");
    expect(findHints({ pages: [page], components })).toEqual([]);
    const { findings } = scan([page], { surface: "product" });
    expect(
      findings.filter(({ rule }) => !(DRAWN.includes(name) && rule === "fixed-color")),
    ).toEqual([]);
  });

  it.each(names)("%s says when to take it, and names what is there", (name) => {
    const text = read(`${name}.tsx`);
    const top = /^(?:\/\/.*\n)+/.exec(text)![0];
    expect(top).toMatch(/\bTake it\b/);
    expect(top).toMatch(/\bReplace\b/);
    // Not one brings a margin of its own; the dialog's page needs none from it.
    expect(top).toMatch(/\bCopy it with cp\b/);
    if (name !== "edit-dialog") expect(top).toContain("goes into a `PageFrame`");
    const files = [...text.matchAll(/\b(?:kit\/flows|reference)\/[\w-]+\.md\b/g)].map((m) => m[0]);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(existsSync(path.join(skill, file)), file).toBe(true);
    for (const [, other] of top.matchAll(/`([a-z]+(?:-[a-z]+)*)`/g))
      if (other !== "wrong") expect(names).toContain(other);
    expect(text).toContain("export function Example(");
  });
});

// Written by `pnpm gen:ifaces`, before the server's own tests.
const table = path.join(repo, "packages/server/src/ifaces.json");
it.skipIf(!existsSync(table))(
  "the handler part compiles in an app's index.ts",
  async () => {
    const dir = path.join(root, "handler");
    await fs.mkdir(dir);
    installHarnessTypes(
      dir,
      JSON.parse(readFileSync(table, "utf8")),
      ["penguin#WorkbenchHost", "penguin#WorkbenchMain"],
      new Date(),
    );
    const source = new Map([
      ["package.json", '{ "type": "module" }'],
      ["agent-jobs.ts", read("ask-agent-handler.ts")],
      [
        "index.ts",
        `import type { WorkbenchPackage, WorkbenchResponse } from "@prismshadow/penguin-server/plugin";
import { agentJobs } from "./agent-jobs.js";
export default {
  modules: {
    Workbench: {
      create({ use }) {
        const agent = agentJobs(use.host);
        return {
          api: {
            main: {
              async handle(req): Promise<WorkbenchResponse> {
                const answer = await agent.handle(req);
                if (answer) return answer;
                await agent.change((state) => ({ ...state, orders: [] }));
                return { status: 404, body: { error: "no such route" } };
              },
            },
          },
        };
      },
    },
  },
} satisfies WorkbenchPackage;
`,
      ],
    ]);
    for (const [file, text] of source) await fs.writeFile(path.join(dir, file), text);
    const typescript = createRequire(path.join(repo, "library/workbench/package.json"))(
      "typescript",
    );
    const { files } = compileWorkbench(
      typescript,
      { id: "h", dir, revision: "1", files: [...source.keys()] } as WorkbenchFolder,
      new Map([...source].map(([file, text]) => [file, Buffer.from(text)])),
      null,
    );
    expect([...files.keys()]).toContain("agent-jobs.js");
  },
  60_000,
);

const browser = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find((file) => existsSync(file));

describe.skipIf(browser === undefined).concurrent("drawn", { timeout: 120_000 }, () => {
  let page: Awaited<ReturnType<typeof serve>>;
  beforeAll(async () => {
    page = await serve(made);
  });
  afterAll(() => page.stop());

  it("each state of each one draws something", async ({ expect }) => {
    const flags = ["--headless=new", "--disable-gpu", "--virtual-time-budget=5000", "--dump-dom"];
    const drawn = await new Promise<string>((resolve, reject) =>
      execFile(
        browser!,
        [...flags, `--user-data-dir=${path.join(root, "browser")}`, page.url],
        { maxBuffer: 2 ** 26 },
        (error, out) => (error ? reject(error) : resolve(out)),
      ),
    );
    const states = [...drawn.matchAll(/<section title="([\w-]+) (\w+)">(<\/section>)?/g)];
    expect(new Set(states.map((m) => m[1]))).toEqual(new Set(names));
    expect(states.filter((m) => m[3]).map((m) => `${m[1]} ${m[2]}`)).toEqual([]);
  });

  /** What look.mjs says about one address: its design, both widths, errors of the page. */
  const look = (address: string) =>
    new Promise<string>((resolve) => {
      const script = path.join(skill, "scripts/look.mjs");
      execFile(process.execPath, [script, "--url", address, "--design"], (_, out, err) =>
        resolve(out + err),
      );
    });

  it.for(names)("%s has no fault with its example data", async (name, { expect }) => {
    const said = await look(`${page.url}?name=${name}&state=data`);
    expect(said).toMatch(/^Looked at/);
    expect(said).not.toMatch(/^\d+\. |not judged/m);
  });
});
