/**
 * CI's build step (scripts/ci-build.mjs) against a real pnpm workspace, without installing
 * dependencies.
 *
 * - Given two dependency cycles, the second importing the first, when CI builds the narrow
 *   selection of what the web imports, then every package of the first cycle has finished
 *   building before any package of the second starts, and nothing outside the selection builds.
 * - Given a dependency the selection reaches only through a package it leaves out, when the jobs
 *   are planned, then the dependency's job still comes first.
 * - Given a cycle, when the jobs are planned, then its packages build together in one job, after
 *   the jobs of what the cycle depends on and before the jobs of what depends on it.
 * - Given jobs with dependencies, when they run, then a job starts only after the jobs it needs
 *   have finished, never more packages build at once than the limit, the job with the longest
 *   chain waiting on it starts first, and after a failure no further job starts and the run
 *   reports the failing status.
 * - Given a build cache, when a fresh checkout restores and builds, then no package is built twice
 *   and every built file is back; after an edit, exactly the packages that read it build again.
 * - Given a package that reads another with no package.json edge, a dependency cycle, the lockfile,
 *   a build script or an environment variable builds read, when it changes, then the key of every
 *   package that could read it changes, and of no other.
 * - Given a manifest, when its workspace dependencies are read, then every dependency field and
 *   a `workspace:` alias count, and a registry range never links a workspace package.
 * - Given a build without declarations (PENGUIN_BUILD_JS_ONLY=1), when a library's interface table
 *   names another library's types, then it finds them in the sources: from a missing declaration
 *   it would write `unknown`, and nothing would say so.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  globSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, it } from "node:test";
import { buildJobs, runJobs, workspaceDependencies } from "../ci-build.mjs";
import {
  buildKeys,
  buildSalt,
  checkoutFiles,
  restoreBuild,
  storeBuild,
} from "../ci-build-cache.mjs";

const script = fileURLToPath(new URL("../ci-build.mjs", import.meta.url));
const graphOf = (edges) => new Map(Object.entries(edges));
/** Each job by its packages, with the packages of the jobs it needs. */
const byPackages = (jobs) =>
  Object.fromEntries(
    jobs.map((job) => [
      job.packages.join("+"),
      job.needs.map((n) => jobs[n].packages.join("+")).sort(),
    ]),
  );

