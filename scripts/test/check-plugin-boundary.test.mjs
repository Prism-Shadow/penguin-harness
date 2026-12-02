/**
 * The plugin-boundary checker, against real sources and a real CLI.
 *
 * - Given a runtime module form — static import, re-export, dynamic `import()`, `require()`,
 *   `import x = require("...")`, `module.require("...")` — when the visitor reads it, then the
 *   specifier is reported; given its type-only twin or a substituted template, then nothing is.
 * - Given a plugin file, when the blacklist judges a package or a relative specifier, then
 *   `hono`, private `library/*`, other plugins and server internals are violations, the two
 *   official server faces are not, and a relative import lands on the exact file it names —
 *   the face only when that file IS the face's entry.
 * - Given a setup method, when the DI handover is reached — `ctx.resources`, a destructured
 *   `resources`, an alias of either, the bare `claim` — then the call is a violation; an
 *   unrelated field (`{ cache }`), a shadowed name and an object that merely carries a
 *   `.claim` are not, whatever their name, and a loop's own `let`/`const` bindings shadow the
 *   handover inside the loop without overwriting it after it.
 * - Given the runtime-file filter, then declarations, test specs and test directories are
 *   never scanned — in the plugin scan and the library scan alike, the test directories read
 *   against the repository-relative path.
 * - Given the CLI, then a target that yields no runtime source dies, a malformed or
 *   `libraryEdges`-less baseline dies, a baseline whose edge counts are not non-negative safe
 *   integers dies, `--update-baseline` refuses `--base-ref`, and an `--update-baseline` run
 *   rewrites the checked-in baseline faithfully.
 * - Given `--base-ref`, then an unknown ref dies, a corrupt baseline at the ref dies, a Git
 *   error met while looking the file up dies rather than skipping, a ref whose tree genuinely
 *   lacks the file skips the library-edge comparison only, plugin violations stay zero even
 *   then, an edge grown above the ref fails, a violation added against the ref fails, and the
 *   ref's file is found no matter the working directory. The bare git fixtures this describe
 *   builds are removed with the suite.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import {
  BLACKLIST,
  SPECIFIER_KINDS,
  collectFiles,
  collectRuntimeSpecifiers,
  isRuntimeSourceFile,
  scanFile,
  specifierOfRelativeTarget,
} from "../check-plugin-boundary.mjs";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = join(REPO_ROOT, "scripts", "check-plugin-boundary.mjs");
const require = createRequire(join(REPO_ROOT, "package.json"));
const ts = require("typescript");

/** One AST read: what the shared visitor reports for a snippet of source. */
function specifiersOf(code) {
  const sf = ts.createSourceFile(
    "fixture.ts",
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  return collectRuntimeSpecifiers(sf);
}

const kindsOf = (code) => specifiersOf(code).map((s) => s.kind);

/** The fixture tree every per-file scan and CLI run writes into; outside the repository. */
let tmpRoot;
let fixturesInRepo; // a repo-relative fixture dir: `--base-ref` looks the path up in git.
/** Every bare git fixture's directory, so the suite leaves no temp repositories behind. */
const gitFixtureDirs = [];

function tmpFile(name, code) {
  const abs = join(tmpRoot, name);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, code, "utf8");
  return abs;
}

const rulesOf = (absPath) => scanFile(absPath).map((v) => v.rule);

function runCli(args, opts = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: opts.cwd ?? REPO_ROOT,
    env: opts.env ?? process.env,
    encoding: "utf8",
  });
  return { status, stdout, stderr, both: stdout + stderr };
}

/**
 * A bare git fixture, built without a working tree: each commit's files go in through an
 * index (`update-index --index-info` — it takes nested paths, which `mktree` refuses) and a
 * `write-tree`, so `--base-ref` has real commits to verify, look into, and miss.
 */
function makeGitFixture(commits) {
  const dir = mkdtempSync(join(tmpdir(), "boundary-git-"));
  gitFixtureDirs.push(dir);
  const git = (args, opts = {}) =>
    execFileSync("git", args, {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.com",
      },
      ...opts,
    }).trim();
  git(["init", "--bare", "--quiet", dir]);
  let parent = null;
  const shas = [];
  for (const c of commits) {
    const indexEnv = { env: { ...process.env, GIT_INDEX_FILE: join(dir, "fixture-index") } };
    const lines = Object.entries(c.files).map(
      ([p, content]) =>
        `100644 ${git(["hash-object", "-w", "--stdin"], { input: content })} 0\t${p}`,
    );
    git(["update-index", "--index-info"], {
      ...indexEnv,
      input: lines.length > 0 ? lines.join("\n") + "\n" : "",
    });
    const tree = git(["write-tree"], indexEnv);
    const args = ["commit-tree", tree, "-m", "fixture"];
    if (parent !== null) args.push("-p", parent);
    const sha = git(args);
    parent = sha;
    shas.push(sha);
  }
  return { dir, shas };
}

before(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), "boundary-src-"));
  fixturesInRepo = join(REPO_ROOT, "scripts", "test", `.fixtures-boundary-${process.pid}`);
  mkdirSync(fixturesInRepo, { recursive: true });
});

after(() => {
  rmSync(tmpRoot, { recursive: true, force: true });
  rmSync(fixturesInRepo, { recursive: true, force: true });
  for (const dir of gitFixtureDirs) rmSync(dir, { recursive: true, force: true });
});

