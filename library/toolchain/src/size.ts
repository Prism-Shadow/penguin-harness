import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Command } from "commander";
import type { Metafile } from "esbuild";
import { UsageError, type PenguinKitIo } from "./kit-context.js";

type Options = { why?: string; buildRoot?: string };

function dependency(file: string) {
  const parts = file.split("/");
  const at = parts.lastIndexOf("node_modules");
  if (at < 0) return;
  return parts.slice(at + 1, at + (parts[at + 1]?.startsWith("@") ? 3 : 2)).join("/");
}

// Leave the import graph intact. Ask esbuild to explain one contribution per output.
function explain(meta: Metafile, outputs: Metafile["outputs"]) {
  // esbuild needs entry points even when only their shared chunk contributed bytes.
  if (Object.values(outputs).some((out) => !out.entryPoint)) {
    for (const [name, out] of Object.entries(meta.outputs)) {
      if (out.entryPoint) outputs[name] ??= { ...out, inputs: {} };
    }
  }
  const require = createRequire(resolve("package.json"));
  try {
    require.resolve("esbuild");
  } catch {
    return "Import trace unavailable: install esbuild in the calling project.";
  }
  const { analyzeMetafileSync } = require("esbuild") as typeof import("esbuild");
  return analyzeMetafileSync({ ...meta, outputs }, { verbose: true, color: false }).trimEnd();
}

const archiveHint = "For the shipped files, run npm pack --dry-run --json ./plugin.tgz";

function analyze(dirs: string[], { why, buildRoot }: Options) {
  const rows = new Map<string, { bytes: number; extra: number; files: Set<string> }>();
  const largest = new Map<string, number>();
  const hashes = new Map<string, string>();
  const lines: string[] = [];
  // A build can preserve a symlink or resolve it. Never require the source to still exist.
  const paths = why ? [resolve(why)] : [];
  if (why && existsSync(why)) paths.push(realpathSync(why));
  const cwd = buildRoot ? realpathSync(buildRoot) : undefined;
  let total = 0;
  let identical = 0;
  for (const dir of new Set(dirs.map((d) => realpathSync(d)))) {
    const local = relative(process.cwd(), dir) || ".";
    const root = cwd ?? dir;
    const dist = resolve(dir, "dist");
    const path = resolve(dist, "metafile-esm.json");
    let raw: string;
    try {
      raw = readFileSync(path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      throw new UsageError(
        `${local}: no dist/metafile-esm.json. JS attribution requires tsup --metafile. ${archiveHint}`,
      );
    }
    const meta: Metafile = JSON.parse(raw);
    const outputs = Object.entries(meta.outputs).filter(([name]) => /\.[cm]?js$/.test(name));
    if (!outputs.length) throw new Error("No JavaScript outputs: " + path);
    const refs = new Map<string, number>();
    for (const [, out] of outputs) {
      const imports = out.imports.filter((e) => !e.external).map((e) => e.path);
      for (const target of new Set(imports)) refs.set(target, (refs.get(target) ?? 0) + 1);
    }
    let shared = 0;
    let bytes = 0;
    let emitted = 0;
    const matches: Metafile["outputs"] = {};
    for (const [name, out] of outputs) {
      const file = resolve(root, name);
      if (!file.startsWith(dist + sep)) {
        throw new UsageError(
          `${name} is outside ${dist}. Set --build-root to the tsup working directory.`,
        );
      }
      const data = readFileSync(file);
      // tsup can append source map links after esbuild measures the output.
      emitted += out.bytes;
      bytes += data.length;
      if ((refs.get(name) ?? 0) > 1) shared += data.length;
      const hash = createHash("sha256").update(data).digest("hex");
      const previous = hashes.get(hash);
      const label = relative(process.cwd(), file);
      if (previous) {
        identical += data.length;
        lines.push(label + " identical to " + previous + " (" + data.length + " B)");
      } else hashes.set(hash, label);
      let best = 0;
      for (const [input, contribution] of Object.entries(out.inputs)) {
        const n = contribution.bytesInOutput;
        if (!n) continue;
        const key = resolve(root, input);
        const pkg = dependency(input);
        if (why && pkg && pkg !== why) continue;
        if (why && !pkg && !paths.some((p) => key === p || key.startsWith(join(p, sep)))) continue;
        const localPath = relative(process.cwd(), key);
        const source = pkg ?? (isAbsolute(localPath) ? localPath : "." + sep + localPath);
        const row = rows.get(source) ?? { bytes: 0, extra: 0, files: new Set<string>() };
        const max = largest.get(key) ?? 0;
        row.bytes += n;
        row.extra += Math.min(n, max);
        largest.set(key, Math.max(n, max));
        row.files.add(label);
        rows.set(source, row);
        if (why && n > best) {
          matches[name] = { ...out, inputs: { [input]: contribution } };
          best = n;
        }
      }
    }
    total += bytes;
    lines.push(`${local}: ${bytes} B JS on disk; ${emitted} B from esbuild`);
    if (shared) lines.push(`${shared} B referenced multiple times, counted once`);
    if (why) {
      if (Object.keys(matches).length) lines.push(explain(meta, matches));
      else lines.push(local + ": no emitted input for " + why);
    }
  }
  lines.push(
    "JS on disk: " + total + " B; identical whole-file copies beyond first: " + identical + " B",
  );
  lines.push("Attributed B | Repeat estimate B | Outputs | Package or source path");
  for (const [source, row] of [...rows].sort((a, b) => b[1].bytes - a[1].bytes)) {
    lines.push([row.bytes, row.extra, row.files.size, source].join(" | "));
  }
  lines.push(
    "Repeat estimate: same input path across outputs minus its largest contribution; not byte equality or savings.",
  );
  return lines.join("\n") + "\n";
}

export function registerSizeCommand(program: Command, io: PenguinKitIo) {
  program
    .command("size [dirs...]")
    .description("Show what contributes to JavaScript bundle size")
    .option(
      "--build-root <dir>",
      "Working directory used by tsup (default: each package directory)",
    )
    .option(
      "-i, --why <package-or-path>",
      "Filter by package or path; trace with esbuild resolved from the current directory",
    )
    .addHelpText(
      "after",
      "\nReads dist/metafile-esm.json from tsup --metafile (default: current package)." +
        `\n${archiveHint}` +
        "\nCompare size (archive bytes) with unpackedSize and files[].size (uncompressed bytes)." +
        "\nUse pek size only for JS outputs from that same build, not to estimate download savings." +
        "\n\nExamples:\n  pek size\n  pek size packages/server plugins/backup" +
        "\n  pek size plugins/backup plugins/task-manager -i hono" +
        "\n  pek size packages/example --build-root . -i library/http",
    )
    .action((dirs: string[], opts: Options) =>
      io.stdout(analyze(dirs.length ? dirs : ["."], opts)),
    );
}
