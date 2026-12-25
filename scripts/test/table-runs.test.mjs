/**
 * A table or a page of docs is generated again exactly when something it was made from changed.
 *
 * - Given a run that wrote its output, when nothing changed, then the next run generates nothing
 *   and the output stays, from whichever directory and however the paths are written.
 *   A copy of the tree counts as the same.
 * - Given a file it read, a file that appears where it looked and found none, a new file in a
 *   directory it listed, or a module of the generator, when that changes, then it runs again.
 * - Given its output was edited or deleted, then it runs again.
 * - Given a compiler's search that excludes every dist, then a dist made since changes nothing, and
 *   a new source does. Given one that does not exclude it, then the new dist counts.
 * - Given a search in directories it names, then nothing beside them counts, everything in them does,
 *   and so does one of them made later.
 * - Given a plugin whose build line names two outputs, then its tables are current with both.
 * - Given other packages are installed, or a workspace package exports other declarations, then it
 *   runs again; another version of a workspace package is no reason.
 * - Given a run that failed, whose inputs changed meanwhile, that only checks, or that read in a
 *   way that is not followed, then the next one runs.
 * - Given a run that warned, when its output is kept, then the warning is said again.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { pathToFileURL } from "node:url";
import { currentRuns, pluginTablesCurrent, tableRun } from "../lib/table-runs.mjs";

const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "table-runs-")));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

let root;
let runs;
let modules = 0;
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
/** The same from another process, as an edit during a run comes. */
const elsewhere = (rel, text) =>
  execFileSync(process.execPath, [
    "-e",
    "require('node:fs').writeFileSync(...process.argv.slice(1))",
    path.join(root, rel),
    text,
  ]);
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

beforeEach(() => {
  root = fs.mkdtempSync(path.join(TMP, "repo-"));
  runs = 0;
  write("plugins/a/package.json", '{"name":"a","scripts":{"build":"kit build --out ifaces.json"}}');
  write("plugins/a/src/index.ts", "one");
  write("node_modules/.pnpm/lock.yaml", "lock 1");
  write("generator.mjs", "export const mark = '1';");
});

/** Joins the sources, after a look for `src/first.ts`, as a generator with its own module would. */
async function generate() {
  runs += 1;
  const from = path.join(root, "generator.mjs");
  const { mark } = await import(`${pathToFileURL(from).href}?${(modules += 1)}`);
  const src = path.join(root, "plugins/a/src");
  fs.readFileSync(path.join(root, "plugins/a/package.json"));
  const first = fs.existsSync(path.join(src, "first.ts")) ? "first " : "";
  const names = fs.readdirSync(src).sort();
  const text = names.map((name) => fs.readFileSync(path.join(src, name), "utf8")).join(" ");
  const out = path.join(root, "plugins/a/ifaces.json");
  const next = `${mark} ${first}${text}`;
  if (!fs.existsSync(out) || fs.readFileSync(out, "utf8") !== next) fs.writeFileSync(out, next);
}

const ARGS = ["build", "--project", "tsconfig.json", "--out", "ifaces.json"];
const run = (options = {}) =>
  tableRun({
    argv: ARGS,
    cwd: path.join(root, "plugins/a"),
    root,
    generate,
    ...options,
  });

test("an unchanged table is kept, however its paths are written", async () => {
  await run();
  await run();
  const absolute = ARGS.map((a) => (/json$/.test(a) ? path.join(root, "plugins/a", a) : a));
  await run({ argv: absolute, cwd: root });
  assert.equal(runs, 1);
  assert.equal(read("plugins/a/ifaces.json"), "1 one");
  assert.equal(currentRuns(path.join(root, "plugins/a"), root).length, 1);
});

for (const [what, change, expected] of [
  ["a file it read", () => write("plugins/a/src/index.ts", "two"), "1 two"],
  ["a file where it found none", () => write("plugins/a/src/first.ts", "new"), "1 first new one"],
  ["a file in a directory it listed", () => write("plugins/a/src/z.ts", "zed"), "1 one zed"],
  ["a module of the generator", () => write("generator.mjs", "export const mark = '2'"), "2 one"],
  ["its output, by hand", () => write("plugins/a/ifaces.json", "edited"), "1 one"],
  ["its output, deleted", () => fs.rmSync(path.join(root, "plugins/a/ifaces.json")), "1 one"],
  ["what is installed", () => write("node_modules/.pnpm/lock.yaml", "lock 2"), "1 one"],
]) {
  test(`generated again after a change to ${what}`, async () => {
    await run();
    change();
    assert.equal(pluginTablesCurrent(path.join(root, "plugins/a"), root), false);
    await run();
    assert.equal(runs, 2);
    assert.equal(read("plugins/a/ifaces.json"), expected);
    assert.equal(pluginTablesCurrent(path.join(root, "plugins/a"), root), true);
  });
}

