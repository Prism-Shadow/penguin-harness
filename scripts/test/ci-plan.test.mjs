/**
 * CI selection against a real Git history and pnpm workspace, without installing dependencies.
 *
 * - Given a docs or landing edit, when planning CI, then only affected sites run, on Linux.
 * - Given a catalog README, an RFC or a CI test file edit, when planning CI, then no package job
 *   runs; given the release's npm script or its native-module check, only npm packaging does.
 * - Given README edits beside a landing edit, when planning CI, then the landing keeps its checks
 *   and the READMEs add none.
 * - Given a core edit on a run that asks for every platform, when planning CI, then its transitive
 *   consumers and their native tests on macOS and Windows run.
 * - Given a web edit, when planning CI, then the gallery, landing and desktop are checked too.
 * - Given a web edit, when planning CI, then the web suite runs in four Linux jobs that each run
 *   a part of its files and build what the web imports, not the web's own bundle nor
 *   the UI package's build, which only that bundle reads, and neither does the job testing the
 *   gallery; ui and cli run whole in one job, with the web or without.
 * - Given a server edit, when planning CI, then the server suite runs in three Linux jobs that
 *   together cover it once, each with the coverage of its part.
 * - Given several Linux jobs, when planning CI, then one build job builds every package they
 *   import, and no page's bundle nor the desktop app; given one job, or a checkout without the
 *   build cache, then jobs build for themselves.
 * - Given a server edit, when planning CI, then a plugin built against the server's sources (its
 *   tsconfig extends the server's, with no package.json edge) is checked too, and a plugin that is
 *   not is left alone.
 * - Given a server edit, each server test job builds the CLI it invokes, while the CLI's own
 *   tests stay in their normal jobs; a CLI-only edit never creates server test jobs.
 * - Given a core edit on a run that asks for every platform, when planning CI, then the shard
 *   testing the desktop on macOS and Windows builds the desktop and what it imports, never the web
 *   bundle only a packed app reads.
 * - Given any typecheck, when planning CI, then its build selects the checked packages'
 *   dependencies and never a site bundle or the UI package's build; with a plugin built against
 *   the server's sources among them, it builds the server too, whose build generates files that
 *   plugin's program reads.
 * - Given the gallery among the tested packages, when planning CI, then the Linux jobs that
 *   test it also run its browser layout checks, together all of them; without it, no job does.
 * - Given the web's inline boot script changes, when planning CI, then UI's copy guard runs.
 * - Given a plugin's source or build change, when planning CI, then the plugin and the server
 *   suite run; a plugin that ships a web half checks the Web App's suite from that half alone;
 *   a file both of a plugin's halves reach runs both sides through the plain graph; the `./cli`
 *   inputs check the CLI's command graph alone; the server suites importing a plugin's
 *   test/server helpers run the server app-side; the goal hooks' scripts run under core;
 *   agent-state-gix is checked by the desktop and its packed check runs in the runtime job;
 *   agent-state-gitcl sources also select the workbench and agent-state-gix suites;
 *   a catalog-metadata change checks the landing hub and the server registry without the
 *   browser smoke.
 * - Given the web-plugin SDK's sources change, when planning CI, then the web side runs without
 *   expanding the package's dependents into the server.
 * - Given the component kit's sources change, when planning CI, then what takes them by an alias (the
 *   Web App, the gallery, the outer pages, the browser extension) is checked too.
 * - Given a library package's change, when planning CI, then a web-half change checks the web
 *   side without the server, a server-half change checks the server side without the web or the
 *   browser smoke, and a root barrel or manifest checks both sides; the server half reaches
 *   behind every non-web subpath export too.
 * - Given packages to typecheck, when planning CI, then they are checked side by side, and the
 *   web's generated tables are written before any check that would write them.
 * - Given browser-automation among the tested packages, when planning CI, then its job has a
 *   Chromium and may not skip the tests that need one.
 * - Given a library change, when planning CI, then the library packages run in their own Linux
 *   shard (in halves when more than four are selected), and the desktop, the gallery with its
 *   layout checks and the rest shard with its must-runs keep theirs.
 * - Given a file moves between packages, when planning CI, then both owners are checked.
 * - Given a source file is deleted, when planning CI, then its surviving package is checked.
 * - Given a whole package disappears or moves, when planning CI, then all remaining packages run.
 * - Given a lockfile change inside one package's own entry, when planning CI, then that package and
 *   its dependents run, not the whole workspace, and npm packaging walks the publishing path; the
 *   desktop app is packed only when what the desktop resolves changed.
 * - Given a lockfile change to a version some packages resolve, when planning CI, then exactly the
 *   packages whose dependencies reach it run, with their dependents; a plugin among them brings
 *   the packages that read the plugins, as a change to its files does.
 * - Given a lockfile change to the root's toolchain or settings, or a lockfile that cannot be read,
 *   when planning CI, then all run.
 * - Given a dependency edit in a newer or invalid lockfile version, when planning CI, then
 *   it validates the whole workspace.
 * - Given a shared config or unknown root input changes, when planning CI, then all run.
 * - Given the comparison base is absent or unusable, when planning CI, then all packages run.
 * - Given no changes or only changelog text, when planning CI, then no package jobs are needed.
 * - Given a new package, when planning CI, then it receives tests without editing a shard list.
 * - Given a release requests full validation on every platform, when planning CI, then every
 *   package and OS runs, macOS and Windows with the browser and site packages in a shard of their
 *   own (on Windows, two halves of it), and the Windows server suite in shards that together
 *   cover it once.
 * - Given a pull request or a push to main, when planning CI, then no job needs a macOS or Windows
 *   runner — no macOS or Windows test shard, no Windows installer job, no macOS or Windows runtime
 *   build — even for OS-sensitive input or full validation; given the nightly schedule, or a run
 *   that asks for `platforms: all` (a release, a manual run, the ci:full label), then they run; an
 *   explicit `linux` keeps even the schedule on Linux, and an unknown value fails the plan.
 * - Given a Linux-only pull request, when planning CI, then the plan marks OS-sensitive input —
 *   an OS-coupled package's own sources, an OS-named or OS-branched file, a lockfile change, the
 *   installer or runtime paths — and its summary says how to run macOS and Windows on the branch.
 * - Given an installer-relevant input, when planning CI, then the installer jobs run only for
 *   direct CLI changes and CLI relocks, the lockfile, the packaging scripts that stage what it
 *   bundles, the download page's rules, and the install scripts — not for the packaging path at
 *   large, nor for packages that merely resolve the CLI transitively.
 * - Given a change to the core sources that speak to the model providers, when planning CI, then
 *   the live provider e2e runs — and a package that merely resolves core, or the packaging path,
 *   does not run it.
 * - Given this suite runs in a git hook, whose environment names the repository being committed to,
 *   when it makes its fixture, then that repository's configuration, history and files stay as
 *   they were.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, beforeEach, describe, it } from "node:test";
import { lockfileImporters } from "../ci-lockfile.mjs";
import { planCI as planOf } from "../ci-plan.mjs";

// Git reads GIT_DIR and its like before the directory it runs in, and sets them for a hook: with
// them, the fixture's `git init`, `config` and `reset --hard` reach the caller's repository.
const repositoryVariables = execFileSync("git", ["rev-parse", "--local-env-vars"], {
  encoding: "utf8",
});
for (const variable of repositoryVariables.trim().split("\n")) delete process.env[variable];

/**
 * What pnpm says of a workspace, asked once for the same manifests and one filter at a time: a start
 * of pnpm costs most of a second of CPU, which is ten seconds on a machine at work, and the plans
 * below ask 200 times. Several filters select what each of them does.
 */
const answers = new Map();
let starts = 0;
function pnpm(args, cwd) {
  const manifests = ["packages", "plugins", "library"].flatMap((root) =>
    existsSync(join(cwd, root))
      ? readdirSync(join(cwd, root)).map((dir) => join(root, dir, "package.json"))
      : [],
  );
  const state = ["package.json", "pnpm-workspace.yaml", ...manifests.sort()].map((file) =>
    existsSync(join(cwd, file)) ? [file, readFileSync(join(cwd, file), "utf8")] : [file],
  );
  const ask = (own) => {
    const key = JSON.stringify([own, cwd, state]);
    if (!answers.has(key)) {
      starts++;
      // Its own clock: a call that never returns names itself instead of standing there.
      const options = { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] };
      answers.set(key, execFileSync("pnpm", own, { ...options, timeout: 180_000 }));
    }
    return answers.get(key);
  };
  const from = args.indexOf("list");
  const filters = args.slice(0, from).filter((arg) => arg !== "--filter");
  const rest = args.slice(from);
  // One that takes something out again depends on the others.
  if (filters.length < 2 || filters.some((filter) => filter.startsWith("!"))) return ask(args);
  const chosen = new Set(
    filters.flatMap((one) => JSON.parse(ask(["--filter", one, ...rest])).map((p) => p.name)),
  );
  return JSON.stringify(JSON.parse(ask(rest)).filter((project) => chosen.has(project.name)));
}
const planCI = (options) => planOf({ ...options, pnpm });

/** A suite prints nothing until it ends, so a slow run says every half minute that it is alive. */
const started = Date.now();
let said = started;
let tests = 0;
function sayIfSlow() {
  tests++;
  if (Date.now() - said < 30_000) return;
  said = Date.now();
  const seconds = Math.round((said - started) / 1000);
  process.stderr.write(`ci-plan: test ${tests} after ${seconds} s, ${starts} starts of pnpm\n`);
}

const name = (short) => `@prismshadow/penguin-${short}`;
/**
 * The fixture's pnpm-lock.yaml, in the shape pnpm 11 writes: core resolves left-pad, the server
 * resolves express (which depends on tiny) and links core, the desktop resolves electron, the
 * landing resolves marked, a plugin resolves koffi, and the root's toolchain is vitest.
 */
const LOCKFILE = `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false

importers:

  .:
    devDependencies:
      vitest:
        specifier: ^4.0.0
        version: 4.0.0

  packages/core:
    dependencies:
      left-pad:
        specifier: ^1.0.0
        version: 1.0.0

  packages/cli:
    devDependencies:
      esbuild:
        specifier: ^0.25.0
        version: 0.25.0

  packages/desktop:
    devDependencies:
      electron:
        specifier: ^40.0.0
        version: 40.0.0

  packages/landing:
    devDependencies:
      marked:
        specifier: ^9.0.0
        version: 9.0.0

  packages/server:
    dependencies:
      '@prismshadow/penguin-core':
        specifier: workspace:*
        version: file:packages/core
      express:
        specifier: ^5.0.0
        version: 5.0.0

  plugins/sandbox-example:
    dependencies:
      koffi:
        specifier: ^3.0.0
        version: 3.1.6

packages:

  electron@40.0.0:
    resolution: {integrity: sha512-electron}

  esbuild@0.25.0:
    resolution: {integrity: sha512-esbuild}

  express@5.0.0:
    resolution: {integrity: sha512-express}

  koffi@3.1.6:
    resolution: {integrity: sha512-koffi}

  left-pad@1.0.0:
    resolution: {integrity: sha512-left-pad}

  marked@9.0.0:
    resolution: {integrity: sha512-marked}

  tiny@1.0.0:
    resolution: {integrity: sha512-tiny}

  vitest@4.0.0:
    resolution: {integrity: sha512-vitest}

snapshots:

  '@prismshadow/penguin-core@file:packages/core':
    dependencies:
      left-pad: 1.0.0

  electron@40.0.0: {}

  esbuild@0.25.0: {}

  express@5.0.0:
    dependencies:
      tiny: 1.0.0

  koffi@3.1.6: {}

  left-pad@1.0.0: {}

  marked@9.0.0: {}

  tiny@1.0.0: {}

  vitest@4.0.0: {}
`;
/** Edits of the fixture lockfile whose change reaches every package. */
const EVERY_PACKAGE = new Map([
  [
    "the root's toolchain",
    (lock) => lock.replace("        version: 4.0.0", "        version: 4.0.1"),
  ],
  ["a setting", (lock) => lock.replace("autoInstallPeers: true", "autoInstallPeers: false")],
  ["a version only the root resolves", (lock) => lock.replace("sha512-vitest}", "sha512-v2}")],
  ["the file, into something that is not a lockfile", () => "changed\n"],
]);
const members = (matrix) => new Set(matrix.include.flatMap((shard) => shard.packages));
const names = (...shorts) => new Set(shorts.map(name));

