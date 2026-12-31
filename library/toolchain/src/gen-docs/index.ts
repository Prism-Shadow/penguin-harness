/**
 * gen-docs (`penguin-kit docs` / `pek docs`): single-package AST Markdown reference generator for PenguinHarness plugins.
 *
 * Reads one plugin package's `package.json` and `--project` tsconfig(s), extracts `@Module`,
 * `@Component`, `@Interface`, HTTP routes, CLI commands, Workbenches, System Apps, Session
 * Workbenches, and slot contributions from the TypeScript AST, and emits a self-contained
 * `<out>/` directory (`plugin-index.json`, `index.md`, and per-symbol `.md` pages).
 *
 * One page there is written by hand: `<out>/guide.md`, the plugin's doc for the Agent that uses it
 * (when to use it, how, its limits, how to extend it). It is never written here; `index.md` names
 * it first.
 */
import type { Command } from "commander";
import fs from "node:fs";
import path from "node:path";
import { loadTypeScript } from "../gen-ifaces/project.js";
import {
  collectOptionValue,
  nonEmptyOptionValue,
  UsageError,
  type PenguinKitIo,
} from "../kit-context.js";
import { extractPackageDocs } from "./extract.js";
import { GUIDE_FILE, renderPackageDocs } from "./render.js";
import type { GenDocsOptions } from "./types.js";

export {
  extractClassCliInfo,
  extractClassHttpEndpoints,
  extractCommanderInfo,
  extractEndpoints,
  lineOf,
  resolveIdentDecl,
} from "./extract-apis.js";
export type { ExtractedCliOption } from "./extract-apis.js";
export {
  mergeHonoPath,
  renderCliPageMd,
  renderHttpPageMd,
  renderIfacePageMd,
  renderMembersSectionMd,
  renderNodePageMd,
} from "./render.js";
export type { MdNodePageInput, MdPageMember } from "./render.js";
export type { GenDocsOptions } from "./types.js";

interface DocsOpts {
  project: string[];
  out: string;
  sources: string[];
  check: boolean;
}

/** Register `penguin-kit docs` on a Commander program. */
export function registerDocsCommand(parent: Command, io: PenguinKitIo): void {
  parent
    .command("docs")
    .description("Generate plugin Markdown reference docs")
    .option(
      "-p, --project <tsconfig>",
      "TypeScript project file(s) to inspect (defaults to tsconfig.json)",
      collectOptionValue("--project"),
      [],
    )
    .option(
      "-o, --out <dir>",
      "Target output directory for generated Markdown docs",
      nonEmptyOptionValue("--out"),
      "docs",
    )
    .option(
      "--sources <dir>",
      "Restrict extraction to source files under these directories",
      collectOptionValue("--sources"),
      [],
    )
    .option("--check", "Verify existing generated docs are up to date without writing", false)
    .action((opts: DocsOpts) => {
      const projects =
        opts.project.length > 0
          ? opts.project.map((p) => path.resolve(p))
          : [path.resolve("tsconfig.json")];
      const result = runGenDocs({
        projects,
        outDir: path.resolve(opts.out),
        sourceRoots: opts.sources.map((s) => path.resolve(s)),
        checkOnly: opts.check,
      });
      if (!opts.check) {
        io.stdout(
          `penguin-kit docs: ${result.changed ? "wrote" : "unchanged"} ${result.outDir} (${result.fileCount} files for ${result.pkg})\n`,
        );
        if (!result.guide) {
          io.stderr(
            `penguin-kit docs: ${result.pkg} has no ${path.join(opts.out, GUIDE_FILE)}: write one, so an Agent knows when to use the plugin, how, its limits and how to extend it\n`,
          );
        }
      }
    });
}

function findPackageRoot(startDir: string): string {
  for (let dir = startDir; ;) {
    if (fs.existsSync(path.join(dir, "package.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return startDir;
    dir = parent;
  }
}

/** Generate a self-contained plugin Markdown docs directory (`plugin-index.json` + `.md` pages). */
export function runGenDocs(options: GenDocsOptions): {
  outDir: string;
  pkg: string;
  fileCount: number;
  changed: boolean;
  /** Whether the plugin has its hand-written `guide.md`. */
  guide: boolean;
} {
  if (options.projects.length === 0) {
    throw new UsageError("penguin-kit docs: no --project tsconfig specified");
  }
  for (const proj of options.projects) {
    if (!fs.existsSync(proj)) {
      throw new UsageError(`penguin-kit docs: tsconfig not found: ${proj}`);
    }
  }
  const pkgRoot = findPackageRoot(path.dirname(options.projects[0]!));
  if (path.resolve(options.outDir) === path.resolve(pkgRoot)) {
    throw new UsageError(
      "penguin-kit docs: --out must be a dedicated subdirectory, not the package root",
    );
  }
  const pkgJsonPath = path.join(pkgRoot, "package.json");
  if (!fs.existsSync(pkgJsonPath)) {
    throw new UsageError(`penguin-kit docs: package.json not found near ${options.projects[0]}`);
  }
  const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")) as {
    name?: string;
    description?: string;
  };
  const pkg = pkgJson.name ?? path.basename(pkgRoot);
  const pkgDesc = (pkgJson.description ?? "").trim();
  const tsMod = loadTypeScript();

  const extracted = extractPackageDocs(tsMod, options, pkgRoot, pkg, pkgDesc);
  const guide = fs.existsSync(path.join(options.outDir, GUIDE_FILE));
  const emitted = renderPackageDocs(extracted, guide);

  let changed = false;
  if (options.checkOnly) {
    for (const [rel, content] of emitted) {
      const full = path.join(options.outDir, ...rel.split("/"));
      if (!fs.existsSync(full) || fs.readFileSync(full, "utf8") !== content) {
        throw new Error(`penguin-kit docs: ${full} is stale`);
      }
    }
    return { outDir: options.outDir, pkg, fileCount: emitted.size, changed: false, guide };
  }

  fs.mkdirSync(options.outDir, { recursive: true });
  for (const [rel, content] of emitted) {
    const full = path.join(options.outDir, ...rel.split("/"));
    if (!fs.existsSync(full) || fs.readFileSync(full, "utf8") !== content) {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, "utf8");
      changed = true;
    }
  }
  return { outDir: options.outDir, pkg, fileCount: emitted.size, changed, guide };
}
