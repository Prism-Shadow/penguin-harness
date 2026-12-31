#!/usr/bin/env node
// pnpm owns the workspace/dependency graph. This file adds CI shard placement and the
// file-based dependencies that package.json cannot describe (bundled web assets and catalogs).
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { workspaceDependencies } from "./ci-build.mjs";
import { lockfileImporters } from "./ci-lockfile.mjs";

const prefix = "@prismshadow/penguin-";
/**
 * Windows runs the server suite in this many jobs. The files are dealt out by their measured
 * Windows durations (packages/server/test/setup/weighted-shards.ts), not by vitest's path hash,
 * which left one shard carrying the heaviest files.
 */
const WINDOWS_SERVER_SHARDS = 3;
/**
 * The Linux jobs of the two longest suites, and of the gallery. They are only worth having because
 * a job no longer builds the workspace again (the plan's `shared_build`): each costs about half a
 * minute of setup beside its tests. The account runs some 20 jobs at once for every open pull
 * request together, so a run stays near that number.
 */
const LINUX_SERVER_SHARDS = 3;
const LINUX_WEB_SHARDS = 4;
const GALLERY_SHARDS = 2;
/**
 * The Linux library suite runs in its own shard, split in two halves above this many tested
 * packages — the halves mechanism the web and server suites already use.
 */
const LIBRARY_HALVES_ABOVE = 4;
const isCatalogReadme = (file) => /^(?:plugins\/)?README(?:\.zh)?\.md$/.test(file);
/**
 * Files whose name says the behavior differs per OS: a change to one is OS-sensitive even when no
 * OS-coupled package owns it.
 */
const OS_SENSITIVE_FILE = /(?:win32|darwin|macos|pty|spawn|process-lock|install\.(?:sh|ps1)$)/i;
/**
 * Files whose content branches on the OS without saying so in their name: measured the same way
 * as the OS-named ones.
 */
const OS_SENSITIVE_PATHS = new Set([
  "library/workspace/src/workspace-files-service.ts",
  "library/workbench/src/migrate-state.ts",
  "library/workbench/src/data-dirs.ts",
  "library/plugin/src/npm-requirement.ts",
  "library/machine/src/ssh-passwords.ts",
  "library/machine/src/transport/login.ts",
  "library/machine/src/checkout-image.ts",
  "library/machine/src/commands.ts",
  "library/cli/src/console-input.ts",
  "library/plugin/src/install.ts",
]);
/**
 * Content markers of OS-specific runtime branching (excluding browser-only src/web/ code):
 * a change to any non-web source containing one of these is OS-sensitive, without waiting for
 * the path to be added to a manual list.
 */
