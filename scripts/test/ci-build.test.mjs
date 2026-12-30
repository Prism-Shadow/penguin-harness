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
 * - Given a manifest, when its workspace dependencies are read, then every dependency field and
 *   a `workspace:` alias count, and a registry range never links a workspace package.
 * - Given a build without declarations (PENGUIN_BUILD_JS_ONLY=1), when a library's interface table
 *   names another library's types, then it finds them in the sources: from a missing declaration
 *   it would write `unknown`, and nothing would say so.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, it } from "node:test";
import { buildJobs, runJobs, workspaceDependencies } from "../ci-build.mjs";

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