test("a plugin's tables are current when every output its build names is", async () => {
  const dir = path.join(root, "plugins/a");
  const build = "kit build --out ifaces.json && tsup && kit docs --out docs";
  write("plugins/a/package.json", JSON.stringify({ name: "a", scripts: { build } }));
  await run();
  assert.equal(pluginTablesCurrent(dir, root), false);
  const page = async () => {
    fs.mkdirSync(path.join(dir, "docs"), { recursive: true });
    fs.writeFileSync(path.join(dir, "docs/a.md"), fs.readFileSync(path.join(dir, "src/index.ts")));
  };
  await run({ argv: ["docs", "--out", "docs"], generate: page });
  assert.equal(pluginTablesCurrent(dir, root), true);
  fs.rmSync(path.join(dir, "docs"), { recursive: true });
  assert.equal(pluginTablesCurrent(dir, root), false);
});

test("a table is kept in a copy of the tree", async () => {
  fs.symlinkSync("src", path.join(root, "plugins/a/linked"));
  await run({
    generate: async () => (await generate(), fs.realpathSync(path.join(root, "plugins/a/linked"))),
  });
  const copy = fs.mkdtempSync(path.join(TMP, "copy-"));
  fs.cpSync(root, copy, { recursive: true, verbatimSymlinks: true });
  root = copy;
  await run();
  assert.equal(runs, 1);
  assert.equal(pluginTablesCurrent(path.join(root, "plugins/a"), root), true);
});

test("a search that excludes every dist is not disturbed by one, any other search is", async () => {
  for (const [excludes, includes, again] of [
    [["**/node_modules", "**/dist"], ["**/*"], 0],
    [["**/node_modules"], ["**/*"], 1],
    [["**/node_modules"], undefined, 1],
  ]) {
    runs = 0;
    const search = async ({ trace }) => {
      const ts = { sys: { readDirectory: (dir) => fs.readdirSync(dir) } };
      trace.follow(ts);
      ts.sys.readDirectory(path.join(root, "plugins/a"), [".ts"], excludes, includes);
      await generate();
    };
    await run({ generate: search });
    write("plugins/a/dist/index.js", "built");
    await run({ generate: search });
    assert.equal(runs, 1 + again);
    write("plugins/a/new.ts", `export const one = ${again};`);
    await run({ generate: search });
    assert.equal(runs, 2 + again);
    for (const made of ["dist", "new.ts"])
      fs.rmSync(path.join(root, "plugins/a", made), { recursive: true });
  }
});

test("beside the directories a search names nothing counts, in them everything", async () => {
  const search = async ({ trace }) => {
    const ts = {
      sys: {
        readDirectory: () =>
          ["", "src"].map((d) => fs.readdirSync(path.join(root, "plugins/a", d))),
      },
    };
    trace.follow(ts);
    ts.sys.readDirectory(path.join(root, "plugins/a"), [".ts"], undefined, ["src", "test"]);
    runs += 1;
    fs.writeFileSync(path.join(root, "plugins/a/ifaces.json"), "table");
  };
  const expected = async (n) => (await run({ generate: search }), assert.equal(runs, n));
  await expected(1);
  write("plugins/a/dist/index.js", "built");
  write("plugins/a/docs/a.md", "built");
  await expected(1);
  write("plugins/a/test/one.ts", "a test");
  await expected(2);
  write("plugins/a/src/two.ts", "a source");
  await expected(3);
});

test("a file changed back is the same file, whatever its date", async () => {
  await run();
  write("plugins/a/src/index.ts", "two");
  write("plugins/a/src/index.ts", "one");
  await run();
  assert.equal(runs, 1);
});

test("another package's version is no change, the declarations it exports are", async () => {
  const manifest = { name: "b", version: "1.0.0" };
  write("library/b/package.json", JSON.stringify(manifest));
  write("library/b/src/index.ts", "");
  await run();
  write("library/b/package.json", JSON.stringify({ ...manifest, version: "1.0.1" }));
  await run();
  assert.equal(runs, 1);
  const exports = { ".": { types: "./dist/index.d.ts" } };
  write("library/b/package.json", JSON.stringify({ ...manifest, exports }));
  await run();
  assert.equal(runs, 2);
});

for (const [what, options] of [
  ["failed", { generate: async () => (await generate(), (process.exitCode = 1)) }],
  ["only checked", { argv: [...ARGS, "--check"] }],
  [
    "had its inputs changed meanwhile",
    { generate: async () => (await generate(), elsewhere("plugins/a/src/index.ts", "late")) },
  ],
  [
    "read in a way that is not followed",
    { generate: async () => (await generate(), fs.closeSync(fs.openSync(import.meta.filename))) },
  ],
]) {
  test(`a run that ${what} is not counted on`, async () => {
    await run(options);
    process.exitCode = 0;
    await run();
    assert.equal(runs, 2);
  });
}

test("a warning is said again when the table is kept", async (t) => {
  const said = [];
  t.mock.method(process.stderr, "write", (text) => said.push(text) > 0);
  await run({ generate: async () => (await generate(), console.warn("careful")) });
  await run();
  assert.equal(runs, 1);
  assert.deepEqual(said, ["careful\n", "careful\n"]);
});