describe("affected CI", { concurrency: false }, () => {
  let cwd;
  let base;
  let allPackages;
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const write = (file, contents) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), contents);
  };
  const addPackage = (
    short,
    dependencies = [],
    root = "packages",
    scripts = true,
    manifest = {},
  ) => {
    const packageName = root === "plugins" ? `@penguinharness/${short}` : name(short);
    write(
      `${root}/${short}/package.json`,
      JSON.stringify({
        name: packageName,
        version: "1.0.0",
        private: true,
        dependencies: Object.fromEntries(dependencies.map((dep) => [name(dep), "workspace:*"])),
        ...(scripts
          ? {
              scripts: {
                build: "node --version",
                test: "node --version",
                typecheck: "node --version",
              },
            }
          : {}),
        ...manifest,
      }),
    );
    write(`${root}/${short}/src/index.js`, "export const original = true;\n");
    return packageName;
  };
  const commit = () => {
    git("add", ".");
    git("-c", "core.hooksPath=/dev/null", "commit", "--quiet", "--no-gpg-sign", "-m", "fixture");
    return git("rev-parse", "HEAD");
  };
  const changed = (file, options = {}) => {
    write(file, "changed\n");
    commit();
    return planCI({ cwd, base, ...options });
  };
  /** The packages a job's `build` input selects, resolved by pnpm as the setup action passes it. */
  const built = (filters) =>
    new Set(
      JSON.parse(
        pnpm(
          [
            ...filters.split(",").flatMap((filter) => ["--filter", filter]),
            "list",
            "--recursive",
            "--depth",
            "-1",
            "--json",
          ],
          cwd,
        ),
      ).map((project) => project.name),
    );

  before(() => {
    cwd = realpathSync(mkdtempSync(join(tmpdir(), "penguin-ci-plan-")));
    git("init", "--quiet");
    git("config", "user.name", "CI test");
    git("config", "user.email", "ci-test@example.invalid");
    const { packageManager } = JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url)),
    );
    write("package.json", JSON.stringify({ name: "ci-fixture", private: true, packageManager }));
    write("pnpm-workspace.yaml", 'packages:\n  - "packages/*"\n  - "plugins/*"\n  - "library/*"\n');
    allPackages = new Set([
      addPackage("core"),
      addPackage("server", ["core", "session", "db"]),
      addPackage("cli", ["server"]),
      addPackage("desktop", ["cli"]),
      addPackage("ui", ["core"]),
      addPackage("web", ["ui", "server", "session", "web-plugin", "panel"]),
      addPackage("ui-gallery", ["web"]),
      addPackage("docs"),
      addPackage("landing"),
      addPackage("session", ["core"], "library", true, {
        exports: {
          ".": "./src/index.js",
          "./catalog": "./dist/catalog/index.js",
          "./web": "./src/web/index.js",
        },
      }),
      addPackage("db", ["core"], "library"),
      addPackage("terminal", ["core"], "library"),
      addPackage("workspace", [], "library"),
      addPackage("workbench", [], "library"),
      addPackage("machine", [], "library"),
      addPackage("http", [], "library"),
      addPackage("plugin", [], "library"),
      (() => {
        const pkgName = "@prismshadow/penguin-library-cli";
        write(
          "library/cli/package.json",
          JSON.stringify({ name: pkgName, scripts: { test: "echo ok" } }),
        );
        write("library/cli/src/index.js", "export const libCli = true;\n");
        return pkgName;
      })(),
      addPackage("web-plugin"),
      addPackage("kit"),
      addPackage("outer-pages"),
      addPackage("browser-extension"),
      addPackage("sandbox-example", ["core"], "plugins"),
      addPackage("catalog-only", [], "plugins", false),
      addPackage("panel", [], "plugins", true, {
        exports: {
          ".": "./src/index.js",
          "./web": "./src/web/index.js",
          "./cli": "./src/cli/index.js",
        },
      }),
      addPackage("goal", [], "plugins"),
      addPackage("agent-state-gitcl", [], "plugins"),
      addPackage("agent-state-gix", [], "plugins"),
    ]);
    // library/session carries the two halves the split is about: the web half under src/web,
    // the server half behind the root barrel and a non-web subpath export, and shared modules
    // each half reaches — one beside the other.
    write(
      "library/session/src/index.js",
      'export { shared } from "./shared.js";\nexport { manager } from "./manager.js";\nexport { tsServer } from "./ts-server.js";\n',
    );
    write("library/session/src/ts-server.ts", "export const tsServer = true;\n");
    write(
      "library/session/src/web/App.js",
      'import { shared } from "../shared.js";\nimport { dirHelper } from "../web-dir";\nexport const App = shared && dirHelper;\n',
    );
    write("library/session/src/web-dir/index.ts", "export const dirHelper = true;\n");
    write(
      "library/session/src/manager.js",
      'import { shared } from "./shared.js";\nexport const manager = shared;\n',
    );
    write("library/session/src/shared.js", "export const shared = true;\n");
    write("library/session/src/catalog/index.ts", 'export { data } from "./data.js";\n');
    write("library/session/src/catalog/data.ts", "export const data = true;\n");
    write("library/session/src/web/index.js", 'export { App } from "./App.js";\n');

    write(
      "library/session/src/web/Catalog.js",
      'import { data } from "../catalog/index.js";\nexport const Catalog = data;\n',
    );
    // plugins/panel ships three halves its manifest exports: the root barrel and the CLI's
    // inputs on the server side, the web half beside them, and a types module both halves read.
    write(
      "plugins/panel/src/index.js",
      'import { panelTypes } from "./types.js";\nexport const original = panelTypes;\n',
    );
    write("plugins/panel/src/types.js", "export const panelTypes = true;\n");
    write("plugins/panel/src/cli/index.js", "export const panelCli = true;\n");
    write(
      "plugins/panel/src/web/index.js",
      'import { panelTypes } from "../types.js";\nexport const Card = panelTypes;\n',
    );
    write("plugins/goal/hooks/run.js", "export const hook = true;\n");
    write("packages/web/index.html", "<html></html>\n");
    write("library/http/src/page-csp.ts", "export const WEB_APP_CSP = 'default-src';\n");
    write(
      "packages/web/vite.config.ts",
      'import { WEB_APP_CSP } from "../../library/http/src/page-csp";\nexport default WEB_APP_CSP;\n',
    );
    write("library/workbench/src/page-sdk.ts", "export const pageSdkFile = 'sdk';\n");
    write(
      "packages/ui-gallery/src/mock/assets.ts",
      'import { pageSdkFile } from "../../../../library/workbench/src/page-sdk";\nexport const a = pageSdkFile;\n',
    );
    write("pnpm-lock.yaml", LOCKFILE);
    base = commit();
  });

  beforeEach(() => {
    sayIfSlow();
    // This history belongs only to the disposable fixture. Every changed file is committed.
    git("reset", "--hard", "--quiet", base);
  });

  after(() => rmSync(cwd, { recursive: true, force: true }));

  for (const site of ["docs", "landing"]) {
    it(`a ${site} edit checks affected sites only, without native or packaging jobs`, () => {
      const plan = changed(`packages/${site}/src/index.js`);
      const expected = site === "docs" ? names("docs", "landing") : names("landing");
      assert.deepEqual(new Set(plan.packages), expected);
      assert.deepEqual(members(plan.linux), expected);
      assert.equal(plan.full, false);
      assert.equal(plan.tests, true);
      assert.equal(plan.typecheck, true);
      assert.equal(plan.macos_tests, false);
      assert.equal(plan.windows_tests, false);
      assert.equal(plan.runtime, false);
      assert.equal(plan.packaging, false);
      assert.equal(plan.installer, false);
      assert.equal(plan.e2e, false);
    });
  }

  for (const file of [
    "README.md",
    "README.zh.md",
    "plugins/README.md",
    "plugins/README.zh.md",
    "rfcs/PRFC-0001-fixture.md",
    "scripts/test/ci-plan.test.mjs",
    "scripts/test/check-native-glibc.test.mjs",
  ]) {
    it(`a ${file} edit selects no package job`, () => {
      const plan = changed(file);
      assert.equal(plan.full, false);
      assert.deepEqual(plan.packages, []);
      for (const matrix of [plan.linux, plan.macos, plan.windows]) {
        assert.deepEqual(matrix.include, []);
      }
      for (const job of [
        "tests",
        "macos_tests",
        "windows_tests",
        "typecheck",
        "plugins",
        "packaging",
        "runtime",
        "installer",
        "live_provider",
        "e2e",
      ]) {
        assert.equal(plan[job], false, `${job} should not run for ${file}`);
      }
    });
  }

  for (const file of ["scripts/release-npm.sh", "scripts/check-native-glibc.mjs"]) {
    it(`${file} selects npm packaging, which walks it, and no package job`, () => {
      const plan = changed(file);
      assert.equal(plan.full, false);
      assert.deepEqual(plan.packages, []);
      assert.equal(plan.packaging, true);
      for (const job of ["tests", "macos_tests", "windows_tests", "typecheck", "runtime", "e2e"]) {
        assert.equal(plan[job], false, `${job} should not run`);
      }
    });
  }

  it("README and changelog edits beside a landing edit add nothing to the landing's checks", () => {
    write("README.md", "changed\n");
    write("README.zh.md", "changed\n");
    write("changelog/unreleased/2026-10-14-fixture.md", "changed\n");
    const plan = changed("packages/landing/content/blog/fixture.zh.md");
    assert.equal(plan.full, false);
    assert.deepEqual(new Set(plan.packages), names("landing"));
    assert.deepEqual(members(plan.linux), names("landing"));
    assert.equal(plan.tests, true);
    assert.equal(plan.typecheck, true);
    for (const job of [
      "macos_tests",
      "windows_tests",
      "plugins",
      "packaging",
      "runtime",
      "installer",
      "e2e",
    ]) {
      assert.equal(plan[job], false, `${job} should not run`);
    }
  });

  it("a core edit checks transitive consumers and native behavior on every OS when asked", () => {
    const plan = changed("packages/core/src/index.js", { platforms: "all" });
    for (const consumer of [
      "core",
      "server",
      "cli",
      "desktop",
      "ui",
      "web",
      "ui-gallery",
      "landing",
    ]) {
      assert.ok(plan.packages.includes(name(consumer)), `${consumer} consumes core`);
    }
    assert.ok(plan.packages.includes("@penguinharness/sandbox-example"));
    assert.ok(!plan.packages.includes(name("docs")));
    for (const matrix of [plan.linux, plan.macos, plan.windows]) {
      for (const consumer of ["core", "server", "cli", "desktop"]) {
        assert.ok(members(matrix).has(name(consumer)), `${consumer} needs platform coverage`);
      }
    }
    // Sites are covered once on Linux; only a full run takes them to macOS and Windows.
    for (const matrix of [plan.macos, plan.windows]) {
      assert.ok(!matrix.include.some((shard) => shard.shard === "sites"));
    }
    assert.equal(plan.e2e, true);
  });

  it("a web edit checks its desktop assets and gallery consumers without testing backend code", () => {
    const plan = changed("packages/web/src/index.js");
    assert.deepEqual(new Set(plan.packages), names("web", "ui-gallery", "desktop", "landing"));
    assert.equal(plan.macos_tests, false);
    assert.equal(plan.windows_tests, false);
    assert.equal(plan.runtime, false);
    assert.equal(plan.e2e, true);
    assert.equal(plan.packaging, false);
  });

  it("a core edit tests the desktop on macOS and Windows without building the web bundle", () => {
    const plan = changed("packages/core/src/index.js", { platforms: "all" });
    for (const matrix of [plan.macos, plan.windows]) {
      const desktop = matrix.include.find((shard) => shard.packages.includes(name("desktop")));
      const selected = built(desktop.build);
      assert.ok(selected.has(name("desktop")), "the desktop's tests read its own build");
      assert.ok(selected.has(name("cli")), "and what it imports");
      assert.ok(!selected.has(name("web")), "only a packed app reads the web bundle");
      assert.ok(!selected.has(name("ui")), "nor the UI build that bundle copies");
    }
  });

  it("a server edit checks a plugin built against the server's sources, which no package.json names", () => {
    write(
      "plugins/server-reader/package.json",
      JSON.stringify({
        name: "@penguinharness/server-reader",
        version: "1.0.0",
        private: true,
        scripts: { build: "node --version", test: "node --version", typecheck: "node --version" },
      }),
    );
    write(
      "plugins/server-reader/tsconfig.json",
      '{\n  // in the server\'s program\n  "extends": "../../packages/server/tsconfig.json"\n}\n',
    );
    write("plugins/server-reader/src/index.js", "export const original = true;\n");
    const withReader = commit();
    write("packages/server/src/index.js", "changed\n");
    commit();
    const plan = planCI({ cwd, base: withReader });
    assert.ok(plan.packages.includes("@penguinharness/server-reader"));
    assert.ok(!plan.packages.includes("@penguinharness/sandbox-example"));
  });

  /** The `i/n` parts the jobs run, which must be all n of them. */
  const assertWhole = (parts) =>
    assert.deepEqual(
      parts.map((part) => part.split),
      parts.map((_, i) => `${i + 1}/${parts.length}`),
    );

  it("a server edit runs the server suite once over three Linux jobs, with coverage", () => {
    const plan = changed("packages/server/src/index.js");
    const parts = plan.linux.include.filter((shard) => shard.packages.includes(name("server")));
    assert.deepEqual(
      parts.map((shard) => [shard.shard, shard.coverage]),
      [
        ["server-1", true],
        ["server-2", true],
        ["server-3", true],
      ],
    );
    assertWhole(parts);
    for (const part of parts) assert.ok(part.tests.includes(`--shard=${part.split} --coverage`));
  });

  it("the Linux jobs share one build of what they import", () => {
    const plan = changed("packages/core/src/index.js");
    assert.equal(plan.shared, true);
    const shared = built(plan.shared_build);
    const leaves = names("web", "ui", "ui-gallery", "landing", "docs", "desktop");
    for (const shard of plan.linux.include) {
      for (const pkg of built(shard.build)) {
        assert.ok(shared.has(pkg) || leaves.has(pkg), `${shard.shard} builds ${pkg} on its own`);
      }
    }
    for (const leaf of leaves) assert.ok(!shared.has(leaf), `nobody waits for ${leaf}`);
  });

  it("nobody waits for the kit's site, whose job builds no page of the gallery", () => {
    addPackage("kit-site", ["kit", "ui-gallery"]);
    const plan = changed("packages/core/src/index.js", { full: true });
    const shared = built(plan.shared_build);
    for (const page of names("kit-site", "ui-gallery")) assert.ok(!shared.has(page), page);
    const [job] = plan.linux.include.filter((shard) => shard.packages.includes(name("kit-site")));
    assert.ok(built(job.build).has(name("kit-site")));
    assert.ok(!built(job.build).has(name("ui-gallery")));
  });

  it("one job, or a checkout without the build cache, builds for itself", () => {
    const docs = changed("packages/docs/src/index.js", { share: true });
    assert.deepEqual(
      docs.linux.include.map((shard) => shard.shard),
      ["rest"],
    );
    assert.equal(docs.shared, false);
    git("reset", "--hard", "--quiet", base);
    const old = changed("packages/core/src/index.js", { share: false });
    assert.equal(old.shared, false);
    assert.equal(old.shared_build, "");
  });

  it("a web edit runs the web suite in four parts that build what it imports, not its bundle", () => {
    const plan = changed("packages/web/src/index.js");
    const parts = plan.linux.include.filter((shard) => shard.packages.includes(name("web")));
    assert.deepEqual(
      parts.map((shard) => shard.shard),
      ["web-1", "web-2", "web-3", "web-4"],
    );
    assertWhole(parts);
    for (const part of parts) {
      assert.deepEqual(part.packages, [name("web")]);
      assert.ok(part.tests.includes(`--shard=${part.split}`));
      const selected = built(part.build);
      assert.ok(selected.has(name("server")), `${part.shard} builds what the web imports`);
      assert.ok(!selected.has(name("web")), `${part.shard} does not build the web bundle`);
      assert.ok(!selected.has(name("ui")), `${part.shard} reads the UI package from source`);
    }
    // The shard testing the gallery builds the gallery and what it imports, not the web's bundle
    // (the gallery's build reads the web's sources) nor the UI build that bundle copies.
    const gallery = plan.linux.include.find((shard) => shard.packages.includes(name("ui-gallery")));
    const selected = built(gallery.build);
    assert.ok(selected.has(name("ui-gallery")));
    assert.ok(selected.has(name("server")), "what the web's sources import is built");
    assert.ok(!selected.has(name("web")));
    assert.ok(!selected.has(name("ui")));
  });

  it("runs the gallery's layout checks in the Linux jobs that test the gallery", () => {
    const withGallery = changed("packages/web/src/index.js");
    const parts = withGallery.linux.include.filter((shard) => shard.gallery);
    assert.deepEqual(
      parts,
      withGallery.linux.include.filter((shard) => shard.packages.includes(name("ui-gallery"))),
    );
    assert.equal(parts.length, 2);
    assertWhole(parts);
    git("reset", "--hard", "--quiet", base);
    const withoutGallery = changed("packages/landing/src/index.js");
    assert.ok(!withoutGallery.linux.include.some((shard) => shard.gallery));
  });

  it("runs a suite that fills the machine by itself, after the job's other packages", () => {
    const alone = "@penguinharness/agent-development";
    const its = `pnpm --filter '${alone}' test`;
    write(
      "plugins/agent-development/package.json",
      JSON.stringify({ name: alone, scripts: { test: "echo ok" } }),
    );
    const added = commit();
    const full = planCI({ cwd, base: added, full: true, platforms: "all" });
    for (const matrix of [full.linux, full.macos, full.windows]) {
      const [job, ...others] = matrix.include.filter((entry) => entry.packages.includes(alone));
      assert.deepEqual(others, []);
      const [shared, last, ...more] = job.tests.split(" && ");
      assert.deepEqual([last, ...more], [its]);
      assert.ok(!shared.includes(alone));
      // Every other package of the job is still in the shared run.
      for (const name of job.packages.filter((name) => name !== alone))
        assert.ok(shared.includes(`'${name}'`), name);
    }
    write("plugins/agent-development/test/look.test.js", "changed\n");
    commit();
    const only = planCI({ cwd, base: added }).linux.include;
    assert.deepEqual(
      only.filter((entry) => entry.packages.includes(alone)).map((entry) => entry.tests),
      [its],
    );
  });

  it("without the web among them, ui and cli run whole in one Linux job", () => {
    const plan = changed("packages/cli/src/index.js");
    const shard = plan.linux.include.find((entry) => entry.packages.includes(name("cli")));
    assert.equal(shard.shard, "ui-cli");
    assert.ok(!shard.tests.includes("--shard"));
    assert.equal(
      plan.linux.include.filter((entry) => entry.packages.includes(name("cli"))).length,
      1,
    );
    for (const matrix of [plan.linux, plan.macos, plan.windows]) {
      assert.ok(!matrix.include.some((entry) => entry.shard.startsWith("server")));
    }
  });

  it("server test jobs build the CLI without also running its test suite", () => {
    const plan = changed("packages/server/src/index.js", { platforms: "all" });
    for (const matrix of [plan.linux, plan.macos, plan.windows]) {
      const jobs = matrix.include.filter((entry) => entry.packages.includes(name("server")));
      assert.ok(jobs.length > 0);
      for (const job of jobs) {
        assert.ok(built(job.build).has(name("cli")), `${job.shard} builds the CLI it invokes`);
        assert.ok(!job.packages.includes(name("cli")));
        assert.ok(!job.tests.includes(`'${name("cli")}'`));
      }
      assert.ok(matrix.include.some((entry) => entry.packages.includes(name("cli"))));
    }
  });

  it("typecheck builds what the checked packages import, never a site bundle or the UI build", () => {
    const plan = changed("packages/web/src/index.js");
    const selected = built(plan.typecheck_build);
    for (const dependency of ["core", "server", "cli"]) {
      assert.ok(selected.has(name(dependency)), `${dependency} is imported by a checked package`);
    }
    for (const leaf of ["web", "ui-gallery", "docs", "landing", "desktop", "ui"]) {
      assert.ok(!selected.has(name(leaf)), `${leaf} is never built for a typecheck`);
    }
  });

  it("typecheck builds the server first for a plugin built against the server's sources", () => {
    write(
      "plugins/server-reader/package.json",
      JSON.stringify({
        name: "@penguinharness/server-reader",
        version: "1.0.0",
        private: true,
        scripts: { build: "node --version", test: "node --version", typecheck: "node --version" },
      }),
    );
    write(
      "plugins/server-reader/tsconfig.json",
      '{\n  // in the server\'s program\n  "extends": "../../packages/server/tsconfig.json"\n}\n',
    );
    write("plugins/server-reader/src/index.js", "export const original = true;\n");
    const withReader = commit();
    // Only the plugin changes: the server is checked beside it, but nothing it depends on, nor
    // anything depending on it, would build the server.
    write("plugins/server-reader/src/index.js", "export const changed = true;\n");
    commit();
    const plan = planCI({ cwd, base: withReader });
    assert.ok(plan.typecheck_command.includes("'@penguinharness/server-reader'"));
    assert.ok(built(plan.typecheck_build).has(name("server")), "the server is built first");

    git("reset", "--hard", "--quiet", base);
    const withoutReader = changed("packages/core/src/index.js");
    assert.ok(!withoutReader.typecheck_build.includes(`${name("server")}...`));
  });

  it("changing the inline web boot script selects the UI suite that checks its copy", () => {
    const plan = changed("packages/web/index.html");
    assert.ok(members(plan.linux).has(name("ui")));
  });

  it("changing the docs' Plugins page selects the server suite that checks its plugin table", () => {
    const plan = changed("packages/docs/content/plugins.zh.md");
    assert.ok(members(plan.linux).has(name("server")));
  });

  it("a new consumer of an implicit dependency is checked without adding another manual edge", () => {
    addPackage("site-consumer", ["landing"]);
    const consumerBase = commit();
    write("packages/docs/src/index.js", "changed\n");
    commit();
    const plan = planCI({ cwd, base: consumerBase });
    assert.ok(members(plan.linux).has(name("site-consumer")));
  });

  it("a plugin's source change checks the plugin and the server suite, not the catalog sites", () => {
    const plan = changed("plugins/sandbox-example/src/extra.js");
    assert.equal(plan.full, false);
    assert.deepEqual(
      new Set(plan.packages),
      new Set(["@penguinharness/sandbox-example", name("server")]),
    );
    assert.equal(plan.plugins, true);
    assert.equal(plan.e2e, true);
    for (const reader of ["core", "docs", "landing", "ui-gallery"]) {
      assert.ok(!plan.packages.includes(name(reader)), `${reader} does not read plugin sources`);
    }
    assert.ok(
      members(plan.linux).has(name("server")),
      "the server runs its registry and library suites",
    );
  });

  it("a plugin's web half checks the Web App's suite without the server", () => {
    const plan = changed("plugins/panel/src/web/Card.js");
    assert.equal(plan.full, false);
    assert.deepEqual(
      new Set(plan.packages),
      new Set([
        "@penguinharness/panel",
        name("web"),
        name("ui-gallery"),
        name("desktop"),
        name("landing"),
      ]),
    );
    assert.equal(plan.plugins, true);
    assert.equal(plan.e2e, true);
    assert.ok(!plan.packages.includes(name("server")), "the server imports only the barrel");
  });

  it("a plugin's catalog metadata change checks the landing hub and the server registry", () => {
    const plan = changed("plugins/sandbox-example/README.md");
    assert.equal(plan.full, false);
    assert.deepEqual(
      new Set(plan.packages),
      new Set(["@penguinharness/sandbox-example", name("server"), name("landing")]),
    );
    assert.equal(plan.plugins, true);
    // No app behavior changed: the browser smoke does not run for a readme.
    assert.equal(plan.e2e, false);
    for (const reader of ["core", "docs", "ui-gallery"]) {
      assert.ok(!plan.packages.includes(name(reader)), `${reader} reads no plugin readmes`);
    }
  });

  it("a plugin's manifest change also rebuilds the Web App that generates its web table", () => {
    const manifest = JSON.parse(readFileSync(join(cwd, "plugins/panel/package.json"), "utf8"));
    write("plugins/panel/package.json", JSON.stringify({ ...manifest, version: "1.0.1" }));
    commit();
    const plan = planCI({ cwd, base });
    assert.ok(plan.packages.includes(name("web")));
    assert.ok(plan.packages.includes(name("landing")));
    assert.equal(plan.packaging, true, "the plugin manifest feeds what npm packs");
  });

  it("removing a plugin's web export still checks the Web App that read it", () => {
    const manifest = JSON.parse(readFileSync(join(cwd, "plugins/panel/package.json"), "utf8"));
    delete manifest.exports["./web"];
    rmSync(join(cwd, "plugins/panel/src/web/index.js"));
    write("plugins/panel/package.json", JSON.stringify(manifest));
    commit();
    const plan = planCI({ cwd, base });
    assert.ok(plan.packages.includes(name("web")), "the base manifest shipped a web half");
    assert.ok(
      plan.packages.includes(name("ui-gallery")),
      "the web side brings the gallery that reads its table",
    );
  });

  it("a file both of a plugin's halves reach runs both sides through the plain graph", () => {
    const plan = changed("plugins/panel/src/types.js");
    assert.equal(plan.full, false);
    assert.ok(plan.packages.includes(name("server")), "the server half reaches it");
    assert.ok(plan.packages.includes(name("web")), "and the web half reads it too");
  });

  it("removing a plugin's ./cli export still checks the CLI that read it", () => {
    const manifest = JSON.parse(readFileSync(join(cwd, "plugins/panel/package.json"), "utf8"));
    delete manifest.exports["./cli"];
    write("plugins/panel/package.json", JSON.stringify(manifest));
    commit();
    const plan = planCI({ cwd, base });
    assert.equal(plan.full, false);
    assert.ok(plan.packages.includes(name("cli")), "removing ./cli checks the CLI");
  });

  it("a plugin's CLI build config selects the CLI suite", () => {
    const plan = changed("plugins/panel/tsconfig.cli.json");
    assert.equal(plan.full, false);
    assert.ok(plan.packages.includes(name("cli")), "plugin CLI build config checks the CLI");
    assert.ok(plan.packages.includes(name("server")));
  });

  it("TS .js-to-.ts substitution and bare directory index lookup resolve without fallback", () => {
    const serverOnly = changed("library/session/src/ts-server.ts", { event: "pull_request" });
    assert.equal(serverOnly.full, false);
    assert.ok(serverOnly.packages.includes(name("server")));
    assert.ok(
      !serverOnly.packages.includes(name("web")),
      "ts-server.ts must resolve as server-only, not fallback both",
    );
    git("reset", "--hard", "--quiet", base);
    const webDir = changed("library/session/src/web-dir/index.ts", { event: "pull_request" });
    assert.equal(webDir.full, false);
    assert.ok(webDir.packages.includes(name("web")));
    assert.ok(
      !webDir.packages.includes(name("server")),
      "web-dir/index.ts must resolve via bare dir import as web-only",
    );
  });

  it("library files imported directly by web vite.config or ui-gallery select frontend coverage (MAJOR-2)", () => {
    const csp = changed("library/http/src/page-csp.ts", { event: "pull_request" });
    assert.equal(csp.full, false);
    assert.ok(
      csp.packages.includes(name("web")),
      "page-csp.ts is imported by packages/web/vite.config.ts",
    );
    assert.equal(csp.e2e, true, "browser-smoke runs for web CSP changes");
    git("reset", "--hard", "--quiet", base);
    const sdk = changed("library/workbench/src/page-sdk.ts", { event: "pull_request" });
    assert.equal(sdk.full, false);
    assert.ok(
      sdk.packages.includes(name("ui-gallery")),
      "page-sdk.ts is imported by packages/ui-gallery",
    );
  });

  it("a gallery-only import of an unrelated library file never suppresses Web coverage for src/web-reached files, and deleting a directly imported target keeps its importer (R5 MAJOR-2)", () => {
    // Add a gallery-only direct import into library/session, then edit library/session/src/web-dir/index.ts
    // which is reached from library/session/src/web/App.js. Web + browser-smoke must still run.
    write("library/session/src/gallery-only.ts", "export const galleryOnly = 1;\n");
    write(
      "packages/ui-gallery/src/session-extra.ts",
      'export { galleryOnly } from "../../../library/session/src/gallery-only.js";\n',
    );
    commit();
    const galleryBase = git("rev-parse", "HEAD");
    write("library/session/src/web-dir/index.ts", "export const webDir = 2;\n");
    commit();
    const webPlan = planCI({ cwd, base: galleryBase, event: "pull_request" });
    assert.equal(webPlan.full, false);
    assert.ok(
      webPlan.packages.includes(name("web")),
      "src/web-dir/index.ts is reached from src/web/App.js so Web must still run",
    );
    assert.equal(webPlan.e2e, true, "browser-smoke must still run for Web-reached library files");

    // Editing the gallery-only file itself selects ui-gallery without forcing Web or server.
    git("reset", "--hard", "--quiet", galleryBase);
    write("library/session/src/gallery-only.ts", "export const galleryOnly = 2;\n");
    commit();
    const galleryOnlyPlan = planCI({ cwd, base: galleryBase, event: "pull_request" });
    assert.equal(galleryOnlyPlan.full, false);
    assert.ok(galleryOnlyPlan.packages.includes(name("ui-gallery")));
    assert.ok(!galleryOnlyPlan.packages.includes(name("web")));

    // R6 MAJOR-1: even if a directory index exists in HEAD, deleting the base file target keeps its importer.
    git("reset", "--hard", "--quiet", base);
    write("library/workbench/src/page-sdk/index.ts", "export const fallback = 1;\n");
    commit();
    const withBoth = git("rev-parse", "HEAD");
    rmSync(join(cwd, "library/workbench/src/page-sdk.ts"));
    commit();
    const shadowedDelete = planCI({ cwd, base: withBoth, event: "pull_request" });
    assert.equal(shadowedDelete.full, false);
    assert.ok(
      shadowedDelete.packages.includes(name("ui-gallery")),
      "HEAD directory match must not hide deleted base file target",
    );

    // R6 MAJOR-2: cross-library subpath import from another library's src/web keeps Web + E2E coverage.
    git("reset", "--hard", "--quiet", base);
    write("library/session/src/limits.ts", "export const LIMIT = 1;\n");
    const sessPkg = JSON.parse(readFileSync(join(cwd, "library/session/package.json"), "utf8"));
    sessPkg.exports = { ...(sessPkg.exports ?? {}), "./limits": "./dist/limits.js" };
    write("library/session/package.json", JSON.stringify(sessPkg));
    write(
      "library/http/src/web/limits-view.tsx",
      `export { LIMIT } from "${name("session")}/limits";\n`,
    );
    commit();
    const crossBase = git("rev-parse", "HEAD");
    write("library/session/src/limits.ts", "export const LIMIT = 2;\n");
    commit();
    const crossPlan = planCI({ cwd, base: crossBase, event: "pull_request" });
    assert.equal(crossPlan.full, false);
    assert.ok(crossPlan.packages.includes(name("web")), "cross-library web import must select Web");
    assert.equal(crossPlan.e2e, true, "cross-library web import must keep browser-smoke");

    // R7 MAJOR-1: library file reached by Web transitively via a server browser-safe subpath
    // re-export (e.g. packages/web -> @prismshadow/penguin-server/ticket-id -> library/organization/src/ticket-id.ts)
    // must select Web, ui-gallery, and browser-smoke.
    git("reset", "--hard", "--quiet", base);
    write("library/session/src/ticket-id.ts", "export const parseTicketId = (s: string) => s;\n");
    const sessPkg2 = JSON.parse(readFileSync(join(cwd, "library/session/package.json"), "utf8"));
    sessPkg2.exports = { ...(sessPkg2.exports ?? {}), "./ticket-id": "./dist/ticket-id.js" };
    write("library/session/package.json", JSON.stringify(sessPkg2));
    write(
      "packages/server/tsup.config.ts",
      `export default { entry: { index: "src/index.ts", "ticket-id": "src/organization/ticket-id.ts" } };\n`,
    );
    write(
      "packages/server/src/organization/ticket-id.ts",
      `export { parseTicketId } from "${name("session")}/ticket-id";\n`,
    );
    const srvPkg = JSON.parse(readFileSync(join(cwd, "packages/server/package.json"), "utf8"));
    srvPkg.exports = { ...(srvPkg.exports ?? {}), "./ticket-id": "./dist/ticket-id.js" };
    write("packages/server/package.json", JSON.stringify(srvPkg));
    write(
      "packages/web/src/ticket-bridge.ts",
      `export { parseTicketId } from "${name("server")}/ticket-id";\n`,
    );
    commit();
    const bridgeBase = git("rev-parse", "HEAD");
    write(
      "library/session/src/ticket-id.ts",
      "export const parseTicketId = (s: string) => s.trim();\n",
    );
    commit();
    const bridgePlan = planCI({ cwd, base: bridgeBase, event: "pull_request" });
    assert.equal(bridgePlan.full, false);
    assert.ok(
      bridgePlan.packages.includes(name("web")),
      "transitive server subpath re-export must select Web",
    );
    assert.ok(
      bridgePlan.packages.includes(name("ui-gallery")),
      "transitive server subpath re-export must select ui-gallery",
    );
    assert.equal(
      bridgePlan.e2e,
      true,
      "transitive server subpath re-export must run browser-smoke",
    );
    // R9 MAJOR-1: prove base-only tsup mapping and base bridge contents work WITHOUT relying on
    // package.json dependents (packages/docs and library/workspace have zero web dependents).
    git("reset", "--hard", "--quiet", base);
    write("library/workspace/src/ticket-id.ts", "export const parseTicketId = (s: string) => s;\n");
    const wsPkg = JSON.parse(readFileSync(join(cwd, "library/workspace/package.json"), "utf8"));
    wsPkg.exports = { ...(wsPkg.exports ?? {}), "./ticket-id": "./dist/ticket-id.js" };
    write("library/workspace/package.json", JSON.stringify(wsPkg));
    write(
      "packages/docs/tsup.config.ts",
      `export default { entry: { index: "src/index.ts", "ticket-id": "src/organization/ticket-id.ts" } };\n`,
    );
    write(
      "packages/docs/src/organization/ticket-id.ts",
      `export { parseTicketId } from "${name("workspace")}/ticket-id";\n`,
    );
    const docsPkg = JSON.parse(readFileSync(join(cwd, "packages/docs/package.json"), "utf8"));
    docsPkg.exports = { ...(docsPkg.exports ?? {}), "./ticket-id": "./dist/ticket-id.js" };
    write("packages/docs/package.json", JSON.stringify(docsPkg));
    write(
      "packages/web/src/docs-ticket-bridge.ts",
      `export { parseTicketId } from "${name("docs")}/ticket-id";\n`,
    );
    commit();
    const docsBridgeBase = git("rev-parse", "HEAD");

    // Control: editing packages/docs alone does NOT select Web via package.json dependents.
    write(
      "packages/docs/src/organization/ticket-id.ts",
      "export const parseTicketId = (s: string) => s;\n",
    );
    commit();
    const controlDocsPlan = planCI({ cwd, base: docsBridgeBase, event: "pull_request" });
    assert.equal(controlDocsPlan.packages.includes(name("web")), false);

    // Case A (base-only tsup mapping): removing the tsup entry on HEAD while editing the library leaf
    // must still select Web + ui-gallery + browser-smoke via the base tsup.config.ts mapping.
    git("reset", "--hard", "--quiet", docsBridgeBase);
    write("packages/docs/tsup.config.ts", `export default { entry: { index: "src/index.ts" } };\n`);
    write(
      "library/workspace/src/ticket-id.ts",
      "export const parseTicketId = (s: string) => s.trim();\n",
    );
    commit();
    const removedTsupEntryPlan = planCI({ cwd, base: docsBridgeBase, event: "pull_request" });
    assert.equal(removedTsupEntryPlan.full, false);
    assert.ok(
      removedTsupEntryPlan.packages.includes(name("web")),
      "base-only tsup mapping must still select Web when HEAD drops the entry",
    );
    assert.ok(
      removedTsupEntryPlan.packages.includes(name("ui-gallery")),
      "base-only tsup mapping must still select ui-gallery",
    );
    assert.equal(removedTsupEntryPlan.e2e, true, "base-only tsup mapping must run browser-smoke");

    // Case B (edited bridge): removing the re-export from the bridge on HEAD while editing the library
    // leaf must still select Web + ui-gallery + browser-smoke via base bridge contents.
    git("reset", "--hard", "--quiet", docsBridgeBase);
    write(
      "packages/docs/src/organization/ticket-id.ts",
      "export const parseTicketId = (s: string) => s;\n",
    );
    write(
      "library/workspace/src/ticket-id.ts",
      "export const parseTicketId = (s: string) => s.toUpperCase();\n",
    );
    commit();
    const editedBridgePlan = planCI({ cwd, base: docsBridgeBase, event: "pull_request" });
    assert.equal(editedBridgePlan.full, false);
    assert.ok(
      editedBridgePlan.packages.includes(name("web")),
      "edited bridge must still select Web via base bridge re-export",
    );
    assert.equal(editedBridgePlan.e2e, true, "edited bridge must still run browser-smoke");

    // Case C (deleted bridge + removed tsup entry): deleting both on HEAD while editing the library
    // leaf must still select Web + ui-gallery + browser-smoke via base tsup.config.ts + base bridge.
    git("reset", "--hard", "--quiet", docsBridgeBase);
    write("packages/docs/tsup.config.ts", `export default { entry: { index: "src/index.ts" } };\n`);
    rmSync(join(cwd, "packages/docs/src/organization/ticket-id.ts"));
    write(
      "library/workspace/src/ticket-id.ts",
      "export const parseTicketId = (s: string) => s.toLowerCase();\n",
    );
    commit();
    const deletedBridgePlan = planCI({ cwd, base: docsBridgeBase, event: "pull_request" });
    assert.equal(deletedBridgePlan.full, false);
    assert.ok(
      deletedBridgePlan.packages.includes(name("web")),
      "deleted bridge + removed tsup entry must still select Web via base tree",
    );
    assert.equal(
      deletedBridgePlan.e2e,
      true,
      "deleted bridge + removed tsup entry must run browser-smoke",
    );

    // R6 MAJOR-3: plugin workbench UI files compiled by ui-gallery must select ui-gallery.
    git("reset", "--hard", "--quiet", base);
    const wbUi = changed("plugins/catalog-only/workbenches/slides/ui/model-control.tsx", {
      event: "pull_request",
    });
    assert.equal(wbUi.full, false);
    assert.ok(wbUi.packages.includes(name("ui-gallery")), "workbench UI must select ui-gallery");

    // Deleting a directly imported target preserves the base-tree edge to its importer.
    git("reset", "--hard", "--quiet", base);
    rmSync(join(cwd, "library/workbench/src/page-sdk.ts"));
    commit();
    const deletedSdk = planCI({ cwd, base, event: "pull_request" });
    assert.equal(deletedSdk.full, false);
    assert.ok(
      deletedSdk.packages.includes(name("ui-gallery")),
      "deleting page-sdk.ts must preserve base-tree edge to ui-gallery",
    );
  });

  it("the CLI entry point writes GITHUB_OUTPUT and GITHUB_STEP_SUMMARY for each event's platforms", () => {
    write("library/workspace/src/workspace-files-service.ts", "export const x = 1;\n");
    commit();
    const scriptPath = join(dirname(fileURLToPath(import.meta.url)), "..", "ci-plan.mjs");
    const advice = "gh workflow run ci.yml --ref feature/os -f platforms=all";
    for (const [event, platforms, crossOS, says] of [
      ["push", "", false, "Linux only: pull requests and pushes to main test on Linux"],
      ["pull_request", "", false, advice],
      ["schedule", "", true, "macOS and Windows run for the affected packages"],
      ["workflow_dispatch", "all", true, "macOS and Windows run for the affected packages"],
      ["workflow_dispatch", "linux", false, "Linux only: pull requests and pushes to main"],
    ]) {
      const label = `${event}/${platforms || "default"}`;
      const out = join(tmpdir(), `penguin-ci-out-${process.pid}-${event}-${platforms}.txt`);
      const sum = join(tmpdir(), `penguin-ci-sum-${process.pid}-${event}-${platforms}.md`);
      const stdout = execFileSync(process.execPath, [scriptPath], {
        cwd,
        env: {
          ...process.env,
          CI_BASE: base,
          CI_FULL: "false",
          CI_EVENT: event,
          CI_PLATFORMS: platforms,
          GITHUB_HEAD_REF: event === "pull_request" ? "feature/os" : "",
          GITHUB_OUTPUT: out,
          GITHUB_STEP_SUMMARY: sum,
        },
        encoding: "utf8",
      });
      const output = readFileSync(out, "utf8");
      assert.ok(output.includes(`macos_tests=${crossOS}\n`), `macos_tests for ${label}`);
      assert.ok(output.includes(`windows_tests=${crossOS}\n`), `windows_tests for ${label}`);
      assert.ok(output.includes("os_sensitive=true\n"), `os_sensitive for ${label}`);
      assert.ok(output.includes("live_provider=false\n"), `live_provider for ${label}`);
      const summary = readFileSync(sum, "utf8");
      assert.ok(summary.includes(says), `${label}: ${summary}`);
      // Only a pull request is told how to run the other platforms before it merges.
      assert.equal(summary.includes(advice), event === "pull_request", label);
      assert.equal(stdout.includes("::notice"), event === "pull_request", label);
      rmSync(out, { force: true });
      rmSync(sum, { force: true });
    }
  });

  it("a plugin's singular workbench/ and plural workbenches/ catalog metadata both route to catalog readers", () => {
    for (const rel of [
      "plugins/catalog-only/workbench/support/package.json",
      "plugins/catalog-only/workbenches/support/package.json",
    ]) {
      git("reset", "--hard", "--quiet", base);
      const plan = changed(rel);
      assert.equal(plan.full, false);
      assert.ok(plan.packages.includes(name("landing")), rel);
      assert.ok(plan.packages.includes(name("server")), rel);
    }
  });

  it("a plugin's workbenches/ catalog metadata routes to catalog readers without full CI", () => {
    const plan = changed("plugins/catalog-only/workbenches/support/package.json");
    assert.equal(plan.full, false);
    assert.ok(plan.packages.includes(name("landing")));
    assert.ok(plan.packages.includes(name("server")));
  });

  it("a plugin's ./cli inputs check the CLI's command graph without the server", () => {
    const plan = changed("plugins/panel/src/cli/run.js");
    assert.equal(plan.full, false);
    assert.deepEqual(new Set(plan.packages), new Set(["@penguinharness/panel", name("cli")]));
    assert.equal(plan.e2e, false);
  });

  it("a plugin's test/server helpers run the server suites as app input", () => {
    const plan = changed("plugins/sandbox-example/test/server/fixture.js");
    assert.equal(plan.full, false);
    assert.ok(plan.packages.includes(name("server")));
    assert.equal(plan.e2e, true, "the server's behavior is under test through the helper");
  });

  it("the web-plugin SDK's sources run the web side without reaching the server", () => {
    const plan = changed("packages/web-plugin/src/widget.js");
    assert.equal(plan.full, false);
    assert.deepEqual(
      new Set(plan.packages),
      names("web-plugin", "web", "ui-gallery", "desktop", "landing"),
    );
    assert.ok(!plan.packages.includes(name("server")), "no server-side package reads the SDK");
    assert.equal(plan.installer, false);
  });

  it("the component kit's sources run all that take them, which no package.json names", () => {
    const plan = changed("packages/kit/src/button.js");
    assert.equal(plan.full, false);
    assert.deepEqual(
      new Set(plan.packages),
      names("kit", "web", "ui-gallery", "outer-pages", "browser-extension", "desktop", "landing"),
    );
  });

  it("the goal hooks' scripts run under core and server", () => {
    const plan = changed("plugins/goal/hooks/run.js");
    assert.equal(plan.full, false);
    assert.deepEqual(
      new Set(plan.packages),
      new Set(["@penguinharness/goal", name("core"), name("server")]),
    );
    assert.equal(plan.plugins, true);
  });

  it("the desktop checks the agent-state-gix plugin it packs and runs its packed check", () => {
    const plan = changed("plugins/agent-state-gix/test/packed.mjs");
    assert.ok(plan.packages.includes(name("desktop")));
    assert.equal(plan.runtime, true, "the runtime job executes the packed-CLI check");
  });

  it("the agent-state-gix sources check the desktop, the server, and the packed check", () => {
    const plan = changed("plugins/agent-state-gix/src/git-engine.ts");
    assert.ok(plan.packages.includes(name("desktop")));
    assert.ok(plan.packages.includes(name("server")));
    assert.equal(plan.runtime, true, "the runtime job verifies the packed plugin's sources");
    assert.equal(plan.os_sensitive, true, "agent-state-gix is OS-coupled");
  });

  it("the agent-state-gix manifest checks the desktop, the server, and the packed check", () => {
    git("reset", "--hard", "--quiet", base);
    const pkg = JSON.parse(readFileSync(join(cwd, "plugins/agent-state-gix/package.json"), "utf8"));
    pkg.files = ["dist", "hooks"];
    write("plugins/agent-state-gix/package.json", JSON.stringify(pkg));
    commit();
    const plan = planCI({ cwd, base, event: "pull_request" });
    assert.equal(plan.full, false);
    assert.ok(plan.packages.includes(name("desktop")));
    assert.ok(plan.packages.includes(name("server")));
    assert.equal(plan.runtime, true, "the runtime job verifies what the manifest packs");
  });

  it("the agent-state-gitcl sources check workbench, agent-state-gix, and server", () => {
    const plan = changed("plugins/agent-state-gitcl/src/git-cli.ts");
    assert.equal(plan.full, false);
    assert.ok(plan.packages.includes("@penguinharness/agent-state-gitcl"));
    assert.ok(plan.packages.includes("@penguinharness/agent-state-gix"));
    assert.ok(plan.packages.includes(name("workbench")));
    assert.ok(plan.packages.includes(name("server")));
    assert.equal(plan.os_sensitive, true, "agent-state-gitcl is OS-coupled");
  });

  it("a library web-half change checks the web side without the server", () => {
    const plan = changed("library/session/src/web/App.js");
    assert.equal(plan.full, false);
    assert.deepEqual(
      new Set(plan.packages),
      names("session", "web", "ui-gallery", "desktop", "landing"),
    );
    assert.equal(plan.e2e, true);
    assert.ok(!plan.packages.includes(name("server")), "the server imports only the barrel");
    assert.ok(!members(plan.linux).has(name("server")));
  });

  it("a library server-half change checks the server side without the web or the browser smoke", () => {
    const plan = changed("library/session/src/manager.js");
    assert.equal(plan.full, false);
    assert.deepEqual(new Set(plan.packages), names("session", "server", "cli", "desktop"));
    assert.equal(plan.e2e, false, "the library edge alone does not run the browser smoke");
    assert.equal(plan.installer, false);
    assert.ok(!members(plan.linux).has(name("web")));
    assert.ok(!members(plan.linux).has(name("ui-gallery")));
    assert.ok(members(plan.linux).has(name("server")));
  });

  it("a library file both halves read checks both sides", () => {
    const plan = changed("library/session/src/shared.js");
    assert.equal(plan.full, false);
    assert.ok(plan.packages.includes(name("server")));
    assert.ok(plan.packages.includes(name("web")));
  });

  it("a library file behind a non-web subpath export reaches the server and the web", () => {
    const plan = changed("library/session/src/catalog/data.ts");
    assert.equal(plan.full, false);
    assert.ok(
      plan.packages.includes(name("server")),
      "the server half re-exports the ./catalog subpath",
    );
    assert.ok(plan.packages.includes(name("web")), "and the web half imports it beside it");
  });

  it("a library's root barrel and manifest check both sides", () => {
    const barrel = changed("library/session/src/index.js");
    assert.ok(barrel.packages.includes(name("server")));
    assert.ok(barrel.packages.includes(name("web")));
    git("reset", "--hard", "--quiet", base);
    const manifest = JSON.parse(readFileSync(join(cwd, "library/session/package.json"), "utf8"));
    write("library/session/package.json", JSON.stringify({ ...manifest, version: "1.0.1" }));
    commit();
    const plan = planCI({ cwd, base });
    assert.ok(plan.packages.includes(name("server")));
    assert.ok(plan.packages.includes(name("web")));
    assert.equal(plan.packaging, true, "library manifests feed what npm packs");
    assert.equal(plan.installer, false, "a library manifest stages nothing the installer bundles");
  });

  it("the library packages run in their own Linux shard", () => {
    const plan = changed("library/session/src/manager.js");
    const libraryShards = plan.linux.include.filter(
      (entry) => entry.shard === "library" || entry.shard.startsWith("library-"),
    );
    assert.ok(
      libraryShards.some((entry) => entry.packages.includes(name("session"))),
      "the changed library package runs in its own shard",
    );
    const rest = plan.linux.include.find((entry) => entry.shard === "desktop");
    assert.deepEqual(rest.packages, [name("desktop")]);
    assert.ok(
      !rest.packages.includes(name("session")),
      "the library does not ride the desktop's shard",
    );
  });

  it("the shard testing the sandbox plugins may not skip their suites", () => {
    const plan = changed("packages/core/src/index.js");
    const shard = plan.linux.include.find((entry) =>
      entry.packages.includes("@penguinharness/sandbox-example"),
    );
    assert.equal(shard.shard, "rest");
    assert.equal(shard.must_run, "sandbox-bwrap,sandbox-dsh,browser-automation");
  });

  it("checks every package's types at once, after the tables two of them would write", () => {
    const tables = `pnpm --filter '${name("web")}' gen:ifaces --tests && `;
    const withWeb = changed("packages/web/src/index.js").typecheck_command;
    assert.ok(withWeb.startsWith(`${tables}pnpm --no-sort --filter `), withWeb);
    assert.ok(withWeb.endsWith(" typecheck"));
    git("reset", "--hard", "--quiet", base);
    const without = changed("packages/landing/src/index.js").typecheck_command;
    assert.ok(without.startsWith("pnpm --no-sort --filter "), without);
  });

  it("writes the kit's declarations first when two checks beside the web's would write them", () => {
    write("packages/outer-pages/src/index.js", "changed\n");
    const both = changed("packages/browser-extension/src/index.js").typecheck_command;
    assert.match(
      both,
      /^node packages\/web\/scripts\/gen-kit-types\.mjs && pnpm --no-sort --filter /,
    );
    git("reset", "--hard", "--quiet", base);
    const one = changed("packages/browser-extension/src/index.js").typecheck_command;
    assert.ok(one.startsWith("pnpm --no-sort --filter "), one);
  });

  it("the job testing browser-automation gets the Chromium its page scripts run in", () => {
    const without = changed("packages/core/src/index.js").linux.include;
    assert.ok(!without.find((entry) => entry.shard === "rest").chromium);
    git("reset", "--hard", "--quiet", base);
    addPackage("browser-automation", ["core"], "plugins");
    const { include } = changed("packages/core/src/index.js").linux;
    const jobs = include.filter((entry) =>
      entry.packages.includes("@penguinharness/browser-automation"),
    );
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].chromium, true);
    assert.ok(jobs[0].must_run.split(",").includes("browser-automation"));
    assert.ok(include.filter((entry) => entry.gallery).every((entry) => entry.chromium));
  });

  it("a library web-half change keeps the gallery's layout checks beside the library shard", () => {
    const plan = changed("library/session/src/web/App.js");
    const gallery = plan.linux.include.find((entry) => entry.packages.includes(name("ui-gallery")));
    assert.equal(gallery.gallery, true, "its layout checks run with it");
    const libraryShards = plan.linux.include.filter(
      (entry) => entry.shard === "library" || entry.shard.startsWith("library-"),
    );
    assert.ok(libraryShards.some((entry) => entry.packages.includes(name("session"))));
    assert.ok(!gallery.packages.includes(name("session")));
  });

  it("a rename between existing packages checks both the old and new owners", () => {
    renameSync(join(cwd, "packages/landing/src/index.js"), join(cwd, "packages/docs/src/moved.js"));
    commit();
    assert.deepEqual(new Set(planCI({ cwd, base }).packages), names("landing", "docs"));
  });

  it("a deleted source file still selects the package that owned it", () => {
    rmSync(join(cwd, "packages/landing/src/index.js"));
    commit();
    const plan = planCI({ cwd, base });
    assert.equal(plan.full, false);
    assert.deepEqual(new Set(plan.packages), names("landing"));
  });

  for (const operation of ["delete", "move"]) {
    it(`a whole-package ${operation} cannot silently lose its old consumers`, () => {
      if (operation === "delete") rmSync(join(cwd, "packages/docs"), { recursive: true });
      else renameSync(join(cwd, "packages/docs"), join(cwd, "packages/renamed-docs"));
      commit();
      const plan = planCI({ cwd, base });
      const expected = new Set(allPackages);
      if (operation === "delete") expected.delete(name("docs"));
      assert.equal(plan.full, true);
      assert.deepEqual(new Set(plan.packages), expected);
    });
  }

  /** Commits the fixture lockfile with `edit` applied, which must change it, and plans. */
  const lockChanged = (edit) => {
    const next = edit(LOCKFILE);
    assert.notEqual(next, LOCKFILE, "the edit changes the lockfile");
    write("pnpm-lock.yaml", next);
    commit();
    return planCI({ cwd, base });
  };

  it("the installer jobs run for direct CLI changes, CLI relocks, and the install scripts alone", () => {
    const direct = changed("packages/cli/src/extra.js");
    assert.equal(direct.installer, true);
    git("reset", "--hard", "--quiet", base);
    const relock = lockChanged((lock) => lock.replace("sha512-esbuild}", "sha512-esbuild-2}"));
    assert.ok(relock.packages.includes(name("cli")));
    assert.equal(relock.installer, true, "the CLI the app ships re-resolved");
    git("reset", "--hard", "--quiet", base);
    const script = changed("packages/landing/public/install.ps1");
    assert.equal(script.installer, true);
    assert.equal(script.full, false);
    assert.deepEqual(new Set(script.packages), names("landing"));
    git("reset", "--hard", "--quiet", base);
    const version = changed("packages/core/src/internal/version.ts");
    assert.equal(version.packaging, true);
    assert.equal(version.installer, true);
  });

  it("a server edit runs the browser smoke without the installer jobs", () => {
    const plan = changed("packages/server/src/index.js");
    assert.equal(plan.installer, false, "the CLI is only a transitive consumer here");
    assert.equal(plan.e2e, true);
  });

  it("the landing download page's rules run the installer jobs", () => {
    const plan = changed("packages/landing/src/lib/download-source.ts");
    assert.equal(plan.full, false);
    assert.equal(plan.installer, true, "the installer tests read the offered sources");
    assert.equal(plan.e2e, false);
  });

  it("editing the live provider test file itself runs the live e2e without installer jobs", () => {
    const plan = changed("packages/core/test/llm.e2e.test.ts", { event: "pull_request" });
    assert.equal(plan.full, false);
    assert.equal(plan.live_provider, true);
    assert.equal(plan.installer, false);
  });

  it("the provider sources run the live e2e without the installer jobs", () => {
    const plan = changed("packages/core/src/llm/provider.js");
    assert.equal(plan.full, false);
    assert.equal(plan.live_provider, true, "the live provider e2e runs for its own sources");
    assert.equal(plan.installer, false, "the installer tests nothing about the providers");
  });

  it("a packages/core dependency relock runs the live provider check while unrelated relocks do not", () => {
    git("reset", "--hard", "--quiet", base);
    const corePkg = JSON.parse(readFileSync(join(cwd, "packages/core/package.json"), "utf8"));
    corePkg.dependencies = { ...(corePkg.dependencies ?? {}), openai: "^4.0.0" };
    write("packages/core/package.json", JSON.stringify(corePkg));
    commit();
    const corePlan = planCI({ cwd, base, event: "pull_request" });
    assert.equal(corePlan.live_provider, true, "core manifest/dep change must run live_provider");

    git("reset", "--hard", "--quiet", base);
    write("pnpm-lock.yaml", LOCKFILE.replaceAll("1.0.0", "1.0.1"));
    commit();
    const coreLockPlan = planCI({ cwd, base, event: "pull_request" });
    assert.equal(coreLockPlan.live_provider, true, "core lockfile relock must run live_provider");

    git("reset", "--hard", "--quiet", base);
    write("pnpm-lock.yaml", LOCKFILE.replaceAll("0.25.0", "0.25.1"));
    commit();
    const unrelatedPlan = planCI({ cwd, base, event: "pull_request" });
    assert.equal(unrelatedPlan.live_provider, false, "unrelated relock must not run live_provider");
  });

  it("a packaging input alone skips the installer jobs and is not OS-sensitive", () => {
    const manifest = JSON.parse(readFileSync(join(cwd, "library/session/package.json"), "utf8"));
    write("library/session/package.json", JSON.stringify({ ...manifest, version: "1.0.1" }));
    commit();
    const plan = planCI({ cwd, base });
    assert.equal(plan.packaging, true, "the manifest feeds what npm packs");
    assert.equal(plan.installer, false, "packaging alone stages nothing the installer bundles");
    const pullRequest = planCI({ cwd, base, event: "pull_request" });
    assert.equal(pullRequest.os_sensitive, false);
  });

  it("a lockfile change inside one package's own entry checks that package, not the workspace", () => {
    // The landing starts to depend on a version the lockfile already holds: its entry alone moves.
    const plan = lockChanged((lock) =>
      lock.replace(
        "        version: 9.0.0\n",
        "        version: 9.0.0\n      tiny:\n        specifier: ^1.0.0\n        version: 1.0.0\n",
      ),
    );
    assert.equal(plan.full, false);
    assert.deepEqual(new Set(plan.packages), names("landing"));
    assert.equal(plan.macos_tests, false);
    assert.equal(plan.windows_tests, false);
    assert.equal(plan.runtime, false);
    assert.equal(plan.installer, true, "the lockfile decides what the installer bundles");
    assert.equal(plan.packaging, true, "the npm path builds with what the lockfile resolves");
  });

  it("a version the desktop resolves packs the desktop app too", () => {
    const plan = lockChanged((lock) => lock.replace("sha512-electron}", "sha512-electron-2}"));
    assert.equal(plan.full, false);
    assert.ok(plan.packages.includes(name("desktop")));
    assert.equal(plan.runtime, true);
  });

  it("a changed version checks exactly the packages that resolve it, and their dependents", () => {
    // tiny's tarball changes: the server reaches it through express; core and the landing do not.
    const plan = lockChanged((lock) => lock.replace("sha512-tiny}", "sha512-tiny-republished}"));
    assert.equal(plan.full, false);
    assert.ok(plan.packages.includes(name("server")));
    assert.ok(plan.packages.includes(name("cli")), "the server's dependents are checked too");
    assert.ok(!plan.packages.includes(name("core")), "core resolves nothing that changed");
    assert.ok(!members(plan.linux).has(name("core")));
  });

  it("a version only a plugin resolves checks the plugin and the server suite", () => {
    const plan = lockChanged((lock) => lock.replace("sha512-koffi}", "sha512-koffi-republished}"));
    assert.equal(plan.full, false);
    assert.deepEqual(
      new Set(plan.packages),
      new Set(["@penguinharness/sandbox-example", name("server")]),
    );
    assert.ok(!plan.packages.includes(name("core")));
    assert.ok(!plan.packages.includes(name("landing")));
    assert.ok(!plan.packages.includes(name("docs")));
  });

  it("a lockfile change to the root's toolchain validates the whole workspace", () => {
    const plan = lockChanged(EVERY_PACKAGE.get("the root's toolchain"));
    assert.equal(plan.full, true);
    assert.deepEqual(new Set(plan.packages), allPackages);
  });

  for (const file of [
    "tsconfig.base.json",
    "scripts/new-build-input.mjs",
    "unknown-root-input.txt",
  ]) {
    it(`a changed ${file} validates the whole workspace`, () => {
      const plan = changed(file);
      assert.equal(plan.full, true);
      assert.deepEqual(new Set(plan.packages), allPackages);
      assert.equal(plan.packaging, true);
      assert.equal(plan.runtime, true);
    });
  }

  for (const comparison of [undefined, "refs/heads/does-not-exist"]) {
    it(`${comparison === undefined ? "an absent" : "an unusable"} comparison base validates all packages`, () => {
      const plan = planCI({ cwd, base: comparison });
      assert.equal(plan.full, true);
      assert.deepEqual(new Set(plan.packages), allPackages);
    });
  }

  for (const onlyChangelog of [false, true]) {
    it(`${onlyChangelog ? "changelog-only changes" : "an unchanged tree"} need no package jobs`, () => {
      const plan = onlyChangelog
        ? changed("changelog/unreleased/2026-10-14-fixture.md")
        : planCI({ cwd, base });
      assert.equal(plan.full, false);
      assert.deepEqual(plan.packages, []);
      for (const job of [
        "tests",
        "macos_tests",
        "windows_tests",
        "typecheck",
        "plugins",
        "packaging",
        "runtime",
        "installer",
        "live_provider",
        "e2e",
      ]) {
        assert.equal(plan[job], false, `${job} should not run`);
      }
    });
  }

  it("a newly added package gets tests without being named in the planner", () => {
    const added = addPackage("future-package");
    commit();
    const plan = planCI({ cwd, base });
    assert.equal(plan.full, false);
    assert.deepEqual(new Set(plan.packages), new Set([added]));
    assert.ok(members(plan.linux).has(added));
  });

  it("full validation checks every package including additions on every OS and enables release gates", () => {
    write("README.md", "changed\n");
    const added = addPackage("future-package");
    commit();
    const plan = planCI({ cwd, base: git("rev-parse", "HEAD"), full: true, platforms: "all" });
    const expected = new Set([...allPackages, added]);
    assert.deepEqual(new Set(plan.packages), expected);
    expected.delete("@penguinharness/catalog-only");
    for (const matrix of [plan.linux, plan.macos, plan.windows]) {
      assert.deepEqual(members(matrix), expected);
    }
    for (const [matrix, siteShards] of [
      [plan.macos, ["sites"]],
      [plan.windows, ["sites-1", "sites-2"]],
    ]) {
      const sites = matrix.include.filter((shard) => shard.shard.startsWith("sites"));
      assert.deepEqual(
        sites.map((shard) => shard.shard),
        siteShards,
      );
      for (const shard of sites) {
        assert.deepEqual(
          new Set(shard.packages),
          names("ui", "web", "ui-gallery", "docs", "landing"),
        );
      }
      const rest = matrix.include.find((shard) => shard.shard === "rest");
      assert.ok(
        !rest.packages.some((pkg) => sites[0].packages.includes(pkg)),
        "each site runs once",
      );
    }
    // Every Windows server shard names the same count, and the shards are exactly 1..count.
    const serverShards = plan.windows.include
      .filter((shard) => shard.shard.startsWith("server-"))
      .map((shard) => /--shard=(\d+)\/(\d+)/.exec(shard.tests).slice(1).map(Number));
    const count = serverShards[0][1];
    assert.ok(count > 1);
    assert.deepEqual(
      serverShards,
      Array.from({ length: count }, (_, i) => [i + 1, count]),
    );
    for (const job of [
      "tests",
      "macos_tests",
      "windows_tests",
      "typecheck",
      "plugins",
      "packaging",
      "runtime",
      "installer",
      "windows_installer",
      "live_provider",
      "e2e",
    ]) {
      assert.equal(plan[job], true, `${job} is required before release`);
    }
    assert.deepEqual(
      plan.runtime_matrix.include.map((leg) => leg.os),
      ["ubuntu-latest", "macos-latest", "windows-latest"],
    );
  });

  describe("macOS and Windows per event", () => {
    /** Every job a plan sends to a macOS or Windows runner. */
    const crossOSJobs = (plan) => [
      ...plan.macos.include.map((shard) => `test-macos (${shard.shard})`),
      ...plan.windows.include.map((shard) => `test-windows (${shard.shard})`),
      ...(plan.windows_installer ? ["installer-windows"] : []),
      ...(plan.runtime
        ? plan.runtime_matrix.include
            .filter((leg) => leg.os !== "ubuntu-latest")
            .map((leg) => `runtime (${leg.os})`)
        : []),
    ];

    it("a pull request or a push runs no macOS or Windows job, even for OS-sensitive input", () => {
      for (const event of ["pull_request", "push"]) {
        for (const file of [
          "packages/core/src/index.js",
          "packages/cli/src/index.js",
          "packages/desktop/src/index.js",
          "library/terminal/src/pty.js",
        ]) {
          git("reset", "--hard", "--quiet", base);
          const plan = changed(file, { event });
          assert.equal(plan.platforms, "linux");
          assert.equal(plan.os_sensitive, true, `${file} is OS-sensitive`);
          assert.deepEqual(crossOSJobs(plan), [], `${event}: ${file}`);
          assert.equal(plan.macos_tests, false);
          assert.equal(plan.windows_tests, false);
          assert.ok(plan.linux.include.length > 0, "Linux still tests the change");
        }
        // The Linux installer job and the Linux runtime build still run for their inputs.
        git("reset", "--hard", "--quiet", base);
        assert.equal(changed("packages/cli/src/index.js", { event }).installer, true);
        git("reset", "--hard", "--quiet", base);
        const desktop = changed("packages/desktop/src/index.js", { event });
        assert.equal(desktop.runtime, true);
        assert.deepEqual(
          desktop.runtime_matrix.include.map((leg) => leg.os),
          ["ubuntu-latest"],
        );
      }
    });

    it("full validation on a pull request or a push stays on Linux unless the run asks for every platform", () => {
      for (const event of ["pull_request", "push"]) {
        const linuxOnly = planCI({ cwd, base, event, full: true });
        assert.equal(linuxOnly.full, true);
        assert.equal(linuxOnly.installer, true);
        assert.deepEqual(crossOSJobs(linuxOnly), []);
        const every = planCI({ cwd, base, event, full: true, platforms: "all" });
        assert.equal(every.macos_tests, true);
        assert.equal(every.windows_tests, true);
        assert.equal(every.windows_installer, true);
      }
    });

    it("the nightly schedule and a run that asks for every platform run macOS and Windows", () => {
      // schedule: the nightly workflow; workflow_dispatch: a maintainer's manual run on a branch;
      // pull_request: the ci:full label; push: the release's validation at its tag.
      for (const request of [
        { event: "schedule" },
        { event: "schedule", platforms: "all" },
        { event: "workflow_dispatch", platforms: "all" },
        { event: "pull_request", platforms: "all" },
        { event: "push", platforms: "all" },
      ]) {
        git("reset", "--hard", "--quiet", base);
        const plan = changed("packages/cli/src/index.js", request);
        const label = JSON.stringify(request);
        assert.equal(plan.platforms, "all", label);
        assert.equal(plan.macos_tests, true, label);
        assert.equal(plan.windows_tests, true, label);
        assert.equal(plan.windows_installer, true, label);
        assert.ok(members(plan.macos).has(name("cli")), label);
        assert.ok(members(plan.windows).has(name("cli")), label);
        assert.deepEqual(
          plan.runtime_matrix.include.map((leg) => leg.os),
          ["ubuntu-latest", "macos-latest", "windows-latest"],
        );
      }
    });

    it("an explicit linux keeps even the schedule on Linux, and an unknown value fails the plan", () => {
      const scheduled = changed("packages/cli/src/index.js", {
        event: "schedule",
        platforms: "linux",
      });
      assert.deepEqual(crossOSJobs(scheduled), []);
      assert.equal(scheduled.installer, true);
      assert.throws(
        () => planCI({ cwd, base, event: "schedule", platforms: "macos" }),
        /Unknown CI platforms: macos/,
      );
    });

    it("a pull request for the web or the sites is not OS-sensitive", () => {
      const web = changed("packages/web/src/index.js", { event: "pull_request" });
      assert.equal(web.os_sensitive, false);
      assert.equal(web.tests, true);
      git("reset", "--hard", "--quiet", base);
      const docs = changed("packages/docs/src/index.js", { event: "pull_request" });
      assert.equal(docs.os_sensitive, false);
    });

    it("a pull request for an OS-coupled package is OS-sensitive", () => {
      const core = changed("packages/core/src/index.js", { event: "pull_request" });
      assert.equal(core.os_sensitive, true);
      git("reset", "--hard", "--quiet", base);
      const sandbox = changed("plugins/sandbox-example/src/index.js", { event: "pull_request" });
      assert.equal(sandbox.os_sensitive, true);
    });

    it("a pull request for the server is OS-sensitive only for OS-named files", () => {
      const plain = changed("packages/server/src/session.js", { event: "pull_request" });
      assert.equal(plain.os_sensitive, false);
      git("reset", "--hard", "--quiet", base);
      const pty = changed("packages/server/src/terminal-pty.js", { event: "pull_request" });
      assert.equal(pty.os_sensitive, true);
    });

    it("a pull request for a library package is not OS-sensitive on either side", () => {
      const serverSide = changed("library/session/src/manager.js", { event: "pull_request" });
      assert.equal(serverSide.os_sensitive, false);
      git("reset", "--hard", "--quiet", base);
      const webSide = changed("library/session/src/web/App.js", { event: "pull_request" });
      assert.equal(webSide.os_sensitive, false);
    });

    it("a pull request for an OS-branched file is OS-sensitive", () => {
      const pty = changed("library/terminal/src/pty.js", { event: "pull_request" });
      assert.equal(pty.os_sensitive, true);
      git("reset", "--hard", "--quiet", base);
      // The file's name says nothing about the OS; its content branches on it.
      const files = changed("library/workspace/src/workspace-files-service.ts", {
        event: "pull_request",
      });
      assert.equal(files.os_sensitive, true);
      git("reset", "--hard", "--quiet", base);
      const migrate = changed("library/workbench/src/migrate-state.ts", {
        event: "pull_request",
      });
      assert.equal(migrate.os_sensitive, true);
      for (const rel of [
        "library/machine/src/checkout-image.ts",
        "library/machine/src/commands.ts",
        "library/cli/src/console-input.ts",
        "library/plugin/src/install.ts",
      ]) {
        git("reset", "--hard", "--quiet", base);
        const plan = changed(rel, { event: "pull_request" });
        assert.equal(plan.os_sensitive, true, rel);
      }
      // Content-based detection: adding or removing a process.platform branch is OS-sensitive
      git("reset", "--hard", "--quiet", base);
      write(
        "library/session/src/manager.js",
        'export const isWin = process.platform === "win32";\n',
      );
      commit();
      const dynamicOs = planCI({ cwd, base, event: "pull_request" });
      assert.equal(dynamicOs.os_sensitive, true);
      // Removing the sole process.platform branch from base is OS-sensitive too
      const withOsBranch = git("rev-parse", "HEAD");
      write("library/session/src/manager.js", "export const isWin = false;\n");
      commit();
      const removedOs = planCI({ cwd, base: withOsBranch, event: "pull_request" });
      assert.equal(removedOs.os_sensitive, true, "removing an OS branch is OS-sensitive too");
    });

    it("an observability server change runs the Trace cost-parity suite without a dependency cycle", () => {
      write(
        "library/trace/package.json",
        JSON.stringify({
          name: name("library-trace"),
          version: "0.0.0",
          scripts: { test: "vitest" },
        }),
      );
      write("library/trace/src/index.ts", "export const trace = true;\n");
      write(
        "library/observability/package.json",
        JSON.stringify({
          name: name("library-observability"),
          version: "0.0.0",
          dependencies: { [name("library-trace")]: "workspace:*" },
          scripts: { test: "vitest" },
        }),
      );
      write("library/observability/src/index.ts", 'export { usage } from "./usage-service.js";\n');
      write("library/observability/src/usage-service.ts", "export const usage = 1;\n");
      commit();
      const withObsBase = git("rev-parse", "HEAD");
      write("library/observability/src/usage-service.ts", "export const usage = 2;\n");
      commit();
      const plan = planCI({ cwd, base: withObsBase, event: "pull_request" });
      assert.equal(plan.full, false);
      assert.ok(
        plan.packages.includes(name("library-trace")),
        "library/observability server change must select library/trace tests",
      );
    });

    it("a workbench shared test-helper edit selects agent-state-gix via its test devDependency", () => {
      write(
        "plugins/agent-state-gix/package.json",
        JSON.stringify({
          name: "@penguinharness/agent-state-gix",
          version: "0.1.0",
          devDependencies: { [name("workbench")]: "workspace:*" },
          scripts: { test: "vitest run" },
        }),
      );
      write(
        "library/workbench/test/helpers/agent-state-repo-scenarios.ts",
        "export const scenarios = 1;\n",
      );
      commit();
      const withHelperBase = git("rev-parse", "HEAD");
      write(
        "library/workbench/test/helpers/agent-state-repo-scenarios.ts",
        "export const scenarios = 2;\n",
      );
      commit();
      const plan = planCI({ cwd, base: withHelperBase, event: "pull_request" });
      assert.equal(plan.full, false);
      assert.ok(
        plan.packages.includes("@penguinharness/agent-state-gix"),
        "editing workbench shared test helper must select plugins/agent-state-gix",
      );
    });

    it("a lockfile-only change for library/observability still selects library/trace parity tests", () => {
      write(
        "library/trace/package.json",
        JSON.stringify({
          name: name("library-trace"),
          version: "0.0.0",
          scripts: { test: "vitest" },
        }),
      );
      write("library/trace/src/index.ts", "export const trace = true;\n");
      write(
        "library/observability/package.json",
        JSON.stringify({
          name: name("library-observability"),
          version: "0.0.0",
          dependencies: { [name("library-trace")]: "workspace:*" },
          scripts: { test: "vitest" },
        }),
      );
      write("library/observability/src/index.ts", "export const obs = true;\n");
      const obsImporterLock = LOCKFILE.replace(
        "importers:\n",
        "importers:\n  library/observability:\n    dependencies:\n      left-pad:\n        specifier: ^1.0.0\n        version: 1.0.0\n",
      );
      write("pnpm-lock.yaml", obsImporterLock);
      commit();
      const lockBase = git("rev-parse", "HEAD");
      write(
        "pnpm-lock.yaml",
        obsImporterLock.replace("        version: 1.0.0\n", "        version: 1.0.1\n"),
      );
      commit();
      const plan = planCI({ cwd, base: lockBase, event: "pull_request" });
      assert.equal(plan.full, false);
      assert.ok(
        plan.packages.includes(name("library-trace")),
        "lockfile change touching library/observability must select library/trace",
      );
    });

    it("a lockfile change is OS-sensitive on a pull request", () => {
      write("pnpm-lock.yaml", LOCKFILE.replace("sha512-left-pad}", "sha512-left-pad-2}"));
      commit();
      const plan = planCI({ cwd, base, event: "pull_request" });
      assert.equal(plan.os_sensitive, true);
    });
  });
});

