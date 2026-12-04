/**
 * gen-docs (`penguin-kit docs` / `pek docs`): single-package AST Markdown reference generator for PenguinHarness plugins.
 *
 * Reads one plugin package's `package.json` and `--project` tsconfig(s), extracts `@Module`,
 * `@Component`, `@Interface`, HTTP routes, CLI commands, Workbenches, System Apps, Session
 * Workbenches, and slot contributions from the TypeScript AST, and emits a self-contained
 * `<out>/` directory (`plugin-index.json`, `index.md`, and per-symbol `.md` pages).
 */
import fs from "node:fs";
import path from "node:path";
import { loadTypeScript } from "../gen-ifaces/project.js";
import { extractPackageDocs } from "./extract.js";
import { renderPackageDocs } from "./render.js";
import type { GenDocsOptions } from "./types.js";

export type { GenDocsOptions } from "./types.js";

export function parseGenDocsArgs(argv: readonly string[]): GenDocsOptions {
  const projects: string[] = [];
  const sourceRoots: string[] = [];
  let outDir = "docs";
  let checkOnly = false;
  const usage =
    "Usage: penguin-kit docs [--project <tsconfig.json> ...] [--sources <dir>] [--out <docs-dir>] [--check]";
  const takeOperand = (flag: string, next: string | undefined): string => {
    if (next === undefined || next === "" || next.startsWith("-")) {
      console.error(`penguin-kit docs: missing value for ${flag}\n${usage}`);
      process.exit(2);
    }
    return next;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--project" || a === "-p") {
      projects.push(path.resolve(takeOperand(a, argv[++i])));
    } else if (a === "--out" || a === "-o") {
      outDir = takeOperand(a, argv[++i]);
    } else if (a === "--sources") {
      sourceRoots.push(path.resolve(takeOperand(a, argv[++i])));
    } else if (a === "--check") {
      checkOnly = true;
    } else if (a === "--help" || a === "-h") {
      console.log(usage);
      process.exit(0);
    } else {
      console.error(`penguin-kit docs: unknown option '${a}'\n${usage}`);
      process.exit(2);
    }
  }
  if (projects.length === 0) projects.push(path.resolve("tsconfig.json"));
  return { projects, outDir: path.resolve(outDir), sourceRoots, checkOnly };
}

function findPackageRoot(startDir: string): string {
  for (let dir = startDir; ;) {
    if (fs.existsSync(path.join(dir, "package.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return startDir;
    dir = parent;
  }
}

function isSymlinkSync(target: string): boolean {
  try {
    return fs.lstatSync(target).isSymbolicLink();
  } catch {
    return false;
  }
}

function realOrResolved(target: string): string {
  try {
    return fs.realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

function assertNoSymlinkUnder(rootDir: string, targetPath: string): void {
  const rel = path.relative(rootDir, targetPath);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error(`penguin-kit docs: refusing to write outside ${rootDir}: ${targetPath}`);
  }
  let cur = rootDir;
  for (const seg of rel.split(path.sep).filter(Boolean)) {
    cur = path.join(cur, seg);
    if (isSymlinkSync(cur)) {
      throw new Error(`penguin-kit docs: refusing to follow symlink inside output dir: ${cur}`);
    }
  }
}

/** Generate a self-contained plugin Markdown docs directory (`plugin-index.json` + `.md` pages). */
export function runGenDocs(argv: readonly string[]): {
  outDir: string;
  pkg: string;
  fileCount: number;
  changed: boolean;
} {
  const options = parseGenDocsArgs(argv);
  const pkgRoot = findPackageRoot(path.dirname(options.projects[0]!));
  if (realOrResolved(options.outDir) === realOrResolved(pkgRoot)) {
    console.error("penguin-kit docs: --out must be a dedicated subdirectory, not the package root");
    process.exit(2);
  }
  if (isSymlinkSync(options.outDir)) {
    console.error(`penguin-kit docs: refusing to write into symlinked --out: ${options.outDir}`);
    process.exit(2);
  }
  const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgRoot, "package.json"), "utf8")) as {
    name?: string;
    description?: string;
  };
  const pkg = pkgJson.name ?? path.basename(pkgRoot);
  const pkgDesc = (pkgJson.description ?? "").trim();
  const tsMod = loadTypeScript();

  const extracted = extractPackageDocs(tsMod, options, pkgRoot, pkg, pkgDesc);
  const emitted = renderPackageDocs(extracted);

  let changed = false;
  if (options.checkOnly) {
    for (const [rel, content] of emitted) {
      const full = path.join(options.outDir, ...rel.split("/"));
      if (!fs.existsSync(full) || fs.readFileSync(full, "utf8") !== content) {
        console.error(`penguin-kit docs: ${full} is stale`);
        process.exit(1);
      }
    }
    return { outDir: options.outDir, pkg, fileCount: emitted.size, changed: false };
  }

  fs.mkdirSync(options.outDir, { recursive: true });
  for (const [rel, content] of emitted) {
    const full = path.join(options.outDir, ...rel.split("/"));
    assertNoSymlinkUnder(options.outDir, full);
    if (!fs.existsSync(full) || fs.readFileSync(full, "utf8") !== content) {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      assertNoSymlinkUnder(options.outDir, full);
      fs.writeFileSync(full, content, "utf8");
      changed = true;
    }
  }
  console.log(
    `penguin-kit docs: ${changed ? "wrote" : "unchanged"} ${options.outDir} (${emitted.size} files for ${pkg})`,
  );
  return { outDir: options.outDir, pkg, fileCount: emitted.size, changed };
}