describe("CI build order", () => {
  let cwd;
  const log = () => join(cwd, "build.log");
  const write = (file, contents) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), contents);
  };
  const addPackage = (dir, packageName, dependencies = []) =>
    write(
      `${dir}/package.json`,
      JSON.stringify({
        name: packageName,
        version: "1.0.0",
        private: true,
        dependencies: Object.fromEntries(dependencies.map((dep) => [dep, "workspace:*"])),
        scripts: { build: "node ../../record-build.cjs" },
      }),
    );

  before(() => {
    cwd = mkdtempSync(join(tmpdir(), "penguin-ci-build-"));
    const { packageManager } = JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url)),
    );
    write(
      "package.json",
      JSON.stringify({ name: "ci-build-fixture", private: true, packageManager }),
    );
    write("pnpm-workspace.yaml", 'packages:\n  - "packages/*"\n  - "library/*"\n');
    // Each build logs its start, waits long enough for a build beside it to start, and logs its end.
    write(
      "record-build.cjs",
      [
        'const { appendFileSync } = require("node:fs");',
        "const name = require(`${process.cwd()}/package.json`).name;",
        "appendFileSync(process.env.BUILD_LOG, `start ${name}\\n`);",
        "setTimeout(() => appendFileSync(process.env.BUILD_LOG, `end ${name}\\n`), 300);",
        'require("node:fs").mkdirSync("dist", { recursive: true });',
        'require("node:fs").writeFileSync("dist/index.js", `built ${name}`);',
      ].join("\n"),
    );
    addPackage("packages/core", "core");
    // The first cycle: http ⇄ auth, both on core.
    addPackage("library/http", "http", ["core", "auth"]);
    addPackage("library/auth", "auth", ["core", "http"]);
    // The second cycle imports the first: organization ⇄ project, on http.
    addPackage("library/organization", "organization", ["http", "project"]);
    addPackage("library/project", "project", ["auth", "organization"]);
    addPackage("packages/ui", "ui", ["core"]);
    addPackage("packages/web", "web", ["ui", "organization", "http"]);
    addPackage("packages/desktop", "desktop", ["web"]);
  });
  after(() => rmSync(cwd, { recursive: true, force: true }));

  it("builds a cycle only after the cycle it imports has finished, within the selection", () => {
    execFileSync(process.execPath, [script, "web^...,!web,!ui"], {
      cwd,
      env: { ...process.env, BUILD_LOG: log() },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const lines = readFileSync(log(), "utf8").trim().split("\n");
    const at = (event) => lines.indexOf(event);
    assert.deepEqual(
      new Set(lines.map((line) => line.split(" ")[1])),
      new Set(["core", "http", "auth", "organization", "project"]),
    );
    const finishedFirst = (done, started) =>
      assert.ok(
        at(`end ${done}`) < at(`start ${started}`),
        `${started} started before ${done} finished:\n${lines.join("\n")}`,
      );
    for (const started of ["http", "auth"]) finishedFirst("core", started);
    for (const done of ["http", "auth"]) {
      for (const started of ["organization", "project"]) finishedFirst(done, started);
    }
  });

  it("builds a package again only when something it reads has changed", () => {
    const git = (...args) => execFileSync("git", args, { cwd, stdio: "pipe" });
    write(".gitignore", "dist/\nbuild.log\nnode_modules/\n");
    git("init", "--quiet");
    git("add", ".");
    const cache = mkdtempSync(join(tmpdir(), "penguin-ci-builds-"));
    const dist = (dir) => join(cwd, dir, "dist/index.js");
    /** A job on a fresh checkout: restores, then builds. Answers what it built. */
    const job = () => {
      git("add", ".");
      git("clean", "-fdxq");
      rmSync(join(cwd, ".git/penguin-builds.json"), { force: true });
      writeFileSync(log(), "");
      const env = { ...process.env, BUILD_LOG: log(), PENGUIN_BUILD_CACHE: cache };
      for (const args of [["--restore", "web..."], ["web..."], ["web..."]]) {
        execFileSync(process.execPath, [script, ...args], { cwd, env, stdio: "pipe" });
      }
      const lines = readFileSync(log(), "utf8").split("\n");
      return lines.flatMap((line) => /^start (.*)/.exec(line)?.[1] ?? []).sort();
    };
    try {
      const all = ["auth", "core", "http", "organization", "project", "ui", "web"];
      assert.deepEqual(job(), all, "an empty cache builds each package once");
      assert.deepEqual(job(), [], "the same checkout builds nothing");
      assert.equal(readFileSync(dist("library/http"), "utf8"), "built http");
      write("packages/ui/src/index.js", "changed\n");
      assert.deepEqual(job(), ["ui", "web"]);
      write("library/auth/src/index.js", "changed\n");
      assert.deepEqual(
        job(),
        all.filter((name) => name !== "core" && name !== "ui"),
      );
      write("library/auth/src/index.js", "changed back and forth\n");
      write("library/auth/src/index.js", "changed\n");
      assert.deepEqual(job(), [], "content decides, not time");
    } finally {
      rmSync(cache, { recursive: true, force: true });
    }
  });

  it("keeps local environment files out of cached builds and intact on restore", () => {
    const root = mkdtempSync(join(tmpdir(), "penguin-ci-env-"));
    const dir = "packages/core";
    const entry = { cwd: root, cache: join(root, "cache"), dir, key: "build" };
    const env = join(root, dir, ".env");
    const local = join(root, dir, ".env.local");
    const output = join(root, dir, "dist/index.js");
    try {
      execFileSync("git", ["init", "--quiet"], { cwd: root });
      writeFileSync(join(root, ".gitignore"), "dist/\n.env\n.env.*\n");
      mkdirSync(dirname(output), { recursive: true });
      writeFileSync(output, "built");
      writeFileSync(env, "FROM_BUILD=1");
      storeBuild(entry);
      rmSync(output);
      rmSync(env);
      writeFileSync(local, "LOCAL=1");
      assert.ok(restoreBuild(entry));
      assert.equal(readFileSync(output, "utf8"), "built");
      assert.equal(existsSync(env), false);
      assert.equal(readFileSync(local, "utf8"), "LOCAL=1");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("keeps the node_modules a build writes into its dist, and never the installed one", () => {
    const root = mkdtempSync(join(tmpdir(), "penguin-ci-modules-"));
    const dir = "packages/ui";
    const entry = { cwd: root, cache: join(root, "cache"), dir, key: "build" };
    const put = (file, text) => {
      mkdirSync(dirname(join(root, dir, file)), { recursive: true });
      writeFileSync(join(root, dir, file), text);
    };
    const read = (file) => readFileSync(join(root, dir, file), "utf8");
    const types = "dist/workbench/types/node_modules/react/index.d.ts";
    const installed = "node_modules/react/dist/index.js";
    try {
      execFileSync("git", ["init", "--quiet"], { cwd: root });
      writeFileSync(join(root, ".gitignore"), "dist/\nnode_modules/\n");
      put(types, "built");
      put(installed, "installed before");
      storeBuild(entry);
      put(types, "of an older build");
      put(installed, "installed since");
      assert.ok(restoreBuild(entry));
      assert.equal(read(types), "built");
      assert.equal(read(installed), "installed since");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("reads a file by its content, whatever its times and links say", () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "penguin-ci-files-")));
    const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
    try {
      git("init", "--quiet");
      for (const file of ["linked.ts", "edited.ts", "gone.ts"])
        writeFileSync(join(root, file), file);
      git("add", ".");
      const before = checkoutFiles(root);
      // What `pnpm install` does to a source it copies into the packages that import it.
      linkSync(join(root, "linked.ts"), join(root, ".git/link"));
      utimesSync(join(root, "linked.ts"), new Date(0), new Date(0));
      assert.deepEqual(checkoutFiles(root), before);
      writeFileSync(join(root, "edited.ts"), "edited");
      writeFileSync(join(root, "added.ts"), "added");
      rmSync(join(root, "gone.ts"));
      const after = checkoutFiles(root);
      const changed = [...after.keys()].filter((file) => after.get(file) !== before.get(file));
      assert.deepEqual(changed.sort(), ["added.ts", "edited.ts", "gone.ts"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("gives a package a new key for everything its build can read, and for nothing else", () => {
    const dirs = new Map([
      ["core", "packages/core"],
      ["server", "packages/server"],
      ["cli", "packages/cli"],
      ["web", "packages/web"],
      ["landing", "packages/landing"],
      ["docs", "packages/docs"],
      ["gallery", "packages/ui-gallery"],
      ["kit-site", "packages/kit-site"],
      ["project", "library/project"],
      ["toolchain", "library/toolchain"],
      ["http", "library/http"],
      ["auth", "library/auth"],
      ["storage", "plugins/storage"],
      ["goal", "plugins/goal"],
    ]);
    const graph = graphOf({
      core: ["toolchain"],
      toolchain: [],
      server: ["core", "http"],
      cli: ["core"],
      web: ["server"],
      landing: [],
      docs: [],
      gallery: [],
      "kit-site": ["gallery"],
      project: ["core"],
      http: ["core", "auth"],
      auth: ["http"],
      storage: ["core"],
      goal: ["core"],
    });
    const files = new Map(
      [...dirs.values()]
        .map((dir) => [`${dir}/src/index.ts`, "1"])
        .concat([
          ["pnpm-lock.yaml", "1"],
          ["scripts/gen-ifaces.mjs", "1"],
          ["scripts/test/ci-plan.test.mjs", "1"],
          ["packages/server/src/hmr/host-shared.ts", "1"],
          ["changelog/unreleased/entry.md", "1"],
          ["README.md", "1"],
        ]),
    );
    const keysOf = (changed = {}, salt = "same") =>
      buildKeys({ graph, dirs, files: new Map([...files, ...Object.entries(changed)]), salt });
    const before = keysOf();
    const rebuilt = (...args) => {
      const after = keysOf(...args);
      return [...dirs.keys()].filter((name) => after.get(name) !== before.get(name)).sort();
    };
    const all = [...dirs.keys()].sort();
    const sites = ["docs", "gallery", "kit-site", "landing", "web"];
    assert.deepEqual(
      rebuilt({ "packages/core/src/index.ts": "2" }),
      all.filter((name) => name !== "toolchain"),
    );
    // The docs the server carries describe every package, so any change reaches the server, what
    // is compiled against it, the command line and the pages.
    const describers = ["cli", "server", "storage", ...sites];
    assert.deepEqual(rebuilt({ "plugins/goal/src/index.ts": "2" }), [...describers, "goal"].sort());
    // Compiled against the server's and the libraries' sources, which its manifest does not say.
    assert.ok(rebuilt({ "packages/server/src/index.ts": "2" }).includes("storage"));
    assert.ok(rebuilt({ "library/auth/src/index.ts": "2" }).includes("storage"));
    // A cycle: each side's change reaches the other.
    for (const side of ["http", "auth"]) {
      const names = rebuilt({ [`library/${side}/src/index.ts`]: "2" });
      assert.ok(names.includes("http") && names.includes("auth") && !names.includes("core"));
    }
    // A library reads the source of others its manifest does not name.
    assert.ok(rebuilt({ "library/project/src/index.ts": "2" }).includes("http"));
    // But the toolchain, which core carries, reads none: a library's change leaves core alone.
    assert.ok(!rebuilt({ "library/project/src/index.ts": "2" }).includes("core"));
    assert.ok(rebuilt({ "library/toolchain/src/index.ts": "2" }).includes("core"));
    assert.deepEqual(rebuilt({ "packages/web/src/index.ts": "2" }), [...describers].sort());
    // What every pull request carries costs the app no build.
    assert.ok(!rebuilt({ "changelog/unreleased/entry.md": "2" }).includes("web"));
    // Files outside every package count for the packages that read them.
    assert.deepEqual(rebuilt({ "rfcs/PRFC-0001-module.md": "2" }), ["landing"]);
    assert.deepEqual(rebuilt({ "assets/readme/app.webp": "2" }), [
      "gallery",
      "kit-site",
      "landing",
    ]);
    assert.deepEqual(rebuilt({ "CHANGELOG.md": "2" }), ["gallery", "kit-site", "landing"]);
    assert.deepEqual(rebuilt({ "changelog/unreleased/entry.md": "2" }), ["landing"]);
    const examples = rebuilt({ "examples/agent.ts": "2" });
    assert.ok(examples.includes("server") && examples.includes("cli"));
    assert.ok(!examples.includes("core") && !examples.includes("http"));
    for (const shared of [
      "pnpm-lock.yaml",
      "scripts/gen-ifaces.mjs",
      "packages/server/src/hmr/host-shared.ts",
    ]) {
      assert.deepEqual(rebuilt({ [shared]: "2" }), all, shared);
    }
    for (const unread of ["scripts/test/ci-plan.test.mjs", "README.md", "packages/core/LICENSE"]) {
      const names = rebuilt({ [unread]: "2" }).filter((name) => name !== "landing");
      assert.deepEqual(names, [], unread);
    }
    assert.deepEqual(rebuilt({}, "another Node, or another setting"), all);
    const salt = (env) => JSON.stringify(buildSalt({ PENGUIN_BUILD_GIT_STAMP: "0", ...env }));
    assert.notEqual(salt({ PENGUIN_BUILD_JS_ONLY: "1" }), salt({}));
    assert.equal(salt({ PENGUIN_BUILD_CACHE: "/a", HOME: "/b" }), salt({}));
  });

  it("orders a dependency reached only through a package the selection leaves out", () => {
    const graph = graphOf({ core: [], ui: ["core"], web: ["ui"] });
    assert.deepEqual(byPackages(buildJobs(graph, ["web", "core"])), { core: [], web: ["core"] });
  });

  it("builds a cycle as one job between what it depends on and what depends on it", () => {
    const graph = graphOf({
      core: [],
      http: ["core", "auth"],
      auth: ["http"],
      organization: ["http", "project"],
      project: ["organization"],
      tools: [],
      web: ["organization", "tools"],
    });
    const jobs = buildJobs(graph, [...graph.keys()]);
    assert.deepEqual(byPackages(jobs), {
      core: [],
      tools: [],
      "auth+http": ["core"],
      "organization+project": ["auth+http"],
      web: ["organization+project", "tools"],
    });
    for (const [i, job] of jobs.entries()) assert.ok(job.needs.every((n) => n < i));
  });

  it("starts a job after what it needs, longest chain first, within the limit, until a failure", async () => {
    const jobs = [
      { packages: ["b"], needs: [] },
      { packages: ["c1", "c2", "c3"], needs: [] },
      { packages: ["a"], needs: [] },
      { packages: ["d"], needs: [2] },
    ];
    const events = [];
    let building = 0;
    let most = 0;
    const run = (failing) => (job, width) =>
      new Promise((settle) => {
        events.push(`start ${job.packages[0]}`);
        building += width;
        most = Math.max(most, building);
        setTimeout(() => {
          building -= width;
          events.push(`end ${job.packages[0]}`);
          settle(job.packages[0] === failing ? 7 : 0);
        }, 5);
      });

    assert.equal(await runJobs(jobs, run(), 2), 0);
    assert.equal(events[0], "start a");
    assert.ok(most <= 2);
    assert.ok(events.indexOf("end a") < events.indexOf("start d"));
    assert.equal(events.filter((e) => e.startsWith("start")).length, 4);

    events.length = 0;
    assert.equal(await runJobs(jobs, run("a"), 2), 7);
    assert.ok(!events.includes("start d"));
  });

  it("reads workspace links from every dependency field and from an alias", () => {
    const names = new Set(["core", "http", "auth", "ui", "self"]);
    const manifest = {
      name: "self",
      dependencies: { core: "workspace:*", lodash: "^4.0.0", self: "workspace:*" },
      devDependencies: { tooling: "workspace:http@*" },
      peerDependencies: { ui: "workspace:^" },
      optionalDependencies: { auth: "1.0.0" },
    };
    assert.deepEqual(workspaceDependencies(manifest, names), ["core", "http", "ui"]);
  });
});

describe("a build without declarations", () => {
  it("makes the same tables: a library's names no other library that would then have no types", () => {
    const root = fileURLToPath(new URL("../..", import.meta.url));
    const ts = createRequire(join(root, "packages/core/package.json"))("typescript");
    const read = (...parts) => readFileSync(join(root, "library", ...parts), "utf8");
    // The others' own tsup configs write declarations in every build.
    const without = globSync("*/tsup.config.ts", { cwd: join(root, "library") })
      .filter((file) => read(file).includes("libraryPluginTsupConfig"))
      .map(dirname);
    assert.ok(without.length > 0);
    const unmapped = new Set();
    for (const name of without) {
      const { build } = JSON.parse(read(name, "package.json")).scripts;
      if (!build.startsWith("pek build")) continue;
      const dir = join(root, "library", name);
      const project = /--project (\S+)/.exec(build)?.[1] ?? "tsconfig.json";
      const { options } = ts.getParsedCommandLineOfConfigFile(join(dir, project), {}, ts.sys);
      for (const file of globSync("src/**/*.ts", { cwd: dir, exclude: ["src/web"] })) {
        for (const { fileName } of ts.preProcessFile(read(name, file)).importedFiles) {
          const other = /^@prismshadow\/penguin-library-([^/]+)/.exec(fileName)?.[1];
          if (!without.includes(other)) continue;
          const { resolvedModule } = ts.resolveModuleName(
            fileName,
            join(dir, file),
            options,
            ts.sys,
          );
          if (!resolvedModule?.resolvedFileName.includes("/src/")) {
            unmapped.add(`${name}/${project}: ${fileName}`);
          }
        }
      }
    }
    assert.deepEqual([...unmapped], [], "map each to its source in the project's `paths`");
  });
});