describe("the runtime specifier visitor", () => {
  it("reports static imports and bare module imports", () => {
    assert.deepEqual(kindsOf(`import { x } from "hono";`), [SPECIFIER_KINDS.IMPORT]);
    assert.deepEqual(kindsOf(`import "hono";`), [SPECIFIER_KINDS.IMPORT]);
    const specs = specifiersOf(`import x from "a";\nimport "b";`);
    assert.deepEqual(
      specs.map((s) => s.spec),
      ["a", "b"],
    );
  });

  it("skips import type and every-element type-only clauses", () => {
    assert.deepEqual(kindsOf(`import type { x } from "hono";`), []);
    assert.deepEqual(kindsOf(`import { type x, type y } from "hono";`), []);
    assert.deepEqual(kindsOf(`import { type x, y } from "hono";`), [SPECIFIER_KINDS.IMPORT]);
  });

  it("reports re-exports and skips type-only ones", () => {
    assert.deepEqual(kindsOf(`export { x } from "a";`), [SPECIFIER_KINDS.EXPORT]);
    assert.deepEqual(kindsOf(`export * from "a";`), [SPECIFIER_KINDS.EXPORT]);
    assert.deepEqual(kindsOf(`export type { x } from "hono";`), []);
    assert.deepEqual(kindsOf(`export type * from "hono";`), []);
    assert.deepEqual(kindsOf(`export { type x } from "hono";`), []);
  });

  it("reports dynamic import and require", () => {
    assert.deepEqual(kindsOf(`const x = import("hono");`), [SPECIFIER_KINDS.DYNAMIC_IMPORT]);
    assert.deepEqual(kindsOf(`const x = require("hono");`), [SPECIFIER_KINDS.REQUIRE]);
  });

  it("reports `import x = require(...)` and skips its type-only and entity-name forms", () => {
    assert.deepEqual(kindsOf(`import x = require("hono");`), [SPECIFIER_KINDS.IMPORT_EQUALS]);
    assert.deepEqual(kindsOf(`import type x = require("hono");`), []);
    // An entity name aliases a local binding, not a module specifier.
    assert.deepEqual(kindsOf(`import A = B.C;`), []);
  });

  it("reports `module.require(...)` and not another receiver's `.require`", () => {
    assert.deepEqual(kindsOf(`module.require("hono");`), [SPECIFIER_KINDS.MODULE_REQUIRE]);
    assert.deepEqual(kindsOf(`loader.require("hono");`), []);
    assert.deepEqual(
      kindsOf(`const module2 = { require: () => {} }; module2.require("hono");`),
      [],
    );
  });

  it("reports a template without substitutions and skips one with them", () => {
    assert.deepEqual(kindsOf("import x from `hono`;"), [SPECIFIER_KINDS.IMPORT]);
    assert.deepEqual(kindsOf("import x from `hono/${name}`;"), []);
    assert.deepEqual(kindsOf("const x = require(`hono/${name}`);"), []);
  });

  it("finds specifiers nested in statements and expressions", () => {
    const specs = specifiersOf(
      `function f() {\n  if (x) { await import("hono"); }\n  return require("a");\n}`,
    );
    assert.deepEqual(specs.map((s) => s.spec).sort(), ["a", "hono"]);
  });
});

describe("the blacklist over a scanned file", () => {
  it("flags direct hono, private library, cross-plugin and server imports", () => {
    assert.deepEqual(rulesOf(tmpFile("hon.ts", `import { Hono } from "hono";`)), [
      "no-direct-hono",
    ]);
    assert.deepEqual(
      rulesOf(tmpFile("lib.ts", `import { x } from "@prismshadow/penguin-library-http";`)),
      ["no-direct-library-import"],
    );
    assert.deepEqual(rulesOf(tmpFile("plug.ts", `import { x } from "@penguinharness/storage";`)), [
      "no-cross-plugin-import",
    ]);
    assert.deepEqual(
      rulesOf(tmpFile("srv.ts", `import { x } from "@prismshadow/penguin-server";`)),
      ["no-direct-server-import"],
    );
    assert.deepEqual(
      rulesOf(tmpFile("srvi.ts", `import { x } from "@prismshadow/penguin-server/src/http/app";`)),
      ["no-direct-server-import"],
    );
  });

  it("leaves the official server faces alone", () => {
    assert.deepEqual(
      rulesOf(tmpFile("face1.ts", `import { x } from "@prismshadow/penguin-server/api";`)),
      [],
    );
    assert.deepEqual(
      rulesOf(
        tmpFile("face2.ts", `import { RouteMount } from "@prismshadow/penguin-server/plugin";`),
      ),
      [],
    );
    assert.deepEqual(
      rulesOf(tmpFile("core.ts", `import { x } from "@prismshadow/penguin-core";`)),
      [],
    );
  });

  it("flags hono through every runtime form the visitor knows", () => {
    const forms = [
      `import { Hono } from "hono";`,
      `export { Hono } from "hono";`,
      `const h = await import("hono");`,
      `const h = require("hono");`,
      `import h = require("hono");`,
      `module.require("hono");`,
    ];
    for (const form of forms) {
      assert.deepEqual(
        rulesOf(tmpFile("forms.ts", form)),
        ["no-direct-hono"],
        `expected ${JSON.stringify(form)} to be a violation`,
      );
    }
  });
});

