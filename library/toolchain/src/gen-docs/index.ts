/**
 * gen-docs (`penguin-kit docs` / `pek docs`): single-package AST Markdown reference generator for PenguinHarness plugins.
 *
 * Reads one plugin package's `package.json` and `--project` tsconfig(s), extracts `@Module`,
 * `@Component`, `@Interface`, HTTP routes, CLI commands, Workbenches, System Apps, Session
 * Workbenches, and slot contributions from the TypeScript AST, and emits a self-contained
 * `<out>/` directory (`plugin-index.json`, `index.md`, and per-symbol `.md` pages).
 */
import { buildCommand, type CommandContext } from "@stricli/core";
import fs from "node:fs";
import path from "node:path";
import { loadTypeScript } from "../gen-ifaces/project.js";
import { nonEmptyString, UsageError } from "../kit-context.js";
import { extractPackageDocs } from "./extract.js";
import { renderPackageDocs } from "./render.js";
import type { GenDocsOptions } from "./types.js";

export type { GenDocsOptions } from "./types.js";

interface DocsFlags {
  readonly project?: readonly string[];
  readonly out: string;
  readonly sources?: readonly string[];
  readonly check: boolean;
}

/** Declarative Stricli command for `penguin-kit docs` (does not depend on `GenIfacesHost`). */
export const docsCmd = buildCommand<DocsFlags, [], CommandContext>({
  docs: {
    brief: "Generate plugin Markdown reference docs",
  },
  parameters: {
    flags: {
      project: {
        kind: "parsed",
        parse: nonEmptyString,
        variadic: true,
        optional: true,
        placeholder: "tsconfig",
        brief: "TypeScript project file(s) to inspect (defaults to tsconfig.json)",
      },
      out: {
        kind: "parsed",
        parse: nonEmptyString,
        default: "docs",
        placeholder: "dir",
        brief: "Target output directory for generated Markdown docs",
      },
      sources: {
        kind: "parsed",
        parse: nonEmptyString,
        variadic: true,
        optional: true,
        placeholder: "dir",
        brief: "Restrict extraction to source files under these directories",
      },
      check: {
        kind: "boolean",
        default: false,
        brief: "Verify existing generated docs are up to date without writing",
      },
    },
    aliases: {
      p: "project",
      o: "out",
    },
  },
  func(flags) {
    const projects =
      flags.project && flags.project.length > 0
        ? flags.project.map((p) => path.resolve(p))
        : [path.resolve("tsconfig.json")];
    const result = runGenDocs({
      projects,
      outDir: path.resolve(flags.out),
      sourceRoots: (flags.sources ?? []).map((s) => path.resolve(s)),
      checkOnly: flags.check,
    });
    if (!flags.check) {
      this.process.stdout.write(
        `penguin-kit docs: ${result.changed ? "wrote" : "unchanged"} ${result.outDir} (${result.fileCount} files for ${result.pkg})\n`,
      );
    }
  },
});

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
} {
  const pkgRoot = findPackageRoot(path.dirname(options.projects[0]!));
  if (path.resolve(options.outDir) === path.resolve(pkgRoot)) {
    throw new UsageError(
      "penguin-kit docs: --out must be a dedicated subdirectory, not the package root",
    );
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
        throw new Error(`penguin-kit docs: ${full} is stale`);
      }
    }
    return { outDir: options.outDir, pkg, fileCount: emitted.size, changed: false };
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
  return { outDir: options.outDir, pkg, fileCount: emitted.size, changed };
}
