/**
 * What the compile of a workbench's pages keeps for the next one: where the imports between the
 * server's declarations lead.
 *
 * - Given a page compiled again, those imports are not looked up again; and once the declarations
 *   have lain unchanged for a moment, neither copy of them is read again.
 * - Given other declarations on the server, even of the same size and age, then the next compile
 *   goes by the new ones.
 * - Given somebody changed the copy in the workbench's folder, then the server's are back in place
 *   and the page is checked against them.
 * - Given a file of the pages that comes or goes between two compiles, then it is found or missed;
 *   so is one that a declaration of the workbench's own names, outside `ui/`.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import typescript from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webDistWithUiRuntime } from "../../../packages/server/test/fixtures/workbench-runtime.js";
import { compileWorkbenchUi } from "../src/compile-ui.js";
import type { WorkbenchFolder } from "../src/store.js";
import { requireUiRuntime } from "../src/ui-runtime.js";

const PAGE = `import { Box } from "@prismshadow/penguin-ui";
export const page = <Box size="small" />;
`;

describe("the pages of a workbench, compiled again", { timeout: 60_000 }, () => {
  let root = "";
  let dir = "";
  /** The server's declarations, and the workbench's copy. */
  let server = "";
  let copy = "";
  let files: Record<string, string> = {};
  let revision = 0;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "compile-ui-"));
    dir = path.join(root, "desk");
    await webDistWithUiRuntime(root);
    server = path.join(root, "web-dist", "workbench-runtime", "types", "node_modules");
    copy = path.join(dir, ".harness", "ui", "node_modules");
    // The UI package takes the size of its Box from a package beside it, which names its file.
    await fs.writeFile(
      path.join(server, "@prismshadow", "penguin-ui", "index.d.ts"),
      `import type { ReactElement } from "react";
import type { Size } from "sizes";
export declare function Box(props: { size: Size }): ReactElement;
`,
    );
    await fs.mkdir(path.join(server, "sizes"));
    await fs.writeFile(path.join(server, "sizes", "a.d.ts"), 'export type Size = "small";\n');
    await fs.writeFile(path.join(server, "sizes", "b.d.ts"), 'export type Size = "large";\n');
    await fs.writeFile(path.join(server, "sizes", "package.json"), sizes("a"));
    files = { "ui/app.tsx": PAGE };
  });
  afterEach(() => fs.rm(root, { recursive: true, force: true }));

  const sizes = (file: string) =>
    `{ "name": "sizes", "version": "1.0.0", "types": "./${file}.d.ts" }`;

  /** Dates every file under `at` back, as one that has lain there for an hour. */
  async function age(at: string): Promise<void> {
    const then = new Date(Date.now() - 3_600_000);
    for (const entry of await fs.readdir(at, { recursive: true, withFileTypes: true })) {
      if (entry.isFile()) await fs.utimes(path.join(entry.parentPath, entry.name), then, then);
    }
  }

  /** One compile: the problem it names, the lookups it made between declarations, whether it read them. */
  async function compile() {
    const source = new Map(Object.entries(files).map(([rel, text]) => [rel, Buffer.from(text)]));
    const folder = {
      dir,
      id: "desk",
      revision: `r${++revision}`,
      files: Object.keys(files).sort(),
    } as WorkbenchFolder;
    const lookedUp = vi.fn(typescript.resolveModuleName);
    const runtime = requireUiRuntime({ kind: "dir", dir: path.join(root, "web-dist") });
    const types = vi.spyOn(runtime, "types");
    let problem: string | null = null;
    try {
      await compileWorkbenchUi(
        { ...typescript, resolveModuleName: lookedUp },
        folder,
        source,
        runtime,
      );
    } catch (err) {
      problem = (err as Error).message;
    }
    const between = lookedUp.mock.calls.filter(([, from]) => from.endsWith(".d.ts"));
    return { problem, lookups: between.length, read: types.mock.calls.length > 0 };
  }

  it("looks the declarations' imports up once, and reads them no more once they have settled", async () => {
    const first = await compile();
    expect(first).toMatchObject({ problem: null, read: true });
    expect(first.lookups).toBeGreaterThan(0);
    // Written a moment ago, so compared; what was found stands.
    expect(await compile()).toEqual({ problem: null, lookups: 0, read: true });
    await age(server);
    await age(copy);
    expect(await compile()).toEqual({ problem: null, lookups: 0, read: true });
    expect(await compile()).toEqual({ problem: null, lookups: 0, read: false });
  });

  it("goes by other declarations of the server, even of the same size and age", async () => {
    await compile();
    await age(server);
    await age(copy);
    await compile();
    expect(await compile()).toMatchObject({ problem: null, read: false });

    await fs.writeFile(path.join(server, "sizes", "package.json"), sizes("b"));
    await age(server);
    const after = await compile();
    expect(after.read).toBe(true);
    expect(after.lookups).toBeGreaterThan(0);
    expect(after.problem).toContain(`ui/app.tsx:2:26`);
    expect(after.problem).toContain(`'"small"' is not assignable to type '"large"'`);
  });

  it("puts the server's declarations back over a changed copy", async () => {
    await compile();
    await age(server);
    await age(copy);
    await compile();
    const changed = path.join(copy, "sizes", "package.json");
    await fs.writeFile(changed, sizes("b"));
    await age(copy);
    expect(await compile()).toMatchObject({ problem: null, read: true });
    expect(await fs.readFile(changed, "utf8")).toBe(sizes("a"));
  });

  it("finds a file of the pages that came, and misses one that went", async () => {
    files["ui/app.tsx"] = `import { size } from "./size.js";\n${PAGE.replace('"small"', "{size}")}`;
    expect((await compile()).problem).toContain("ui/app.tsx:1:22");
    files["ui/size.ts"] = 'export const size = "small" as const;\n';
    expect((await compile()).problem).toBeNull();
    delete files["ui/size.ts"];
    expect((await compile()).problem).toContain("ui/app.tsx:1:22");
  });

  it("finds a file that a declaration of the workbench's own names, once it is there", async () => {
    files["shared/kind.d.ts"] = 'export type { Kind } from "./kinds.js";\n';
    files["ui/app.tsx"] =
      'import type { Kind } from "../shared/kind.js";\nexport const kind: Kind = "wrong";\n';
    // Nothing to check against yet: a declaration's own problems are not the page's.
    expect((await compile()).problem).toBeNull();
    files["shared/kinds.d.ts"] = 'export type Kind = "right";\n';
    expect((await compile()).problem).toContain(`'"wrong"' is not assignable to type '"right"'`);
    delete files["shared/kinds.d.ts"];
    expect((await compile()).problem).toBeNull();
  });
});