describe("the no-direct-resources-claim rule", () => {
  it("flags the context's resources, directly and through element access", () => {
    assert.deepEqual(
      scanFile(tmpFile("ctx.ts", `class M { setup(ctx) { ctx.resources.claim("x"); } }`)).map(
        (v) => v.specifier,
      ),
      ["ctx.resources.claim"],
    );
    assert.deepEqual(
      rulesOf(tmpFile("ctx2.ts", `class M { setup(ctx) { ctx["resources"].claim("x"); } }`)),
      ["no-direct-resources-claim"],
    );
  });

  it("flags a destructured resources binding and its renamed form", () => {
    assert.deepEqual(
      scanFile(tmpFile("res.ts", `class M { setup({ resources }) { resources.claim("x"); } }`)).map(
        (v) => v.specifier,
      ),
      ["resources.claim"],
    );
    assert.deepEqual(
      rulesOf(tmpFile("res2.ts", `class M { setup({ resources: res }) { res.claim("x"); } }`)),
      ["no-direct-resources-claim"],
    );
  });

  it("flags the resources property only — an unrelated field stays nobody's violation", () => {
    assert.deepEqual(
      rulesOf(tmpFile("cache.ts", `class M { setup({ cache }) { cache.claim("x"); } }`)),
      [],
    );
    assert.deepEqual(
      rulesOf(
        tmpFile(
          "mixed.ts",
          `class M { setup({ cache, resources }) { cache.claim("a"); resources.claim("b"); } }`,
        ),
      ),
      ["no-direct-resources-claim"],
    );
  });

  it("follows aliases: a destructuring, a property read, and an alias of an alias", () => {
    assert.deepEqual(
      rulesOf(
        tmpFile(
          "alias1.ts",
          `class M { setup(ctx) { const { resources } = ctx; resources.claim("x"); } }`,
        ),
      ),
      ["no-direct-resources-claim"],
    );
    assert.deepEqual(
      rulesOf(
        tmpFile("alias2.ts", `class M { setup(ctx) { const r = ctx.resources; r.claim("x"); } }`),
      ),
      ["no-direct-resources-claim"],
    );
    assert.deepEqual(
      rulesOf(
        tmpFile(
          "alias3.ts",
          `class M { setup(ctx) { const r = ctx.resources; const r2 = r; r2.claim("x"); } }`,
        ),
      ),
      ["no-direct-resources-claim"],
    );
  });

  it("flags the bare claim function handed over by a destructuring", () => {
    assert.deepEqual(
      rulesOf(
        tmpFile(
          "claim1.ts",
          `class M { setup(ctx) { const { claim } = ctx.resources; claim("x"); } }`,
        ),
      ),
      ["no-direct-resources-claim"],
    );
    assert.deepEqual(
      rulesOf(
        tmpFile(
          "claim2.ts",
          `class M { setup({ resources }) { const { claim } = resources; claim("x"); } }`,
        ),
      ),
      ["no-direct-resources-claim"],
    );
  });

  it("flags the call inside a nested closure of the setup", () => {
    assert.deepEqual(
      rulesOf(
        tmpFile(
          "closure.ts",
          `class M { setup(ctx) { queue.add(() => ctx.resources.claim("x")); } }`,
        ),
      ),
      ["no-direct-resources-claim"],
    );
  });

  it("respects shadowing: a nested function's own parameter is opaque", () => {
    assert.deepEqual(
      rulesOf(
        tmpFile(
          "shadow.ts",
          `class M { setup(ctx) { const wrap = (resources) => resources.claim("x"); wrap(what); } }`,
        ),
      ),
      [],
    );
  });

  it("respects block scoping: a shadow inside a block, the handover after it", () => {
    assert.deepEqual(
      scanFile(
        tmpFile(
          "blocks.ts",
          `class M { setup({ resources }) { if (x) { const resources = other; resources.claim("a"); } resources.claim("b"); } }`,
        ),
      ).map((v) => v.specifier),
      ["resources.claim"],
    );
  });

  it("scopes a loop's own bindings to the loop, keeping the handover outside it", () => {
    // A loop-local `ctx` shadows the setup parameter only inside the loop: after it, the name
    // is the DI context again.
    assert.deepEqual(
      scanFile(
        tmpFile(
          "loop1.ts",
          `class M { setup(ctx) { for (const ctx of items) { step(ctx); } ctx.resources.claim("x"); } }`,
        ),
      ).map((v) => v.specifier),
      ["ctx.resources.claim"],
    );
    // Inside the loop the shadowed name is the loop's own, so its claim is nobody's violation.
    assert.deepEqual(
      rulesOf(
        tmpFile(
          "loop2.ts",
          `class M { setup(ctx) { for (const ctx of items) { ctx.resources.claim("x"); } } }`,
        ),
      ),
      [],
    );
    // A for statement's initializer binds into the loop's scope too — a `let ctx` there must
    // not overwrite the handover past the loop.
    assert.deepEqual(
      rulesOf(
        tmpFile(
          "loop3.ts",
          `class M { setup(ctx) { for (let ctx = make(); ctx.more(); ctx = next) { step(ctx); } ctx.resources.claim("x"); } }`,
        ),
      ),
      ["no-direct-resources-claim"],
    );
    // A for-of destructure binds the loop's element, not the DI handover.
    assert.deepEqual(
      rulesOf(
        tmpFile(
          "loop4.ts",
          `class M { setup({ resources }) { for (const { resources } of pairs) { resources.claim("x"); } } }`,
        ),
      ),
      [],
    );
  });

  it("does not judge an object that merely carries a claim method", () => {
    assert.deepEqual(
      rulesOf(
        tmpFile(
          "mine.ts",
          `class M { setup(ctx) { const mine = { claim: () => {} }; mine.claim("x"); ctx.log.claim("y"); } }`,
        ),
      ),
      [],
    );
  });

  it("follows only the setup method, not a sibling method's context", () => {
    assert.deepEqual(
      rulesOf(
        tmpFile(
          "sibling.ts",
          `class M { handle(ctx) { ctx.resources.claim("x"); } setup(ctx) { ctx.ready(); } }`,
        ),
      ),
      [],
    );
  });

  it("accepts the setup contract as a class field too", () => {
    assert.deepEqual(
      rulesOf(tmpFile("field.ts", `class M { setup = (ctx) => { ctx.resources.claim("x"); }; }`)),
      ["no-direct-resources-claim"],
    );
  });
});