// The planner validates the whole workspace on the reader's `whole`, which the test above walks
// once; the reader's other reasons for it are read from the reader itself, without a workspace.
describe("lockfile changes that reach every package", () => {
  for (const [change, edit] of [...EVERY_PACKAGE].filter(([c]) => c !== "the root's toolchain")) {
    it(`a change to ${change} names no subset of packages`, () => {
      const answer = lockfileImporters(LOCKFILE, edit(LOCKFILE));
      assert.ok(answer.whole, JSON.stringify(answer));
      assert.equal(answer.importers, undefined);
    });
  }
  it("does not narrow checks for a change in an unsupported lockfile format", () => {
    for (const version of ["'10.0'", "'8.0'", "not-a-version", '"\\x"']) {
      const before = LOCKFILE.replace("'9.0'", version);
      const after = before.replace("integrity: sha512-left-pad", "integrity: sha512-left-pad-new");
      assert.notEqual(before, after, "the fixture contains the changed dependency");
      const result = lockfileImporters(before, after);
      assert.ok(result.whole, JSON.stringify(result));
      assert.equal(result.importers, undefined);
    }
  });
  it("an unchanged lockfile reaches no package", () => {
    assert.deepEqual(lockfileImporters(LOCKFILE, LOCKFILE), { importers: [] });
  });
});

describe("in a git hook", () => {
  it("the repository the hook runs for stays as it was", () => {
    const hooked = realpathSync(mkdtempSync(join(tmpdir(), "penguin-ci-plan-hook-")));
    try {
      execFileSync("git", ["init", "--quiet"], { cwd: hooked });
      const config = () => readFileSync(join(hooked, ".git", "config"), "utf8");
      const before = config();
      const env = { ...process.env, GIT_DIR: join(hooked, ".git"), GIT_WORK_TREE: hooked };
      // Set for a test's own process, and a nested run that sees it reports nothing.
      delete env.NODE_TEST_CONTEXT;
      const pattern = "--test-name-pattern=^an unchanged tree need no package jobs$";
      const run = execFileSync(process.execPath, [pattern, fileURLToPath(import.meta.url)], {
        env,
        encoding: "utf8",
      });
      assert.match(run, /pass 1\b/, "the scenario that makes the fixture ran");
      assert.equal(config(), before);
      assert.deepEqual(readdirSync(hooked), [".git"]);
      assert.equal(existsSync(join(hooked, ".git", "logs")), false, "no commit was made");
    } finally {
      rmSync(hooked, { recursive: true, force: true });
    }
  });
});