const OS_SENSITIVE_CONTENT =
  /\b(?:process\.platform|os\.platform|win32|darwin|cmd\.exe|COMSPEC|powershell|pwsh)\b|["'][^"']*\.cmd["']|["']junction["']/;
/**
 * Packages whose own sources carry OS-specific behavior (process spawning, the terminal's ptys,
 * the sandbox plugins, the packed app): a change to one is OS-sensitive, and the plan summary of
 * a Linux-only run says so, with how to run macOS and Windows on the branch before merging.
 */
const OS_COUPLED_PACKAGES = new Set([
  `${prefix}core`,
  `${prefix}cli`,
  `${prefix}desktop`,
  `${prefix}hmr`,
]);
const isOsCoupledDir = (dir) =>
  /^library\/(?:terminal|sandbox)(?:\/|$)/.test(dir) ||
  /^plugins\/(?:sandbox-[a-z]+|agent-state-(?:gix|gitcl))(?:\/|$)/.test(dir);
/**
 * Suites that keep every processor busy, with browser pages side by side. A job runs each by itself
 * after its other packages, whose tests have short time limits.
 */
const RUNS_ALONE = new Set(["@penguinharness/agent-development"]);
/**
 * Packages that read a library package's web half alone: a library change on the server side
 * skips them, and a change on the web side skips the server, which imports only the root barrel.
 */
const WEB_SIDE = new Set([`${prefix}web`, `${prefix}ui-gallery`]);
/**
 * The plugins' catalog metadata: what the landing hub reads from every plugin directory on
 * disk (packages/landing/scripts/hub) — the manifest, the readme, the icon, the Skill files and
 * the Workbench package — and what the server's registry and library suites read beside the
 * sources (the manifest and icons of every plugin, declared or not).
 */
const PLUGIN_METADATA =
  /^(?:package\.json|README(?:\.zh)?\.md|icon\.[a-z]+|skills\/|workbench(?:es)?\/|THIRD-PARTY-NOTICES\.md)/;
/** A plugin's build configuration: it changes what the server's suites load from the plugin. */
const PLUGIN_BUILD_CONFIG = /^(?:tsup\.config\.|vitest\.config\.|tsconfig)/;
/** Import specifiers of a module's text: static, type-only, dynamic, side-effect, and require. */
const IMPORT_SPECS = [
  /(?:^|[^\w$.])(?:import|export)\s*(?:type\s+)?[\s\S]*?\bfrom\s*["']([^"']+)["']/g,
  /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  /\bimport\s+["']([^"']+)["']/g,
  /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
];
const MODULE_EXTENSIONS = [
  "ts",
  "tsx",
  "mts",
  "cts",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "css",
  "scss",
  "json",
];
/**
 * Root files no package builds or tests read, each run by one CI job: a change to one selects
 * that job (the plan's flag, or null for the style job, which runs in every plan) rather than the
 * whole workspace. Every consumer is in the comment; a file that gains another one leaves here.
 */
const CI_ONLY = new Map([
  // style runs both in every run: `node --test scripts/test/ci-plan.test.mjs …` in ci.yml.
  ["scripts/test/ci-plan.test.mjs", null],
  ["scripts/test/ci-build.test.mjs", null],
  ["scripts/test/ci-gate.test.mjs", null],
  ["scripts/test/declarations.test.mjs", null],
  // style runs it in every run, over every screen and page (ci.yml, "UI rules").
  ["scripts/check-ui-rules.mjs", null],
  ["scripts/lib/kit-use.mjs", null],
  ["scripts/test/kit-use.test.mjs", null],
  ["scripts/test/table-runs.test.mjs", null],
  ["scripts/test/plugin-packs.test.mjs", null],
  // style runs it in every run too (ci.yml, "Plugin lists").
  ["scripts/check-plugin-lists.mjs", null],
  ["scripts/test/check-plugin-lists.test.mjs", null],
  // The npm job's steps: npm packaging walks `stamp` and `test-smoke`; release.yml runs the rest.
  ["scripts/release-npm.sh", "packaging"],
  // node-pty's portable Linux bindings: built (linux-pty.yml), staged and checked by npm
  // packaging, as release.yml and desktop-build.yml do. Their suites run in style.
  ["scripts/build-linux-pty.sh", "packaging"],
  ["scripts/stage-linux-pty.mjs", "packaging"],
  ["scripts/check-native-glibc.mjs", "packaging"],
  ["scripts/lib/elf.mjs", "packaging"],
  ["scripts/test/check-native-glibc.test.mjs", null],
  ["scripts/test/stage-linux-pty.test.mjs", null],
  ["scripts/test/ripgrep-payload.test.mjs", null],
  ["scripts/test/elf-fixture.mjs", null],
  // Run only by nightly.yml's report job, after the fact; its suite runs in style.
  ["scripts/nightly-report.mjs", null],
  ["scripts/test/nightly-report.test.mjs", null],
]);
/**
 * Whether a run tests on macOS and Windows beside Linux. Pull requests and pushes to main test on
 * Linux alone: the account's macOS and Windows runners are too few to hold every push, and a job
 * waiting for one held whole runs. Those two run in the nightly workflow (a `schedule` event) and
 * wherever a caller asks for them with `platforms: all` — the release's validation, a maintainer's
 * manual run on a branch, the ci:full label. An explicit `linux` keeps any run on Linux.
 */
export function crossOSRequested({ event, platforms }) {
  if (platforms === "all") return true;
  if (platforms === "linux") return false;
  if (platforms) throw new Error(`Unknown CI platforms: ${platforms} (expected all or linux)`);
  return event === "schedule";
}
const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
const command = (names, task) =>
  `pnpm ${names.map((name) => `--filter ${quote(name)}`).join(" ")} ${task}`;
const testCommands = (names, task) =>
  [
    names.filter((name) => !RUNS_ALONE.has(name)),
    ...names.filter((name) => RUNS_ALONE.has(name)).map((name) => [name]),
  ]
    .filter((group) => group.length)
    .map((group) => command(group, task));

export function planCI({
  cwd = process.cwd(),
  base,
  full = false,
  event = "push",
  platforms = "",
  share = true,
  // The tests ask for a hundred plans of one workspace and keep pnpm's answer.
  pnpm = (args, cwd) =>
    execFileSync("pnpm", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }),
} = {}) {
  const crossOS = crossOSRequested({ event, platforms });
  cwd = realpathSync(cwd);
  const run = (bin, args) =>
    execFileSync(bin, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const projects = JSON.parse(pnpm(["list", "--recursive", "--depth", "-1", "--json"], cwd)).filter(
    (project) => resolve(project.path) !== resolve(cwd),
  );
  const byName = new Map(projects.map((project) => [project.name, project]));
  const names = new Set(byName.keys());
  /** Every package's direct dependents in the workspace. */
  const importedBy = new Map(projects.map((project) => [project.name, []]));
  for (const project of projects) {
    project.dir = relative(cwd, project.path).replaceAll("\\", "/");
    const manifest = JSON.parse(readFileSync(`${project.path}/package.json`, "utf8"));
    project.scripts = manifest.scripts ?? {};
    for (const dep of workspaceDependencies(manifest, names)) {
      importedBy.get(dep).push(project.name);
    }
  }
  /**
   * `roots` and everything that depends on them, in the workspace's order: what pnpm selects for
   * `--filter ...<root>`. Walked here because a pnpm start costs about half a second, and a plan
   * asked for up to a dozen of them.
   */
  const withDependents = (roots) => {
    const found = new Set();
    const queue = [...roots];
    while (queue.length > 0) {
      const name = queue.pop();
      if (found.has(name) || !byName.has(name)) continue;
      found.add(name);
      queue.push(...importedBy.get(name));
    }
    return projects.filter((project) => found.has(project.name)).map((project) => project.name);
  };
  // Packages built against the server's sources: their tsconfig extends the server's, whose
  // paths reach its src/ (and the libraries') from source, with no package.json edge pnpm sees.
  // browser-automation's server half is one; a server change has to test it.
  const serverTsconfig = resolve(cwd, "packages/server/tsconfig.json");
  const serverSourceReaders = projects
    .filter((project) => {
      let text;
      try {
        text = readFileSync(`${project.path}/tsconfig.json`, "utf8");
      } catch {
        return false;
      }
      // JSONC: read `extends` without parsing the comments a tsconfig may hold.
      const extended = /"extends"\s*:\s*"([^"]+)"/.exec(text)?.[1];
      return extended !== undefined && resolve(project.path, extended) === serverTsconfig;
    })
    .map((project) => project.name);
  let files = [];
  let reason = full ? "Full validation requested" : "Changed packages and their dependents";
  if (!full) {
    try {
      if (!base) throw new Error("No successful comparison base");
      // No rename detection: moving a file affects both its old and new package.
      files = run("git", ["diff", "--name-only", "--no-renames", "-z", base, "HEAD"])
        .split("\0")
        .filter(Boolean);
    } catch {
      full = true;
      reason = "No usable comparison base; validating the whole workspace";
    }
  }
  const seeds = new Set();
  /** Packages selected without their dependents, along the precise reader edges below. */
  const direct = new Set();
  /** The packages a lockfile change reached: their resolved dependencies are not what they were. */
  const relocked = new Set();
  const changedOwners = new Set();
  // Whether the server takes part through the app graph — its own sources, a plugin's or a
  // build's — rather than only through a library edge. The browser smoke runs for the former:
  // it guards the web app against the server it runs against, and a library's server-side half
  // is covered by the server's own suite.
  let serverForApp = false;
  // verify-packed-cli.mjs, the runtime job's bundled-CLI check, executes agent-state-gix's own
  // test/packed script, so a change to that script needs the runtime job.
  let runtimeForPackedChecks = false;
  // Library changes on the server side: the packages built against the server's tsconfig reach
  // the libraries' sources too, so their suites run along.
  let libraryServerTouched = false;
  const add = (name) => {
    if (byName.has(name)) seeds.add(name);
  };
  const addDirect = (name) => {
    if (byName.has(name)) direct.add(name);
  };
  /** The server as a reader only: its registry and library suites read the changed file. */
  const addServerReader = () => addDirect(`${prefix}server`);
  /** The server as part of the app: its behavior changed, so the browser smoke runs too. */
  const addServerAppEdge = () => {
    addDirect(`${prefix}server`);
    serverForApp = true;
  };
  /** A package and its dependents, resolved once per package per plan. */
  const dependentsCache = new Map();
  const dependentsOf = (name) => {
    if (!dependentsCache.has(name)) {
      dependentsCache.set(name, withDependents([name]));
    }
    return dependentsCache.get(name);
  };
  /** The files of a package under `subpath`, relative to the package, with forward slashes. */
  const filesUnder = (path, subpath) => {
    if (!existsSync(path)) return [];
    return readdirSync(path, { recursive: true }).map(
      (entry) => `${subpath}/${entry.replaceAll("\\", "/")}`,
    );
  };
  const filesSet = new Set(files);
  /** The file's text at a revision, or null where it does not exist. */
  const show = (rev, file) => {
    if (!rev) return null;
    try {
      return run("git", ["show", `${rev}:${file}`]);
    } catch {
      return null;
    }
  };
  const manifestExports = (text) => {
    try {
      return JSON.parse(text).exports ?? {};
    } catch {
      return {};
    }
  };
  const baseTreeCache = new Map();
  /** Paths present under `dir` in the comparison base tree (empty when no base exists). */
  const baseTreeFiles = (dir) => {
    if (!baseTreeCache.has(dir)) {
      if (!base) {
        baseTreeCache.set(dir, new Set());
      } else {
        try {
          const out = run("git", ["ls-tree", "-r", "--name-only", base, "--", dir]);
          baseTreeCache.set(dir, new Set(out ? out.split(/\r?\n/).filter(Boolean) : []));
        } catch {
          baseTreeCache.set(dir, new Set());
        }
      }
    }
    return baseTreeCache.get(dir);
  };
  const isFile = (full) => {
    try {
      return statSync(full).isFile();
    } catch {
      return false;
    }
  };
  /**
   * Resolves a relative module specifier independently against BOTH HEAD on disk and the
   * comparison base tree, returning the union of matches so a HEAD match (e.g. a directory
   * `foo/index.ts`) never hides a deleted base target (`foo.ts`).
   */
  const resolveModuleFiles = (rootPath, relBase, ownerDir = null) => {
    const tsMapped = relBase.endsWith(".js")
      ? ["ts", "tsx", "mts", "cts"].map((e) => `${relBase.slice(0, -2)}${e}`)
      : relBase.endsWith(".jsx")
        ? [`${relBase.slice(0, -3)}tsx`]
        : relBase.endsWith(".mjs")
          ? [`${relBase.slice(0, -3)}mts`]
          : relBase.endsWith(".cjs")
            ? [`${relBase.slice(0, -3)}cts`]
            : [];
    const candidates = [
      relBase,
      ...tsMapped,
      ...MODULE_EXTENSIONS.map((e) => `${relBase}.${e}`),
      ...MODULE_EXTENSIONS.map((e) => `${relBase}/index.${e}`),
    ];
    const found = new Set();
    const onDisk = candidates.find((c) => isFile(join(rootPath, c)));
    if (onDisk) found.add(onDisk);
    if (ownerDir) {
      const atBase = baseTreeFiles(ownerDir);
      const fromBase = candidates.find((c) => atBase.has(`${ownerDir}/${c}`));
      if (fromBase) found.add(fromBase);
    }
    return [...found];
  };
  const closureCache = new Map();
  /** Files reachable from `entryFiles` through relative imports that stay inside `ownerPath`. */
  const closureFrom = (ownerPath, entryFiles, ownerDir = null) => {
    const seen = new Set();
    const queue = [...entryFiles];
    while (queue.length) {
      const file = queue.pop();
      if (seen.has(file)) continue;
      seen.add(file);
      const texts = [];
      let foundHead = false;
      try {
        texts.push(readFileSync(join(ownerPath, file), "utf8"));
        foundHead = true;
      } catch {
        // deleted in HEAD — fall back to base tree below
      }
      if (ownerDir && (!foundHead || filesSet.has(`${ownerDir}/${file}`))) {
        const atBase = show(base, `${ownerDir}/${file}`);
        if (atBase !== null) texts.push(atBase);
      }
      for (const text of texts) {
        for (const pattern of IMPORT_SPECS) {
          for (const match of text.matchAll(pattern)) {
            const spec = match[1];
            if (!spec || !spec.startsWith(".")) continue;
            const relBase = relative(ownerPath, resolve(ownerPath, dirname(file), spec)).replaceAll(
              "\\",
              "/",
            );
            if (relBase.startsWith("..")) continue;
            for (const target of resolveModuleFiles(ownerPath, relBase, ownerDir)) {
              if (!seen.has(target)) queue.push(target);
            }
          }
        }
      }
    }
    return seen;
  };
  /**
   * Library files outside `src/web/` that the Web App or UI Gallery imports directly by relative
   * path (for example `packages/web/vite.config.ts -> library/http/src/page-csp.ts` and
   * `packages/ui-gallery -> library/workbench/src/page-sdk.ts`), indexed by
   * `libDir -> Map<importerPkgName, Set<targetRelPath>>` across both HEAD and base trees.
   */
  let frontendDirectSeedsByImporter = null;
  const ensureFrontendLibraryScan = () => {
    if (frontendDirectSeedsByImporter !== null) return;
    frontendDirectSeedsByImporter = new Map();
    const addDirectSeed = (libDir, pkgName, target) => {
      if (!frontendDirectSeedsByImporter.has(libDir)) {
        frontendDirectSeedsByImporter.set(libDir, new Map());
      }
      const byImporter = frontendDirectSeedsByImporter.get(libDir);
      if (!byImporter.has(pkgName)) byImporter.set(pkgName, new Set());
      byImporter.get(pkgName).add(target);
    };
    // BFS queue of [frontendImporterPkgName, currentOwnerPkg | null, absFilePath, explicitText | null]
    // Follows both direct relative imports into library/* and transitive workspace subpath
    // re-exports (e.g. packages/web -> @prismshadow/penguin-server/ticket-id ->
    // @prismshadow/penguin-library-organization/ticket-id -> library/organization/src/ticket-id.ts).
    const queue = [];
    const seen = new Set();
    const enqueue = (pkgName, ownerPkg, absPath, explicitText = null) => {
      const key = `${pkgName}::${absPath}::${explicitText === null ? "head" : "base"}`;
      if (seen.has(key)) return;
      seen.add(key);
      queue.push([pkgName, ownerPkg, absPath, explicitText]);
    };
    const resolveSubpathSources = (targetPkg, subpath) => {
      let headManifest = {};
      try {
        headManifest = JSON.parse(readFileSync(join(targetPkg.path, "package.json"), "utf8"));
      } catch {}
      const out = new Set();
      for (const exportsMap of [
        headManifest.exports ?? {},
        manifestExports(show(base, `${targetPkg.dir}/package.json`) ?? ""),
      ]) {
        const exp = exportsMap[subpath];
        if (!exp) continue;
        for (const src of exportSources(targetPkg.path, exp, targetPkg.dir)) out.add(src);
      }
      return [...out];
    };
    const recordImports = (pkgName, currentOwner, fileDirAbs, text) => {
      if (!text) return;
      const mayHaveRelative = text.includes(".");
      const mayHaveSubpath = text.includes(prefix);
      if (!mayHaveRelative && !mayHaveSubpath) return;
      for (const pattern of IMPORT_SPECS) {
        for (const match of text.matchAll(pattern)) {
          const spec = match[1];
          if (!spec) continue;
          if (spec.startsWith(".")) {
            const resolved = relative(cwd, resolve(fileDirAbs, spec)).replaceAll("\\", "/");
            if (resolved.startsWith("library/")) {
              const parts = resolved.split("/");
              if (parts.length < 3) continue;
              const libDir = `${parts[0]}/${parts[1]}`;
              const relInside = parts.slice(2).join("/");
              for (const target of resolveModuleFiles(join(cwd, libDir), relInside, libDir)) {
                addDirectSeed(libDir, pkgName, target);
              }
            } else if (
              currentOwner &&
              !currentOwner.dir.startsWith("library/") &&
              !WEB_SIDE.has(currentOwner.name)
            ) {
              // Follow local relative imports inside a transitive workspace re-export bridge
              // (for example packages/server/src/organization/ticket-id.ts importing a sibling).
              const relInside = relative(currentOwner.path, resolve(fileDirAbs, spec)).replaceAll(
                "\\",
                "/",
              );
              if (!relInside.startsWith("..")) {
                for (const target of resolveModuleFiles(
                  currentOwner.path,
                  relInside,
                  currentOwner.dir,
                )) {
                  const fullTarget = join(currentOwner.path, target);
                  enqueue(pkgName, currentOwner, fullTarget, null);
                  if (filesSet.has(`${currentOwner.dir}/${target}`) || !isFile(fullTarget)) {
                    const atBase = show(base, `${currentOwner.dir}/${target}`);
                    if (atBase !== null) enqueue(pkgName, currentOwner, fullTarget, atBase);
                  }
                }
              }
            }
          } else if (mayHaveSubpath && spec.startsWith(prefix)) {
            const slash = spec.indexOf("/", prefix.length);
            const targetPkgName = slash >= 0 ? spec.slice(0, slash) : spec;
            const targetPkg = byName.get(targetPkgName);
            if (!targetPkg) continue;
            const subpath = slash >= 0 ? `./${spec.slice(slash + 1)}` : ".";
            if (
              subpath === "./web" ||
              subpath.startsWith("./web/") ||
              subpath === "./package.json"
            ) {
              continue;
            }
            if (targetPkg.dir.startsWith("library/")) {
              for (const src of resolveSubpathSources(targetPkg, subpath)) {
                addDirectSeed(targetPkg.dir, pkgName, src);
              }
            } else if (!WEB_SIDE.has(targetPkg.name) && subpath !== ".") {
              // Browser-safe non-root subpath of another workspace package (e.g.
              // @prismshadow/penguin-server/ticket-id or /api): follow its re-exports to
              // discover any library/* modules it pulls into the frontend.
              for (const src of resolveSubpathSources(targetPkg, subpath)) {
                const fullTarget = join(targetPkg.path, src);
                enqueue(pkgName, targetPkg, fullTarget, null);
                if (filesSet.has(`${targetPkg.dir}/${src}`) || !isFile(fullTarget)) {
                  const atBase = show(base, `${targetPkg.dir}/${src}`);
                  if (atBase !== null) enqueue(pkgName, targetPkg, fullTarget, atBase);
                }
              }
            }
          }
        }
      }
    };
    for (const pkgName of WEB_SIDE) {
      const pkg = byName.get(pkgName);
      if (!pkg) continue;
      for (const f of filesUnder(join(pkg.path, "src"), "src")) {
        enqueue(pkgName, pkg, join(pkg.path, f), null);
      }
      for (const cfg of ["vite.config.ts", "vite.config.mts", "vitest.config.ts"]) {
        const full = join(pkg.path, cfg);
        if (isFile(full)) enqueue(pkgName, pkg, full, null);
      }
      // Preserve base-tree edges when a frontend file was edited or deleted in this diff.
      for (const changedFile of files) {
        if (!changedFile.startsWith(`${pkg.dir}/`) && !changedFile.startsWith(`${pkg.dir}/vite`))
          continue;
        const atBase = show(base, changedFile);
        if (atBase !== null) {
          enqueue(pkgName, pkg, join(cwd, changedFile), atBase);
        }
      }
    }
    // Also scan every library's src/web/ half so cross-library web imports (e.g.
    // library/sandbox/src/web -> @prismshadow/penguin-library-setting/resource-limits) keep Web
    // and browser-smoke coverage on the target library file.
    for (const libPkg of projects) {
      if (!libPkg.dir.startsWith("library/")) continue;
      for (const f of filesUnder(join(libPkg.path, "src/web"), "src/web")) {
        enqueue(`${prefix}web`, libPkg, join(libPkg.path, f), null);
      }
      for (const changedFile of files) {
        if (!changedFile.startsWith(`${libPkg.dir}/src/web/`)) continue;
        const atBase = show(base, changedFile);
        if (atBase !== null) {
          enqueue(`${prefix}web`, libPkg, join(cwd, changedFile), atBase);
        }
      }
    }
    while (queue.length > 0) {
      const [pkgName, currentOwner, full, explicitText] = queue.pop();
      let text = explicitText;
      if (text === null) {
        try {
          text = readFileSync(full, "utf8");
        } catch {
          continue;
        }
      }
      recordImports(pkgName, currentOwner, dirname(full), text);
    }
  };
  const directWebSeedsByImporter = (ownerDir) => {
    ensureFrontendLibraryScan();
    return frontendDirectSeedsByImporter.get(ownerDir) ?? new Map();
  };
  const tsupEntriesCache = new Map();
  /**
   * Named build entries from `tsup.config.{ts,mts,mjs,js}` in both HEAD and base (for example
   * `"ticket-id": "src/organization/ticket-id.ts"` in `packages/server/tsup.config.ts`), mapped
   * from entry name to the set of source paths declared across both trees.
   */
  const tsupNamedEntries = (ownerPath, ownerDir) => {
    const key = ownerDir ?? ownerPath;
    if (!tsupEntriesCache.has(key)) {
      const map = new Map();
      const record = (text) => {
        if (!text) return;
        for (const match of text.matchAll(
          /(?:["']([A-Za-z0-9._/-]+)["']|([A-Za-z_$][A-Za-z0-9_$]*))\s*:\s*["'](src\/[^"']+)["']/g,
        )) {
          const entryName = match[1] ?? match[2];
          const srcPath = match[3];
          if (!entryName || !srcPath) continue;
          if (!map.has(entryName)) map.set(entryName, new Set());
          map.get(entryName).add(srcPath);
        }
      };
      for (const cfg of [
        "tsup.config.ts",
        "tsup.config.mts",
        "tsup.config.mjs",
        "tsup.config.js",
      ]) {
        try {
          record(readFileSync(join(ownerPath, cfg), "utf8"));
        } catch {}
        if (ownerDir) {
          record(show(base, `${ownerDir}/${cfg}`));
        }
      }
      tsupEntriesCache.set(key, map);
    }
    return tsupEntriesCache.get(key);
  };
  /** A manifest `exports` entry resolved to the source file it ships, when one exists. */
  const exportSources = (ownerPath, target, ownerDir = null) => {
    if (typeof target !== "string") {
      target = target?.default ?? target?.import ?? target?.types;
    }
    if (typeof target !== "string") return [];
    const stripped = target.replace(/^\.\//, "").replace(/^dist\//, "src/");
    const entryName = stripped.replace(/^src\//, "").replace(/\.(?:[cm]?js|d\.[cm]?ts)$/, "");
    const tsupMatches = [...(tsupNamedEntries(ownerPath, ownerDir).get(entryName) ?? [])];
    const candidates = [
      ...tsupMatches,
      stripped,
      ...MODULE_EXTENSIONS.filter((e) => e !== "css" && e !== "scss" && e !== "json").map((e) =>
        stripped.replace(/\.js$/, `.${e}`),
      ),
      ...["ts", "tsx", "js"].map((e) => `${stripped.replace(/\.js$/, "")}/index.${e}`),
    ];
    const found = new Set();
    for (const c of candidates) {
      if (isFile(join(ownerPath, c))) found.add(c);
    }
    if (ownerDir) {
      const atBase = baseTreeFiles(ownerDir);
      for (const c of candidates) {
        if (atBase.has(`${ownerDir}/${c}`)) found.add(c);
      }
    }
    return [...found];
  };
  /**
   * The library package's two halves, as the sets of files each reaches from its entry: the web
   * half from everything under src/web plus per-importer direct frontend imports, and the server
   * half from the root barrel and every non-web subpath export — backend packages re-export those
   * subpaths (the server's model-catalog re-exports library/model's, for one), so a file a web
   * half imports can be server-side too, and the fail-safe answer for a file no entry reaches is
   * both sides.
   */
  const libraryClosures = (owner) => {
    if (!closureCache.has(owner.name)) {
      const baseWebEntries = [...baseTreeFiles(`${owner.dir}/src/web`)].map((p) =>
        p.slice(owner.dir.length + 1),
      );
      const webStandard = closureFrom(
        owner.path,
        [...filesUnder(join(owner.path, "src/web"), "src/web"), ...baseWebEntries],
        owner.dir,
      );
      const directByImporter = new Map();
      const web = new Set(webStandard);
      for (const [pkgName, seedSet] of directWebSeedsByImporter(owner.dir)) {
        const impClosure = closureFrom(owner.path, [...seedSet], owner.dir);
        directByImporter.set(pkgName, impClosure);
        for (const f of impClosure) web.add(f);
      }
      const barrel = MODULE_EXTENSIONS.map((e) => `src/index.${e}`).find(
        (f) => isFile(join(owner.path, f)) || baseTreeFiles(owner.dir).has(`${owner.dir}/${f}`),
      );
      let manifest;
      try {
        manifest = JSON.parse(readFileSync(join(owner.path, "package.json"), "utf8"));
      } catch {
        manifest = {};
      }
      const serverSeeds = [];
      for (const exportsMap of [
        manifest.exports ?? {},
        manifestExports(show(base, `${owner.dir}/package.json`) ?? ""),
      ]) {
        for (const [key, target] of Object.entries(exportsMap)) {
          if (key === "./package.json" || key === "./web" || key.startsWith("./web/")) continue;
          for (const source of exportSources(owner.path, target, owner.dir)) {
            serverSeeds.push(source);
          }
        }
      }
      closureCache.set(owner.name, {
        web,
        webStandard,
        directByImporter,
        server: closureFrom(owner.path, [...(barrel ? [barrel] : []), ...serverSeeds], owner.dir),
      });
    }
    return closureCache.get(owner.name);
  };
  /**
   * Which side of a library package reads the changed file: "web" (the Web App's imports),
   * "server" (the barrel the backend packages import), or "both" — the fail-safe answer for
   * root files and anything the closures do not reach.
   */
  const librarySide = (owner, rest) => {
    if (!rest.startsWith("src/")) return "both";
    if (/^src\/index\.[cm]?[jt]sx?$/.test(rest)) return "both";
    const { web, server } = libraryClosures(owner);
    const inWeb = web.has(rest);
    const inServer = server.has(rest);
    if (inWeb && inServer) return "both";
    if (inWeb) return "web";
    if (inServer) return "server";
    if (rest.startsWith("src/web/")) return "web";
    if (/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(rest)) return "server";
    return "both";
  };
  const pluginExportCache = new Map();
  /** Whether the plugin manifest exports `subpath` in either the comparison base or HEAD. */
  const pluginHasExport = (owner, subpath) => {
    const key = `${owner.name}::${subpath}`;
    if (!pluginExportCache.has(key)) {
      let atHead;
      try {
        atHead = readFileSync(join(owner.path, "package.json"), "utf8");
      } catch {
        atHead = null;
      }
      pluginExportCache.set(
        key,
        Boolean(
          manifestExports(show(base, `${owner.dir}/package.json`) ?? "")[subpath] ??
          manifestExports(atHead ?? "")[subpath],
        ),
      );
    }
    return pluginExportCache.get(key);
  };
  const pluginHasWebHalf = (owner) => pluginHasExport(owner, "./web");
  const pluginHasCliHalf = (owner) => pluginHasExport(owner, "./cli");
  const pluginClosureCache = new Map();
  /**
   * The plugin files its web half reaches through relative imports: the server half owns the
   * rest of src/, so a change to one of these files is read by both halves and runs both sides
   * (storage's src/types.ts, which its web half imports beside the backend, for one).
   */
  const pluginWebClosure = (owner) => {
    if (!pluginClosureCache.has(owner.name)) {
      pluginClosureCache.set(
        owner.name,
        closureFrom(owner.path, filesUnder(join(owner.path, "src/web"), "src/web")),
      );
    }
    return pluginClosureCache.get(owner.name);
  };
  /**
   * The precise readers of a plugin or library file, in place of the blanket "everything reads
   * the plugins" the planner used to assume. The evidence per edge:
   *
   * - a plugin's sources and builds: the server's registry and library suites read every
   *   plugin's src/index and manifest, so the server runs for any of them; the Web App imports
   *   the `./web` half of the plugins that ship one; core runs the goal hooks' scripts;
   *   agent-state-gix is read by the desktop's suite and executed by the runtime job's check;
   *   agent-state-gitcl is imported by the workbench, server, and agent-state-gix test suites;
   * - a plugin's catalog metadata: the landing hub lists every plugin from disk and the
   *   server's registry suites read the manifest and icons;
   * - a library's web half: the Web App's imports and, through them, the gallery; the server
   *   imports only the root barrel and does not run;
   * - a library's server half: the server, the packages that resolve the server, and the other
   *   library packages and plugins that resolve this one — never the web side;
   * - a root barrel, manifest or other shared file: both sides, through the plain graph.
   *
   * Returns true when the file's readers are fully described here.
   */
  const applyPreciseEdge = (owner, file) => {
    if (owner.dir === "packages/web-plugin") {
      // The plugin SDK is browser-only: no server-side package reads it, and its web consumers
      // (the Web App, the gallery, the libraries' web halves) run from the web side's selection.
      // Expanding the package's dependents would cascade into the server through the libraries
      // that resolve it.
      addDirect(owner.name);
      add(`${prefix}web`);
      return true;
    }
    if (owner.dir === "packages/kit") {
      // These take the kit's sources by an alias; no package.json names it but the kit's site.
      add(owner.name);
      add(`${prefix}web`);
      addDirect(`${prefix}outer-pages`);
      addDirect(`${prefix}browser-extension`);
      return true;
    }
    if (owner.dir.startsWith("plugins/")) {
      const rest = file.slice(owner.dir.length + 1);
      const addGitclConsumers = () => {
        // library/workbench and plugins/agent-state-gix test suites import @penguinharness/agent-state-gitcl.
        const workbench = projects.find((project) => project.dir === "library/workbench");
        if (workbench) addDirect(workbench.name);
        addDirect("@penguinharness/agent-state-gix");
      };
      addDirect(owner.name);
      if (PLUGIN_METADATA.test(rest)) {
        addDirect(`${prefix}landing`);
        addServerReader();
        if (/^workbench(?:es)?\//.test(rest)) addDirect(`${prefix}ui-gallery`);
        // The web table is generated from the manifests' exports, so the Web App rebuilds —
        // with its dependents, when the change removes the export a web half shipped through.
        if (rest === "package.json" && pluginHasWebHalf(owner)) add(`${prefix}web`);
        if (rest === "package.json" && pluginHasCliHalf(owner)) addDirect(`${prefix}cli`);
        if (owner.dir === "plugins/agent-state-gix") {
          // Desktop depends directly on agent-state-gix and packed runtime checks exercise what
          // its manifest packs (e.g. files / exports / bin).
          addDirect(`${prefix}desktop`);
          runtimeForPackedChecks = true;
        }
        if (rest === "package.json" && owner.dir === "plugins/agent-state-gitcl") {
          addGitclConsumers();
        }
      } else if (rest.startsWith("src/web/")) {
        // The plugin's web half: only the Web App imports it.
        if (pluginHasWebHalf(owner)) add(`${prefix}web`);
      } else if (rest.startsWith("src/cli/")) {
        // The `./cli` inputs the CLI's command graph generates its ifaces from.
        addDirect(`${prefix}cli`);
      } else if (rest.startsWith("test/server/")) {
        // The server's suites import the plugin's server-side test helpers directly.
        addServerAppEdge();
      } else if (rest.startsWith("test/web/")) {
        // The plugin's web-half suites run under the Web App's Vitest harness.
        if (pluginHasWebHalf(owner)) add(`${prefix}web`);
      } else if (rest.startsWith("src/server/")) {
        addServerAppEdge();
        // The desktop's suite imports the agent-state-gix module the packed app carries, and
        // the runtime job's bundled-CLI check exercises the plugin the app packs.
        if (owner.dir === "plugins/agent-state-gix") {
          addDirect(`${prefix}desktop`);
          runtimeForPackedChecks = true;
        }
        if (owner.dir === "plugins/agent-state-gitcl") {
          addGitclConsumers();
        }
      } else if (rest.startsWith("src/") || PLUGIN_BUILD_CONFIG.test(rest)) {
        if (PLUGIN_BUILD_CONFIG.test(rest)) {
          // Build configs (tsconfig*.json, tsup.config.*, vitest.config.*) can reshape any half
          // the plugin ships — including ./cli ifaces and ./web bundles.
          if (pluginHasWebHalf(owner)) add(`${prefix}web`);
          if (pluginHasCliHalf(owner)) addDirect(`${prefix}cli`);
        } else if (pluginWebClosure(owner).has(rest)) {
          // The plugin's two halves both reach this file: run the web half beside the
          // server app edge (the server loads plugins at runtime without naming them in package.json).
          add(owner.name);
          if (pluginHasWebHalf(owner)) add(`${prefix}web`);
        }
        addServerAppEdge();
        if (owner.dir === "plugins/agent-state-gix") {
          addDirect(`${prefix}desktop`);
          runtimeForPackedChecks = true;
        }
        if (owner.dir === "plugins/agent-state-gitcl") {
          addGitclConsumers();
        }
      } else if (rest.startsWith("hooks/")) {
        // Hooks are loaded at runtime; core and server suites install and execute the goal hooks' scripts.
        if (owner.dir === "plugins/goal") {
          addDirect(`${prefix}core`);
          addServerAppEdge();
        }
      } else if (rest.startsWith("test/")) {
        if (owner.dir === "plugins/agent-state-gix") {
          // The desktop's suite reads this plugin, and the runtime job runs its packed check.
          addDirect(`${prefix}desktop`);
          runtimeForPackedChecks = true;
        }
      } else {
        full = true;
        reason = `Unclassified plugin input changed: ${file}`;
      }
      return true;
    }
    if (owner.dir.startsWith("library/")) {
      const rest = file.slice(owner.dir.length + 1);
      const side = librarySide(owner, rest);
      const { webStandard, directByImporter } = libraryClosures(owner);
      const directImportersForFile = [...directByImporter.entries()]
        .filter(([, closure]) => closure.has(rest))
        .map(([pkgName]) => pkgName);
      if (
        owner.dir === "library/observability" &&
        side !== "web" &&
        !rest.startsWith("test/") &&
        byName.has(`${prefix}library-trace`)
      ) {
        // library/trace/test/trace-service.test.ts verifies UsageService cost parity against
        // Trace via a Vitest source alias (without introducing a workspace dependency cycle).
        addDirect(`${prefix}library-trace`);
      }
      if (side === "both") {
        add(owner.name);
        for (const importer of directImportersForFile) add(importer);
        return true;
      }
      addDirect(owner.name);
      // The other library packages resolve this one from both halves' sources; their suites run
      // without pulling their own dependents along.
      for (const dependent of dependentsOf(owner.name)) {
        if (byName.get(dependent)?.dir?.startsWith("library/")) addDirect(dependent);
      }
      if (side === "web") {
        if (rest.startsWith("src/web/") || webStandard.has(rest)) {
          add(`${prefix}web`);
        }
        for (const importer of directImportersForFile) add(importer);
      } else {
        libraryServerTouched = true;
        // The server resolves every library package, and the packages that resolve the server
        // and this one minus the web side, which reads only the web half.
        for (const dependent of dependentsOf(owner.name)) {
          if (!WEB_SIDE.has(dependent)) addDirect(dependent);
        }
        for (const dependent of dependentsOf(`${prefix}server`)) {
          if (!WEB_SIDE.has(dependent)) addDirect(dependent);
        }
      }
      return true;
    }
    return false;
  };
  for (const file of files) {
    if (full) break;
    const owner = projects.find((project) => file.startsWith(`${project.dir}/`));
    if (owner) {
      changedOwners.add(owner.name);
      if (!applyPreciseEdge(owner, file)) add(owner.name);
    } else if (
      /^(changelog\/|rfcs\/|\.agents\/|\.github\/[^/]+\.md$|CHANGELOG(?:\.zh)?\.md$)/.test(file)
    ) {
      // Documentation (the RFCs are checked by their own workflow, check-rfcs.yml).
      continue;
    } else if (isCatalogReadme(file)) {
      // The catalog READMEs are documentation: nothing a package builds or tests reads them.
      continue;
    } else if (CI_ONLY.has(file)) {
      // Read by one CI job alone, which the plan below selects for it; no package reads it.
      continue;
    } else if (file === "pnpm-lock.yaml") {
      // The packages whose resolved dependencies changed, or the whole workspace when the change
      // reaches every package (scripts/ci-lockfile.mjs).
      const lock = lockfileImporters(show(base, file), show("HEAD", file));
      const owners = (lock.importers ?? []).map((dir) => projects.find((p) => p.dir === dir));
      if (lock.whole || owners.some((project) => !project)) {
        full = true;
        reason = lock.whole ?? "pnpm-lock.yaml names an importer that is not a workspace package";
      } else {
        for (const project of owners) {
          add(project.name);
          relocked.add(project.name);
          if (project.dir === "library/observability" && byName.has(`${prefix}library-trace`)) {
            addDirect(`${prefix}library-trace`);
          }
        }
        for (const project of owners) {
          if (!project.dir.startsWith("plugins/")) continue;
          // What a plugin resolves is what its scripts run with, wherever they are read from;
          // the goal hooks run under core.
          addServerAppEdge();
          if (project.dir === "plugins/goal") addDirect(`${prefix}core`);
        }
      }
    } else {
      // Shared scripts/config/lockfile, deleted packages, and unknown paths fail open
      // to full validation rather than silently omitting their consumers.
      full = true;
      reason = `Shared or unclassified input changed: ${file}`;
    }
    if (file === "packages/web/index.html") add(`${prefix}ui`);
    // The server's library suite holds the plugin table of the docs' Plugins page to the library.
    if (/^packages\/docs\/content\/plugins\.(?:en|zh)\.md$/.test(file)) add(`${prefix}server`);
  }
  const graphAffected = full
    ? new Set(projects.map((project) => project.name))
    : new Set(withDependents(seeds));
  const affected = new Set(graphAffected);
  for (const name of direct) affected.add(name);
  affected.delete(JSON.parse(readFileSync(`${cwd}/package.json`, "utf8")).name);
  const nativeAffected = new Set(affected);
  // Packages built against the server's sources run when the server's own sources changed, or
  // when a library's server half did (their programs reach the libraries' sources too). A
  // plugin's source change runs the server's suites directly and does not need them. They join
  // the affected set here, after the native snapshot above them: like the implicit consumers
  // below, a suite that runs because of another package's change stays Linux-only.
  if (
    libraryServerTouched ||
    changedOwners.has(`${prefix}server`) ||
    graphAffected.has(`${prefix}server`)
  ) {
    for (const name of serverSourceReaders) {
      affected.add(name);
      for (const dependent of dependentsOf(name)) {
        if (!WEB_SIDE.has(dependent)) affected.add(dependent);
      }
    }
  }
  // Expand implicit consumers through the graph too, so future packages depending on
  // those consumers participate without another hand-maintained dependency list.
  while (true) {
    const implicit = new Set();
    // Electron carries web/dist via a file mapping, not an npm dependency.
    if (affected.has(`${prefix}web`)) implicit.add(`${prefix}desktop`);
    // Landing imports gallery/UI helpers and docs navigation from source, and it imports the
    // core package from source: their sources changing re-checks it. Core merely running its
    // suite (the goal hooks) does not — a plugin's hooks change runs core alone.
    if (
      changedOwners.has(`${prefix}core`) ||
      graphAffected.has(`${prefix}core`) ||
      ["docs", "ui", "ui-gallery"].some((name) => affected.has(`${prefix}${name}`))
    ) {
      implicit.add(`${prefix}landing`);
    }
    const added = [...implicit].filter((name) => byName.has(name) && !affected.has(name));
    if (!added.length) break;
    for (const name of withDependents(added)) affected.add(name);
  }
  const selected = projects.filter((project) => affected.has(project.name));
  const has = (name) => affected.has(`${prefix}${name}`);
  // Site bundles: what `vite build` makes of each is a page for a browser, never a module another
  // package imports (they import one another's sources). A typecheck reads declarations only, so
  // it builds none of them.
  const isBundle = (name) =>
    ["web", "ui-gallery", "docs", "landing", "kit-site"].some((p) => name === `${prefix}${p}`);
  // The web's tests run from source too, so a shard testing it builds only what it imports; its
  // bundle is built by browser-smoke, which runs whenever the web is affected, and by the runtime
  // job, which packs it into the desktop app. No test shard builds it, even where the gallery
  // depends on the web: the gallery's build reads the web's sources, as the desktop's tests and its
  // terminal smoke read only the desktop's own build. The other bundles are built where they are
  // tested: that is the only place a pull request builds them.
  // The UI package is read from source by every package that imports it. Its build is the npm
  // package and the Workbench runtime, and only the web's bundle copies the runtime in, so a build
  // that does not bundle the web leaves the UI package out.
  const web = `${prefix}web`;
  const ui = `${prefix}ui`;
  // pnpm applies exclusions to the positive selection. Passing them to the build directly
  // avoids resolving each shard's dependency set once here and again on its runner.
  const testBuildExclusions = [web, ui]
    .filter((name) => byName.has(name))
    .map((name) => `!${name}`);
  const build = (names) => {
    if (names.length === 0) return "";
    const builds = new Set(names.map((name) => (name === web ? `${name}^...` : `${name}...`)));
    // The kit's site names the gallery, but bundles its app from the sources.
    const gallery = `${prefix}ui-gallery`;
    const unread =
      names.includes(`${prefix}kit-site`) && !names.includes(gallery) ? [`!${gallery}`] : [];
    return [...builds, ...testBuildExclusions, ...unread].join(",");
  };
  // A package built against the server's sources reads files only the server's build generates
  // (its src/ifaces.json, from gen:ifaces), and no package.json edge brings the server into its
  // `^...`. Unbuilt, its tsc finds them missing, or runs before the server's own typecheck
  // generates them; so whenever one is checked, the server is built first.
  const serverPackage = `${prefix}server`;
  const typecheckBuild = (names) =>
    names.length === 0
      ? ""
      : [
          ...names.map((name) => `${name}^...`),
          ...(byName.has(serverPackage) && names.some((name) => serverSourceReaders.includes(name))
            ? [`${serverPackage}...`]
            : []),
          ...projects.filter((p) => isBundle(p.name) || p.name === ui).map((p) => `!${p.name}`),
        ].join(",");
  /** `split` ("1/2") runs that part of every package's test files: vitest's `--shard`. */
  const testTask = (split) => (split ? `test --shard=${split}` : "test");
  const shard = (name, names, extra = {}) => ({
    shard: name,
    packages: names,
    build: build(names),
    tests: testCommands(names, testTask(extra.split)).join(" && "),
    ...extra,
  });
  /**
   * One shard as several jobs, each running its part of every package's files: the parts come out
   * even whatever the packages weigh, and each job pays its own checkout and install.
   */
  const parts = (count, name, names, extra = {}) =>
    Array.from({ length: count }, (_, i) =>
      shard(`${name}-${i + 1}`, names, { ...extra, split: `${i + 1}/${count}` }),
    );
  const halves = (name, names, extra) => parts(2, name, names, extra);
  const tests = selected.filter((p) => p.scripts.test).map((p) => p.name);
  const core = tests.filter((name) => name === `${prefix}core`);
  const server = tests.filter((name) => name === `${prefix}server`);
  // The server's tests run the checkout's own CLI from source through the shim, and the
  // CLI's command graph imports src/ifaces.json at load — generated only by the CLI's
  // build, so a shard running the server's tests builds the CLI alongside the server.
  const cli = `${prefix}cli`;
  const serverBuild = build(server.length && byName.has(cli) ? [...server, cli] : server);
  const webCli = tests.filter((name) => ["web", "ui", "cli"].some((p) => name === `${prefix}${p}`));
  const rest = tests.filter((name) => !core.includes(name) && !server.includes(name));
  // The library packages run in a shard of their own, ahead of the rest shard: their suites are
  // small and carry none of the sandbox must-runs the rest shard keeps.
  const isLibraryPackage = (name) => Boolean(byName.get(name)?.dir?.startsWith("library/"));
  const libraryTests = rest.filter((name) => !webCli.includes(name) && isLibraryPackage(name));
  const linuxRest = rest.filter((name) => !webCli.includes(name) && !isLibraryPackage(name));
  // Browser/static-site behavior is covered once on Linux. Native runtime packages
  // still run on every OS; release validation retains the complete three-OS suite, with the
  // sites in a shard of their own there: beside the native packages they made the longest job
  // of a full run (8 min on Windows).
  const isSite = (name) =>
    ["web", "ui", "ui-gallery", "docs", "landing"].some((p) => name === `${prefix}${p}`);
  const nativeRest = rest.filter((name) => !isSite(name) && (full || nativeAffected.has(name)));
  const sites = full ? rest.filter(isSite) : [];
  // The web suite imports the app graph afresh in each of its 560 files and the server suite boots
  // a server in most tests, so both run in several jobs on Linux, the server's files dealt by
  // weight as on Windows. ui and cli, short beside them, share one job. Windows splits its full-run
  // sites in halves: as one job they were the longest job of a full run.
  const webTests = webCli.filter((name) => name === web);
  const uiCli = webCli.filter((name) => name !== web);
  const gallery = linuxRest.filter((name) => name === `${prefix}ui-gallery`);
  const desktop = linuxRest.filter((name) => name === `${prefix}desktop`);
  const others = linuxRest.filter((name) => !gallery.includes(name) && !desktop.includes(name));
  const linux = [
    shard("core", core),
    ...parts(LINUX_SERVER_SHARDS, "server", server, { build: serverBuild }),
    ...parts(LINUX_WEB_SHARDS, "web", webTests),
    shard("ui-cli", uiCli),
    ...(libraryTests.length > LIBRARY_HALVES_ABOVE
      ? halves("library", libraryTests)
      : [shard("library", libraryTests)]),
    // `gallery`: the component library's browser layout checks run in the jobs that test the
    // gallery, each its part of them, rather than lengthening browser-smoke.
    ...parts(GALLERY_SHARDS, "gallery", gallery, { gallery: true, chromium: true }),
    // Packing the plugins the desktop carries makes its build the longest of all, so nothing
    // else waits for it.
    shard("desktop", desktop),
    // browser-automation runs its page scripts in a real Chromium, and skips them without one.
    shard("rest", others, {
      must_run: "sandbox-bwrap,sandbox-dsh,browser-automation",
      chromium: others.includes("@penguinharness/browser-automation"),
    }),
  ].filter((s) => s.packages.length);
  // Collect coverage during the existing Linux run, never in a duplicate test job.
  // These three packages configure V8 to include untested source files as well. A split shard
  // reports coverage of its part: one partial report per job.
  for (const entry of linux) {
    const covered = entry.packages.filter((name) =>
      ["core", "server", "web"].some((p) => name === `${prefix}${p}`),
    );
    const ordinary = entry.packages.filter((name) => !covered.includes(name));
    entry.coverage = covered.length > 0;
    // The server's build has generated the src/ifaces.json its `test` script would generate again
    // (as on Windows, below).
    const task = (name) =>
      name === `${prefix}server` && entry.split
        ? `exec vitest run --shard=${entry.split}`
        : testTask(entry.split);
    entry.tests = [
      ...covered.map((name) =>
        command(
          [name],
          `${task(name)} --coverage --coverage.reporter=text-summary --coverage.reporter=json-summary --coverage.reporter=lcov`,
        ),
      ),
      ...testCommands(ordinary, testTask(entry.split)),
    ].join(" && ");
  }
  // macOS keeps its sites in one job: a full run already fills the account's five concurrent macOS
  // jobs (four test shards and the runtime build). Split in two halves (measured on this repo's
  // runners, 2026-11-10), each half still took 6-6.5 min against 7.3 for the whole: the halves pay
  // the build and each suite's start again, for one more macOS job and core and the server sharing
  // one to make room for it.
  const macos = [
    shard("core", core),
    shard("server", server, { build: serverBuild }),
    shard("rest", nativeRest, {
      smoke: nativeAffected.has(`${prefix}desktop`),
      must_run: "sandbox-seatbelt,sandbox-dsh",
    }),
    shard("sites", sites),
  ].filter((s) => s.packages.length);
  const windows = [
    shard("core", core),
    ...Array.from({ length: WINDOWS_SERVER_SHARDS }, (_, i) =>
      shard(`server-${i + 1}`, server, {
        build: serverBuild,
        tests: command(server, `exec vitest run --shard=${i + 1}/${WINDOWS_SERVER_SHARDS}`),
      }),
    ),
    shard("rest", nativeRest, { must_run: "sandbox-dsh" }),
    ...halves("sites", sites),
  ].filter((s) => s.packages.length);
  const types = selected.filter((p) => p.scripts.typecheck).map((p) => p.name);
  // All at once, not one after what it depends on: everything a check reads of another package is
  // built before it. Except the web's generated tables, which the gallery writes as well: written
  // first, neither check writes them again while the other reads.
  const typecheck = types.length
    ? command(types, "typecheck").replace("pnpm", "pnpm --no-sort")
    : "";
  const webTables = [web, `${prefix}ui-gallery`].some((name) => types.includes(name));
  // Likewise the kit's declarations, which the tables' run writes too: these two write them.
  const kitTypes = [`${prefix}outer-pages`, `${prefix}browser-extension`].every((name) =>
    types.includes(name),
  );
  const packaging =
    full ||
    files.some((file) => CI_ONLY.get(file) === "packaging") ||
    // The npm path builds and packs with what the lockfile resolves.
    files.includes("pnpm-lock.yaml") ||
    files.some(
      (file) =>
        /^(packages|plugins|library)\/[^/]+\/(package\.json|tsup\.config\.[^/]+|vite\.config\.[^/]+)$/.test(
          file,
        ) ||
        /^(packages\/core\/src\/(index|internal\/version)\.ts|packages\/server\/src\/plugin\/|library\/toolchain\/src\/gen-ifaces\/|packages\/ui\/scripts\/|packages\/(core|server|cli)\/test\/(build-info|version|deploy-same-build|plugin-registry|plugin-distribution)\.test\.ts)/.test(
          file,
        ),
    );
  // The installer exercises the CLI the app ships: it runs for direct CLI changes and CLI
  // relocks, the install scripts, the packaging scripts that stage what it bundles, and the
  // inputs of the download page it is served from — not for packages that merely resolve the
  // CLI transitively.
  const installer =
    full ||
    relocked.has(`${prefix}cli`) ||
    files.includes("pnpm-lock.yaml") ||
    files.some((file) => CI_ONLY.get(file) === "packaging") ||
    files.includes("packages/landing/src/lib/download-source.ts") ||
    files.includes("packages/core/src/index.ts") ||
    files.includes("packages/core/src/internal/version.ts") ||
    files.some((file) => file.startsWith("packages/cli/")) ||
    files.some((file) => /(^|\/)install\.(sh|ps1)$/.test(file));
  // The app electron-builder packs is the desktop with the dependencies it resolves.
  const runtime =
    full ||
    files.some((file) => file.startsWith("packages/desktop/")) ||
    relocked.has(`${prefix}desktop`) ||
    runtimeForPackedChecks;
  // The input whose behavior can differ per OS: OS-coupled packages' own sources, OS-named or
  // OS-branched files, lockfile re-resolution, and the installer and runtime paths. It selects no
  // job — macOS and Windows run only where crossOSRequested says — but a Linux-only run that has
  // it says so in its summary, with how to run the other two on the branch before merging.
  const osSensitive =
    full ||
    relocked.size > 0 ||
    files.some((file) => {
      if (OS_SENSITIVE_FILE.test(file) || OS_SENSITIVE_PATHS.has(file)) return true;
      if (file.includes("/src/web/") || !/\.[cm]?[jt]sx?$/.test(file)) return false;
      try {
        if (OS_SENSITIVE_CONTENT.test(readFileSync(join(cwd, file), "utf8"))) return true;
      } catch {
        // deleted in HEAD — fall through to base-tree check
      }
      const atBase = show(base, file);
      return atBase !== null && OS_SENSITIVE_CONTENT.test(atBase);
    }) ||
    installer ||
    runtime ||
    [...changedOwners].some((name) => {
      const project = byName.get(name);
      return OS_COUPLED_PACKAGES.has(name) || (project && isOsCoupledDir(project.dir));
    });
  // What the Linux jobs build, built once for all of them (ci.yml's `build` job): the packages
  // their suites and the browser smoke import. A page's bundle and the desktop app are left to
  // the jobs that use them, so nobody waits for those. One job alone builds for itself.
  const e2e = full || has("web") || serverForApp || graphAffected.has(serverPackage);
  const leaf = (part) => isBundle(part.slice(0, -3)) || part === `${prefix}desktop...`;
  const sharedBuild =
    share && linux.length + (e2e ? 1 : 0) > 1
      ? [
          ...new Set([
            ...linux.flatMap((entry) => entry.build.split(",")).filter(Boolean),
            ...(e2e ? [`${serverPackage}...`, `${web}^...`] : []),
          ]),
        ]
          .map((part) => (leaf(part) ? part.replace(/\.\.\.$/, "^...") : part))
          // Exclusions last: pnpm takes them from what the others select.
          .sort((a, b) => a.startsWith("!") - b.startsWith("!"))
      : [];
  return {
    full,
    reason,
    packages: selected.map((p) => p.name),
    tests: tests.length > 0,
    platforms: crossOS ? "all" : "linux",
    os_sensitive: osSensitive,
    macos_tests: crossOS && macos.length > 0,
    windows_tests: crossOS && windows.length > 0,
    shared: sharedBuild.length > 0,
    shared_build: [...new Set(sharedBuild)].join(","),
    linux: { include: linux },
    macos: { include: crossOS ? macos : [] },
    windows: { include: crossOS ? windows : [] },
    typecheck: types.length > 0,
    typecheck_build: typecheckBuild(types),
    typecheck_command: webTables
      ? `${command([web], "gen:ifaces --tests")} && ${typecheck}`
      : kitTypes
        ? `node packages/web/scripts/gen-kit-types.mjs && ${typecheck}`
        : typecheck,
    plugins: full || files.some((file) => file.startsWith("plugins/") && !isCatalogReadme(file)),
    packaging,
    installer,
    // The PowerShell installer's checks need a Windows runner.
    windows_installer: crossOS && installer,
    // The app electron-builder packs is the desktop with the dependencies it resolves.
    runtime,
    runtime_matrix: {
      include: [
        { os: "ubuntu-latest", platform: "--linux" },
        ...(crossOS
          ? [
              { os: "macos-latest", platform: "--mac" },
              { os: "windows-latest", platform: "--win" },
            ]
          : []),
      ],
    },
    e2e,
    // The live provider tests call the model APIs: they run when the core sources that speak
    // to the providers changed (or everything did). They cost API credits and a secret, so
    // they never ride along with a package that merely resolves core.
    live_provider:
      full ||
      relocked.has(`${prefix}core`) ||
      files.some(
        (file) =>
          file.startsWith("packages/core/src/llm/") ||
          file === "packages/core/test/llm.e2e.test.ts" ||
          file === "packages/core/package.json",
      ),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const event = process.env.CI_EVENT || "push";
  const plan = planCI({
    base: process.env.CI_BASE,
    full: process.env.CI_FULL === "true",
    event,
    platforms: process.env.CI_PLATFORMS ?? "",
    // A nightly can test a commit from before the build cache: its jobs build for themselves.
    share: existsSync("scripts/ci-build-cache.mjs"),
  });
  console.log(JSON.stringify(plan, null, 2));
  if (process.env.GITHUB_OUTPUT) {
    for (const [key, value] of Object.entries(plan)) {
      appendFileSync(
        process.env.GITHUB_OUTPUT,
        `${key}=${typeof value === "string" ? value.replaceAll("\n", " ").replaceAll("\r", " ") : JSON.stringify(value)}\n`,
      );
    }
  }
  // On a pull request whose input is OS-sensitive, the summary and an annotation say how to run
  // macOS and Windows on its branch before merging; after the merge, the nightly run covers it.
  const branch = process.env.GITHUB_HEAD_REF || "<branch>";
  const advise = plan.platforms === "linux" && plan.os_sensitive && event === "pull_request";
  const crossOS =
    plan.platforms === "all"
      ? plan.full
        ? "macOS and Windows run in full, as this run asked (`platforms: all`)."
        : "macOS and Windows run for the affected packages, as this run asked (`platforms: all`)."
      : advise
        ? `Linux only. This change touches OS-sensitive input (an OS-coupled package's own sources, an OS-named or OS-branched file, the lockfile, or the installer or runtime paths), and macOS and Windows run only in the nightly workflow. To run them on this branch before merging: \`gh workflow run ci.yml --ref ${branch} -f platforms=all\`, or add the ci:full label to the pull request.`
        : "Linux only: pull requests and pushes to main test on Linux, and the nightly workflow runs macOS and Windows.";
  if (advise) {
    console.log(
      `::notice title=macOS and Windows run nightly::OS-sensitive input changed; run \`gh workflow run ci.yml --ref ${branch} -f platforms=all\` to test macOS and Windows before merging.`,
    );
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## CI scope\n\n${plan.reason}\n\n${plan.packages.length ? plan.packages.map((name) => `- \`${name}\``).join("\n") : "No package tasks are needed."}\n\n${crossOS}\n`,
    );
  }
}