describe("relative import resolution", () => {
  const importer = "plugins/some-plugin/src/server/module.ts";
  const relative = (spec) => specifierOfRelativeTarget(importer, spec);
  // From plugins/<name>/src/server/, the repository root sits four levels up.
  const toServer = (rest) => `../../../../packages/server/${rest}`;

  it("resolves the exact file behind a .js specifier and an extensionless one", () => {
    assert.deepEqual(
      relative(toServer("src/plugin/loader.js")),
      "@prismshadow/penguin-server/src/plugin/loader",
    );
    assert.deepEqual(
      relative(toServer("src/plugin/loader")),
      "@prismshadow/penguin-server/src/plugin/loader",
    );
  });

  it("keeps the official faces for their exact entry files, including a bare directory", () => {
    assert.deepEqual(
      relative(toServer("src/plugin/index.js")),
      "@prismshadow/penguin-server/plugin",
    );
    assert.deepEqual(relative(toServer("src/plugin")), "@prismshadow/penguin-server/plugin");
    assert.deepEqual(relative(toServer("src/api/types.js")), "@prismshadow/penguin-server/api");
  });

  it("judges a file beside the face as the server internal it is", () => {
    // `views.ts` sits beside `index.ts` in the same directory — private all the same.
    assert.deepEqual(
      relative(toServer("src/plugin/views.js")),
      "@prismshadow/penguin-server/src/plugin/views",
    );
    // And a path under the api directory that is not the face's own file resolves privately.
    assert.match(
      relative(toServer("src/api/not-the-face.js")) ?? "",
      /^@prismshadow\/penguin-server\/src\/api\//,
    );
  });

  it("never maps an unexported server file onto the face its name shares", () => {
    // `packages/server/plugin.ts` is not the `/plugin` face's entry (`src/plugin/index.ts`):
    // its specifier keeps the file's own path, so the blacklist still judges it private.
    const spec = relative(toServer("plugin.ts"));
    assert.notEqual(spec, "@prismshadow/penguin-server/plugin");
    assert.match(spec ?? "", /^@prismshadow\/penguin-server\/plugin\./);
    const rule = BLACKLIST.find((r) => r.id === "no-direct-server-import");
    assert.equal(rule.match(spec), true);
    assert.equal(rule.isExempt(importer, spec), false);
    // The extensionless twin resolves to the same private file, never the face.
    const bare = relative(toServer("plugin"));
    assert.notEqual(bare, "@prismshadow/penguin-server/plugin");
    assert.equal(rule.match(bare), true);
    assert.equal(rule.isExempt(importer, bare), false);
    // The same for the `/api` subpath's top-level twin.
    const api = relative(toServer("api.ts"));
    assert.notEqual(api, "@prismshadow/penguin-server/api");
    assert.equal(rule.match(api), true);
  });

  it("fails closed when the target file does not exist", () => {
    const spec = relative(toServer("src/plugin/no-such-file.js"));
    assert.match(spec ?? "", /^@prismshadow\/penguin-server\//);
    assert.notEqual(spec, "@prismshadow/penguin-server/plugin");
  });

  it("maps the target to the owning package the way the blacklist names packages", () => {
    assert.deepEqual(
      relative("../../../../library/http/src/x.js"),
      "@prismshadow/penguin-library-http",
    );
    assert.deepEqual(relative("../../../other-plugin/src/y.js"), "@penguinharness/other-plugin");
    assert.deepEqual(relative("../../../../packages/core/src/x.js"), null);
    assert.deepEqual(relative("absolute-not-relative.js"), null);
  });

  it("lets the blacklist tell the private file from the face", () => {
    const rule = BLACKLIST.find((r) => r.id === "no-direct-server-import");
    const privateSpec = relative(toServer("src/plugin/loader.js"));
    assert.equal(rule.match(privateSpec), true);
    assert.equal(rule.isExempt(importer, privateSpec), false);
    const faceSpec = relative(toServer("src/plugin"));
    assert.equal(rule.match(faceSpec), false);
  });
});

describe("the runtime-file filter", () => {
  it("keeps runtime source and drops declarations, test specs and test directories", () => {
    assert.equal(isRuntimeSourceFile("/x/y/mod.ts"), true);
    assert.equal(isRuntimeSourceFile("/x/y/mod.tsx"), true);
    assert.equal(isRuntimeSourceFile("/x/y/mod.mts"), true);
    assert.equal(isRuntimeSourceFile("/x/y/mod.js"), true);
    assert.equal(isRuntimeSourceFile("/x/y/mod.d.ts"), false);
    assert.equal(isRuntimeSourceFile("/x/y/mod.d.mts"), false);
    assert.equal(isRuntimeSourceFile("/x/y/mod.d.cts"), false);
    assert.equal(isRuntimeSourceFile("/x/y/mod.test.ts"), false);
    assert.equal(isRuntimeSourceFile("/x/y/mod.spec.ts"), false);
    assert.equal(isRuntimeSourceFile("/x/y/mod.md"), false);
    assert.equal(isRuntimeSourceFile("/x/y/test/mod.ts"), false);
    assert.equal(isRuntimeSourceFile("/x/y/__tests__/mod.ts"), false);
    assert.equal(isRuntimeSourceFile("/x/y/testing/mod.ts"), true);
  });

  it("judges test directories against the repository-relative path", () => {
    // The repository's own `test/` segments still filter, as before.
    assert.equal(isRuntimeSourceFile(join(REPO_ROOT, "scripts", "test", "sample.ts")), false);
    assert.equal(isRuntimeSourceFile(join(REPO_ROOT, "plugins", "core", "src", "a.ts")), true);
    // A checkout that itself sits under a `/test/` directory keeps its sources: the filter
    // reads the path relative to the checkout root, not the absolute filesystem path.
    assert.equal(
      isRuntimeSourceFile("/tmp/test/checkout/plugins/x/src/a.ts", "/tmp/test/checkout"),
      true,
    );
    assert.equal(
      isRuntimeSourceFile("/tmp/__tests__/checkout/plugins/x/src/a.ts", "/tmp/__tests__/checkout"),
      true,
    );
    assert.equal(
      isRuntimeSourceFile("/tmp/test/checkout/plugins/x/test/a.ts", "/tmp/test/checkout"),
      false,
    );
    assert.equal(
      isRuntimeSourceFile("/tmp/test/checkout/plugins/x/a.test.ts", "/tmp/test/checkout"),
      false,
    );
  });

  it("scans a tree the same way: only runtime source outside test directories survives", () => {
    const tree = mkdtempSync(join(tmpdir(), "boundary-tree-"));
    try {
      for (const f of [
        "a.ts",
        "a.d.ts",
        "a.test.ts",
        "b.spec.ts",
        "sub/c.ts",
        "test/d.ts",
        "__tests__/e.ts",
        "dist/f.ts",
        ".hidden/g.ts",
        "node_modules/h.ts",
        "notes.md",
      ]) {
        mkdirSync(dirname(join(tree, f)), { recursive: true });
        writeFileSync(join(tree, f), "export {};", "utf8");
      }
      const files = [];
      collectFiles(tree, files);
      const kept = files.filter((f) => isRuntimeSourceFile(f)).sort();
      assert.deepEqual(
        kept.map((f) => f.slice(tree.length + 1)),
        ["a.ts", "sub/c.ts"],
      );
    } finally {
      rmSync(tree, { recursive: true, force: true });
    }
  });
});

describe("the CLI", () => {
  it("dies on a target that does not exist", () => {
    const run = runCli([join(tmpRoot, "no-such-dir")]);
    assert.equal(run.status, 1);
    assert.match(run.both, /target does not exist/);
  });

  it("dies on an explicit target that holds only test files", () => {
    const dir = join(tmpRoot, "only-tests");
    tmpFile("only-tests/read-aloud.test.ts", `import { x } from "hono";\n`);
    const run = runCli([dir]);
    assert.equal(run.status, 1);
    assert.match(run.both, /no runtime source scanned/);
    assert.match(run.both, /test\/declaration/);
  });

  it("dies on a lone test-spec file target, by file too", () => {
    const file = tmpFile("lone.test.ts", `import { x } from "hono";\n`);
    const run = runCli([file]);
    assert.equal(run.status, 1);
    assert.match(run.both, /no runtime source scanned/);
  });

  it("scans an explicit runtime target and reports what it found", () => {
    tmpFile("plug-src/bad.ts", `import { Hono } from "hono";\n`);
    tmpFile("plug-src/good.ts", `export const x = 1;\n`);
    const strict = runCli(["--strict", join(tmpRoot, "plug-src")]);
    assert.equal(strict.status, 1);
    assert.match(strict.both, /no-direct-hono/);
    assert.match(strict.both, /bad\.ts/);
    const plain = runCli([join(tmpRoot, "plug-src")]);
    assert.equal(plain.status, 0);
    assert.match(plain.both, /1 total violation/);
  });

  it("refuses --update-baseline together with --base-ref", () => {
    const out = join(tmpRoot, "never-written.json");
    const run = runCli(["--update-baseline", "--base-ref", "main", "--baseline", out]);
    assert.equal(run.status, 1);
    assert.match(run.both, /--base-ref/);
    assert.equal(existsSync(out), false);
  });

  it("dies on a baseline that is not valid JSON or carries no libraryEdges", () => {
    const bad = tmpFile("bad.json", "not json at all\n");
    const run = runCli(["--baseline", bad, "--strict"]);
    assert.equal(run.status, 1);
    assert.match(run.both, /not valid JSON/);

    const shapeless = tmpFile("shapeless.json", JSON.stringify({ pluginViolations: [] }) + "\n");
    const run2 = runCli(["--baseline", shapeless, "--strict"]);
    assert.equal(run2.status, 1);
    assert.match(run2.both, /libraryEdges/);

    const negative = tmpFile(
      "negative.json",
      JSON.stringify({ pluginViolations: [], libraryEdges: { "a->b": -1 } }) + "\n",
    );
    const run3 = runCli(["--baseline", negative, "--strict"]);
    assert.equal(run3.status, 1);
    assert.match(run3.both, /non-negative safe integer/);

    // A count the JSON carries as anything but a non-negative safe integer is a corrupt
    // baseline — a string, a float, a float too large to be safe — never a permissive zero.
    for (const count of ["many", 1.5, 2 ** 53]) {
      const bad = tmpFile(
        "non-numeric.json",
        JSON.stringify({ pluginViolations: [], libraryEdges: { "a->b": count } }) + "\n",
      );
      const run4 = runCli(["--baseline", bad, "--strict"]);
      assert.equal(run4.status, 1, String(count));
      assert.match(run4.both, /non-negative safe integer/);
    }
  });

  it("rewrites the checked-in baseline faithfully with --update-baseline", () => {
    const out = join(tmpRoot, "regen.json");
    const run = runCli(["--update-baseline", "--baseline", out]);
    assert.equal(run.status, 0);
    const written = JSON.parse(readFileSync(out, "utf8"));
    const committed = JSON.parse(
      readFileSync(join(REPO_ROOT, "scripts", "plugin-boundary-baseline.json"), "utf8"),
    );
    assert.deepEqual(written.pluginViolations, []);
    assert.deepEqual(written.libraryEdges, committed.libraryEdges);
  });

  it("runs the repository's own default scan clean", () => {
    const run = runCli([
      "--strict",
      "--check-libraries",
      "--baseline",
      "scripts/plugin-boundary-baseline.json",
    ]);
    assert.equal(run.status, 0, run.both);
    assert.match(run.both, /0 total violation/);
  });

  describe("with --base-ref against a real git fixture", () => {
    // The baseline fixture lives inside the repository precisely so `--base-ref` can look the
    // same repo-relative path up in the fixture commit's tree.
    const FIXTURE_REL = ["scripts", "test", `.fixtures-boundary-${process.pid}`, "baseline.json"]
      .join("/")
      .split("\\")
      .join("/");
    const headBaseline = (doc) => {
      const abs = join(fixturesInRepo, "baseline.json");
      writeFileSync(abs, JSON.stringify(doc, null, 2) + "\n", "utf8");
      return abs;
    };

    it("dies when the ref names no commit", () => {
      headBaseline({ pluginViolations: [], libraryEdges: {} });
      const run = runCli(
        ["--baseline", join(fixturesInRepo, "baseline.json"), "--base-ref", "no-such-ref-anywhere"],
        { env: { ...process.env, GIT_DIR: "/no/such/git/dir" } },
      );
      assert.equal(run.status, 1);
      assert.match(run.both, /does not name a commit/);
    });

    it("skips the library-edge comparison when the ref genuinely lacks the file", () => {
      headBaseline({ pluginViolations: [], libraryEdges: { "alpha->beta": 2 } });
      const { dir, shas } = makeGitFixture([{ files: { "unrelated.txt": "hi" } }]);
      const run = runCli(
        ["--baseline", join(fixturesInRepo, "baseline.json"), "--base-ref", shas[0]],
        {
          env: { ...process.env, GIT_DIR: dir },
        },
      );
      assert.equal(run.status, 0, run.both);
      assert.match(run.both, /No baseline at/);
      assert.match(run.both, /plugin violations are zero/);
    });

    it("still rejects a baselined plugin violation when the ref has no baseline", () => {
      headBaseline({
        pluginViolations: ["no-direct-hono|plugins/x/src/a.ts|hono"],
        libraryEdges: {},
      });
      const { dir, shas } = makeGitFixture([{ files: {} }]);
      const run = runCli(
        ["--baseline", join(fixturesInRepo, "baseline.json"), "--base-ref", shas[0]],
        {
          env: { ...process.env, GIT_DIR: dir },
        },
      );
      assert.equal(run.status, 1);
      assert.match(run.both, /must stay zero/);
      assert.match(run.both, /no-direct-hono\|plugins\/x\/src\/a\.ts\|hono/);
    });

    it("dies when the baseline at the ref is not valid JSON", () => {
      headBaseline({ pluginViolations: [], libraryEdges: {} });
      const { dir, shas } = makeGitFixture([{ files: { [FIXTURE_REL]: "this is not json" } }]);
      const run = runCli(
        ["--baseline", join(fixturesInRepo, "baseline.json"), "--base-ref", shas[0]],
        {
          env: { ...process.env, GIT_DIR: dir },
        },
      );
      assert.equal(run.status, 1);
      assert.match(run.both, /not valid JSON/);
    });

    it("dies when the ref's baseline carries a non-numeric edge count", () => {
      headBaseline({ pluginViolations: [], libraryEdges: { "alpha->beta": 1 } });
      const { dir, shas } = makeGitFixture([
        {
          files: {
            [FIXTURE_REL]: JSON.stringify({
              pluginViolations: [],
              libraryEdges: { "alpha->beta": "many" },
            }),
          },
        },
      ]);
      const run = runCli(
        ["--baseline", join(fixturesInRepo, "baseline.json"), "--base-ref", shas[0]],
        {
          env: { ...process.env, GIT_DIR: dir },
        },
      );
      assert.equal(run.status, 1);
      assert.match(run.both, /non-negative safe integer/);
    });

    it("dies when Git errors while looking the file up, rather than skipping", () => {
      headBaseline({ pluginViolations: [], libraryEdges: {} });
      const { dir, shas } = makeGitFixture([
        { files: { [FIXTURE_REL]: JSON.stringify({ pluginViolations: [], libraryEdges: {} }) } },
      ]);
      // Make the ref's root tree unreadable: the commit still verifies, the tree lookup cannot.
      const tree = execFileSync("git", ["rev-parse", `${shas[0]}^{tree}`], {
        cwd: dir,
        encoding: "utf8",
      }).trim();
      rmSync(join(dir, "objects", tree.slice(0, 2), tree.slice(2)), { force: true });
      const run = runCli(
        ["--baseline", join(fixturesInRepo, "baseline.json"), "--base-ref", shas[0]],
        {
          env: { ...process.env, GIT_DIR: dir },
        },
      );
      assert.equal(run.status, 1);
      assert.match(run.both, /cannot look up/);
      // A Git error is not the bootstrap absence case: the comparison must not be skipped.
      assert.doesNotMatch(run.both, /No baseline at/);
    });

    it("passes when the ref's baseline matches the checkout's", () => {
      const doc = { pluginViolations: [], libraryEdges: { "alpha->beta": 3, "alpha->gamma": 1 } };
      headBaseline(doc);
      const { dir, shas } = makeGitFixture([{ files: { [FIXTURE_REL]: JSON.stringify(doc) } }]);
      const run = runCli(
        ["--baseline", join(fixturesInRepo, "baseline.json"), "--base-ref", shas[0]],
        {
          env: { ...process.env, GIT_DIR: dir },
        },
      );
      assert.equal(run.status, 0, run.both);
      assert.doesNotMatch(run.both, /base-ref-ratchet/);
    });

    it("fails when an edge grew above the ref", () => {
      headBaseline({ pluginViolations: [], libraryEdges: { "alpha->beta": 4 } });
      const { dir, shas } = makeGitFixture([
        {
          files: {
            [FIXTURE_REL]: JSON.stringify({
              pluginViolations: [],
              libraryEdges: { "alpha->beta": 2 },
            }),
          },
        },
      ]);
      const run = runCli(
        ["--baseline", join(fixturesInRepo, "baseline.json"), "--base-ref", shas[0]],
        {
          env: { ...process.env, GIT_DIR: dir },
        },
      );
      assert.equal(run.status, 1);
      assert.match(run.both, /baseline edge 'alpha->beta' grew above/);
    });

    it("fails when a plugin violation is not in the ref's baseline", () => {
      headBaseline({
        pluginViolations: ["no-direct-hono|plugins/x/src/a.ts|hono"],
        libraryEdges: { "alpha->beta": 1 },
      });
      const { dir, shas } = makeGitFixture([
        {
          files: {
            [FIXTURE_REL]: JSON.stringify({
              pluginViolations: [],
              libraryEdges: { "alpha->beta": 1 },
            }),
          },
        },
      ]);
      const run = runCli(
        ["--baseline", join(fixturesInRepo, "baseline.json"), "--base-ref", shas[0]],
        {
          env: { ...process.env, GIT_DIR: dir },
        },
      );
      assert.equal(run.status, 1);
      assert.match(run.both, /is not in .*'s baseline \(must stay zero\)/);
    });

    it("finds the ref's file no matter the working directory", () => {
      // The checkout's baseline sits one import above the ref's, so a FOUND file turns into a
      // ratchet failure: exit 1 from a subdirectory proves the path was resolved against the
      // repository root, not the working directory (a cwd-relative lookup would miss the file
      // in the ref, take the bootstrap skip, and exit 0).
      headBaseline({ pluginViolations: [], libraryEdges: { "alpha->beta": 3 } });
      const { dir, shas } = makeGitFixture([
        {
          files: {
            [FIXTURE_REL]: JSON.stringify({
              pluginViolations: [],
              libraryEdges: { "alpha->beta": 2 },
            }),
          },
        },
      ]);
      const run = runCli(
        ["--baseline", join(fixturesInRepo, "baseline.json"), "--base-ref", shas[0]],
        {
          cwd: join(REPO_ROOT, "packages", "server"),
          env: { ...process.env, GIT_DIR: dir },
        },
      );
      assert.equal(run.status, 1);
      assert.match(run.both, /grew above/);
    });

    it("compares the repository's own baseline like CI does", () => {
      const committed = readFileSync(
        join(REPO_ROOT, "scripts", "plugin-boundary-baseline.json"),
        "utf8",
      );
      const { dir, shas } = makeGitFixture([
        { files: { "scripts/plugin-boundary-baseline.json": committed } },
      ]);
      const run = runCli(
        [
          "--strict",
          "--check-libraries",
          "--baseline",
          "scripts/plugin-boundary-baseline.json",
          "--base-ref",
          shas[0],
        ],
        { env: { ...process.env, GIT_DIR: dir } },
      );
      assert.equal(run.status, 0, run.both);
      assert.doesNotMatch(run.both, /base-ref-ratchet/);
    });
  });
});

describe("R4 fixes (function-scoped var hoisting & dotted parent dirs)", () => {
  it("tracks function-scoped var aliases declared in a for-header after the loop exits (R4 MAJOR-1)", () => {
    const dir = mkdtempSync(join(tmpdir(), "boundary-var-"));
    try {
      const file = join(dir, "plugins", "demo", "src", "index.ts");
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(
        file,
        [
          "export class DemoModule {",
          "  setup(ctx: any) {",
          "    for (var res = ctx.resources; false; ) {}",
          "    res.claim('smuggled');",
          "  }",
          "}",
        ].join("\n"),
      );
      const violations = scanFile(file, "plugins/demo", dir);
      assert.ok(
        violations.some((v) => v.rule === "no-direct-resources-claim"),
        "for (var res = ctx.resources) must stay tracked after loop exit",
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("ignores .test. / .spec. segments above repoRoot in isRuntimeSourceFile (R4 MINOR-1)", () => {
    const fakeRoot = "/tmp/plugin.test.checkout/repo";
    assert.equal(
      isRuntimeSourceFile(join(fakeRoot, "plugins", "demo", "src", "index.ts"), fakeRoot),
      true,
    );
    assert.equal(
      isRuntimeSourceFile(join(fakeRoot, "plugins", "demo", "src", "index.test.ts"), fakeRoot),
      false,
    );
  });
});

describe("R5 fixes (initializer-free for-var no-clobber & constructor/accessor fn scope)", () => {
  it("does not clobber an outer var binding on initializer-free for (var res;)", () => {
    const dir = mkdtempSync(join(tmpdir(), "boundary-for-var-"));
    try {
      const file = join(dir, "plugins", "demo", "src", "index.ts");
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(
        file,
        [
          "export class DemoModule {",
          "  setup(ctx: any) {",
          "    var res = ctx.resources;",
          "    for (var res; false; ) {}",
          "    res.claim('kept');",
          "  }",
          "}",
        ].join("\n"),
      );
      const violations = scanFile(file, "plugins/demo", dir);
      assert.ok(violations.some((v) => v.rule === "no-direct-resources-claim"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("isolates var declarations inside nested class constructors and accessors", () => {
    const dir = mkdtempSync(join(tmpdir(), "boundary-ctor-var-"));
    try {
      const file = join(dir, "plugins", "demo", "src", "index.ts");
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(
        file,
        [
          "export class DemoModule {",
          "  setup(ctx: any) {",
          "    var res = ctx.resources;",
          "    class Helper {",
          "      constructor() { var res = { claim() {} }; res.claim(); }",
          "      get x() { var res = { claim() {} }; res.claim(); return res; }",
          "      set x(_v: any) { for (var res; false; ) {} res = { claim() {} }; res.claim(); }",
          "    }",
          "    void Helper;",
          "    res.claim('outer');",
          "  }",
          "}",
        ].join("\n"),
      );
      const violations = scanFile(file, "plugins/demo", dir);
      const claimViolations = violations.filter((v) => v.rule === "no-direct-resources-claim");
      assert.equal(
        claimViolations.length,
        1,
        "only the outer res.claim must be flagged, not nested constructor/getter/setter locals",
      );
      assert.equal(claimViolations[0].line, 10, "flagged call must be the outer setup line 10");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("R7 fixes (assignment aliases & standalone initializer-free var shadow)", () => {
  it("flags resources aliases assigned after an initializer-free declaration (R7 MAJOR-1)", () => {
    const dir = mkdtempSync(join(tmpdir(), "boundary-assign-"));
    try {
      const file = join(dir, "plugins", "demo", "src", "index.ts");
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(
        file,
        [
          "export class DemoModule {",
          "  setup(ctx: any) {",
          "    let res: any;",
          "    res = ctx.resources;",
          "    res.claim('assigned');",
          "    let claimFn: any;",
          "    ({ claim: claimFn } = res);",
          "    claimFn('destructured-assign');",
          "  }",
          "}",
        ].join("\n"),
      );
      const violations = scanFile(file, "plugins/demo", dir);
      const claims = violations.filter((v) => v.rule === "no-direct-resources-claim");
      assert.equal(
        claims.length,
        2,
        "both assigned res.claim and destructured-assigned claimFn must be flagged",
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("shadows outer tracked var when a nested function has standalone var res; (R7 MINOR-1)", () => {
    const dir = mkdtempSync(join(tmpdir(), "boundary-standalone-var-"));
    try {
      const file = join(dir, "plugins", "demo", "src", "index.ts");
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(
        file,
        [
          "export class DemoModule {",
          "  setup(ctx: any) {",
          "    var res = ctx.resources;",
          "    function helper() {",
          "      var res;",
          "      res = { claim() {} };",
          "      res.claim();",
          "    }",
          "    void helper;",
          "    res.claim('outer');",
          "  }",
          "}",
        ].join("\n"),
      );
      const violations = scanFile(file, "plugins/demo", dir);
      const claims = violations.filter((v) => v.rule === "no-direct-resources-claim");
      assert.equal(claims.length, 1);
      assert.equal(claims[0].line, 10);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const scanDemo = (lines) => {
    const dir = mkdtempSync(join(tmpdir(), "boundary-r8-"));
    try {
      const file = join(dir, "plugins", "demo", "src", "index.ts");
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, lines.join("\n"));
      return scanFile(file, "plugins/demo", dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it("R8 MAJOR-1: deferred function assignments do not erase enclosing resource aliases", () => {
    const violations = scanDemo([
      "export class DemoModule {",
      "  setup(ctx: any) {",
      "    let res = ctx.resources;",
      "    const clear = () => { res = {}; };",
      "    void clear;",
      '    res.claim("x");',
      "  }",
      "}",
    ]);
    assert.ok(violations.some((v) => v.rule === "no-direct-resources-claim"));
  });

  it("R8 MAJOR-2: assignment inspects RHS with pre-assignment bindings before updating LHS", () => {
    const violations = scanDemo([
      "export class DemoModule {",
      "  setup(ctx: any) {",
      "    let res = ctx.resources;",
      '    res = res.claim("x");',
      "  }",
      "}",
    ]);
    assert.ok(violations.some((v) => v.rule === "no-direct-resources-claim"));
  });

  it("R8 MAJOR-3: catch parameter shadows only inside catch without clobbering outer alias", () => {
    const violations = scanDemo([
      "export class DemoModule {",
      "  setup(ctx: any) {",
      "    const res = ctx.resources;",
      "    try { throw new Error(); } catch (res) { void res; }",
      '    res.claim("x");',
      "  }",
      "}",
    ]);
    assert.ok(violations.some((v) => v.rule === "no-direct-resources-claim"));
  });

  it("R8 MINOR-1: array-destructured shadows do not trigger false positives", () => {
    const violations = scanDemo([
      "export class DemoModule {",
      "  setup(ctx: any) {",
      "    const res = ctx.resources;",
      "    {",
      "      const [res] = [{ claim() {} }];",
      "      res.claim();",
      "    }",
      "  }",
      "}",
    ]);
    assert.equal(violations.length, 0);
  });

  it("R9 MAJOR-1: synchronous nested function (IIFE) assigning ctx.resources propagates to outer binding", () => {
    const violations = scanDemo([
      "export class DemoModule {",
      "  setup(ctx: any) {",
      "    let res: any = {};",
      "    (() => { res = ctx.resources; })();",
      '    res.claim("x");',
      "  }",
      "}",
    ]);
    assert.ok(violations.some((v) => v.rule === "no-direct-resources-claim"));
  });

  it("R9 MINOR-1: array destructuring and array assignment propagate tracked aliases", () => {
    const v1 = scanDemo([
      "export class DemoModule {",
      "  setup(ctx: any) {",
      "    const [res] = [ctx.resources];",
      '    res.claim("x");',
      "  }",
      "}",
    ]);
    assert.ok(v1.some((v) => v.rule === "no-direct-resources-claim"));
    const v2 = scanDemo([
      "export class DemoModule {",
      "  setup(ctx: any) {",
      "    let res: any;",
      "    [res] = [ctx.resources];",
      '    res.claim("x");',
      "  }",
      "}",
    ]);
    assert.ok(v2.some((v) => v.rule === "no-direct-resources-claim"));
  });

  it("R9 MINOR-2: switch CaseBlock lexical bindings do not overwrite outer tracked aliases", () => {
    const violations = scanDemo([
      "export class DemoModule {",
      "  setup(ctx: any) {",
      "    let res = ctx.resources;",
      "    switch (1) { case 1: let res = {}; void res; break; }",
      '    res.claim("x");',
      "  }",
      "}",
    ]);
    assert.ok(violations.some((v) => v.rule === "no-direct-resources-claim"));
  });

  it("R10 MAJOR-1: nested function clearing then assigning ctx.resources propagates to outer binding, and deferred kind change never erases RESOURCES", () => {
    const v1 = scanDemo([
      "export class DemoModule {",
      "  setup(ctx: any) {",
      "    let res: any;",
      "    (() => { res = undefined; res = ctx.resources; })();",
      '    res?.claim("x");',
      "  }",
      "}",
    ]);
    assert.ok(v1.some((v) => v.rule === "no-direct-resources-claim"));
    const v2 = scanDemo([
      "export class DemoModule {",
      "  setup(ctx: any) {",
      "    let res: any = ctx.resources;",
      "    const fn = () => { res = ctx; };",
      "    void fn;",
      '    res.claim("x");',
      "  }",
      "}",
    ]);
    assert.ok(v2.some((v) => v.rule === "no-direct-resources-claim"));
  });

  it("R10 MAJOR-2: clearing in one switch case or if-branch does not hide a claim in a sibling branch", () => {
    const v1 = scanDemo([
      "export class DemoModule {",
      "  setup(ctx: any) {",
      "    let res: any = ctx.resources;",
      '    switch (Math.random() > 0.5 ? "a" : "b") {',
      '      case "skip": res = undefined; break;',
      '      case "read": res?.claim("x"); break;',
      "    }",
      "  }",
      "}",
    ]);
    assert.ok(v1.some((v) => v.rule === "no-direct-resources-claim"));
  });

  it("R10 MINOR-1, MINOR-2 & MINOR-3: array swap captures RHS before writes, predeclared case lexicals shadow closures, and type assertions unwrap", () => {
    const v1 = scanDemo([
      "export class DemoModule {",
      "  setup(ctx: any) {",
      "    let res: any = ctx.resources;",
      "    let saved: any;",
      "    [res, saved] = [undefined, res];",
      '    saved.claim("x");',
      "  }",
      "}",
    ]);
    assert.ok(v1.some((v) => v.rule === "no-direct-resources-claim"));

    const v2 = scanDemo([
      "export class DemoModule {",
      "  setup(ctx: any) {",
      "    const res = ctx.resources;",
      "    switch (1) {",
      "      case 1:",
      '        const run = () => res.claim("x");',
      "        const res = { claim() {} };",
      "        run();",
      "        break;",
      "    }",
      "  }",
      "}",
    ]);
    assert.equal(v2.length, 0);

    const v3 = scanDemo([
      "export class DemoModule {",
      "  setup(ctx: any) {",
      "    const res = ctx.resources as { claim(k: string): void };",
      '    res.claim("x");',
      "  }",
      "}",
    ]);
    assert.ok(v3.some((v) => v.rule === "no-direct-resources-claim"));
  });

  it("R11 sound may-alias: catches switch fallthrough, nested IIFEs, forward closures, ternary/&&, loops, try/catch, ??=, for..of, and object rest", () => {
    const cases = [
      [
        "export class DemoModule { setup(ctx: any) {",
        "  let res: any;",
        '  switch (1) { case 1: res = ctx.resources; case 2: res.claim("x"); break; }',
        "} }",
      ],
      [
        "export class DemoModule { setup(ctx: any) {",
        "  let res: any;",
        '  (() => { res = undefined; (() => { res = ctx.resources; })(); res.claim("x"); })();',
        "} }",
      ],
      [
        "export class DemoModule { setup(ctx: any) {",
        '  const run = () => res.claim("x");',
        "  const res = ctx.resources;",
        "  run();",
        "} }",
      ],
      [
        "export class DemoModule { setup(ctx: any) {",
        "  let res: any = ctx.resources;",
        '  ctx.flag ? (res = {}) : res.claim("x");',
        "} }",
      ],
      [
        "export class DemoModule { setup(ctx: any) {",
        "  let res: any = ctx.resources;",
        "  while (ctx.flag) res = {};",
        '  res.claim("x");',
        "} }",
      ],
      [
        "export class DemoModule { setup(ctx: any) {",
        "  let res: any = ctx.resources;",
        '  try { ctx.mayThrow(); res = {}; } catch { res.claim("x"); }',
        "} }",
      ],
      [
        "export class DemoModule { setup(ctx: any) {",
        "  let res: any;",
        '  res ??= ctx.resources; res.claim("x");',
        "} }",
      ],
      [
        "export class DemoModule { setup(ctx: any) {",
        '  for (const res of [ctx.resources]) res.claim("x");',
        "} }",
      ],
      [
        "export class DemoModule { setup(ctx: any) {",
        '  const { ...copy } = ctx; copy.resources.claim("x");',
        "} }",
      ],
    ];
    for (const lines of cases) {
      const v = scanDemo(lines);
      assert.ok(
        v.some((x) => x.rule === "no-direct-resources-claim"),
        `expected violation for:\n${lines.join("\n")}`,
      );
    }
  });

  it("R12 MAJOR-1 & MAJOR-2: logical assignment results, parameter defaults, pattern defaults, setup parameter defaults, object spread, and static computed keys", () => {
    const mustFlag = [
      [
        "export class DemoModule { setup(ctx: any) {",
        "  let resources: any = ctx.resources;",
        "  const alias = (resources ||= { claim: () => undefined });",
        '  alias.claim("id");',
        "} }",
      ],
      [
        "export class DemoModule { setup(ctx: any) {",
        '  const run = (r = ctx.resources) => r.claim("id");',
        "  run();",
        "} }",
      ],
      [
        "export class DemoModule { setup(ctx: any) {",
        "  const [r = ctx.resources] = [undefined];",
        '  r.claim("id");',
        "} }",
      ],
      ['export class DemoModule { setup(ctx: any, _x = ctx.resources.claim("id")) { void _x; } }'],
      [
        "export class DemoModule { setup(ctx: any) {",
        '  const copy = { ...ctx }; copy.resources.claim("id");',
        "} }",
      ],
      ["export class DemoModule { setup(ctx: any) {", '  ctx[`resources`].claim("id");', "} }"],
      [
        "export class DemoModule { setup(ctx: any) {",
        '  const { ["resources"]: r } = ctx; r.claim("id");',
        "} }",
      ],
    ];
    for (const lines of mustFlag) {
      const v = scanDemo(lines);
      assert.ok(
        v.some((x) => x.rule === "no-direct-resources-claim"),
        `expected violation for:\n${lines.join("\n")}`,
      );
    }

    // Named class expression self-name shadow must NOT false-positive.
    const safe = scanDemo([
      "export class DemoModule { setup(ctx: any) {",
      "  const res = ctx.resources;",
      "  const C = class res { static claim() {} static run() { res.claim(); } };",
      "  void C;",
      "} }",
    ]);
    assert.equal(safe.length, 0);
  });
});
