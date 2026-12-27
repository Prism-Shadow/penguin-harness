import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { findPackageJSON } from "node:module";
import { pathToFileURL } from "node:url";
import type { Command } from "commander";
import type { PenguinKitIo } from "./kit-context.js";

type Edge = { path: string; external?: boolean };
type Meta = {
  inputs: Record<string, { imports: Edge[] }>;
  outputs: Record<
    string,
    {
      bytes: number;
      entryPoint?: string;
      imports: Edge[];
      inputs: Record<string, { bytesInOutput: number }>;
    }
  >;
};

function dependency(file: string) {
  const parts = file.split("/");
  const at = parts.lastIndexOf("node_modules");
  if (at < 0) return;
  return parts.slice(at + 1, at + (parts[at + 1]?.startsWith("@") ? 3 : 2)).join("/");
}

// esbuild records paths relative to the build cwd, which can be a workspace ancestor.
function buildRoot(dir: string, output: string) {
  const dist = resolve(dir, "dist") + sep;
  let root = dir;
  while (!resolve(root, output).startsWith(dist) || !existsSync(resolve(root, output))) {
    if (root === dirname(root)) throw new Error("Cannot locate build root for " + output);
    root = dirname(root);
  }
  return root;
}

// A chunk may have several importers. Only start from entries that reach this output.
function parents(meta: Meta, name: string, refs: Map<string, Set<string>>) {
  const from = new Map<string, string | undefined>();
  const included = new Set<string>();
  const pending = new Set([name]);
  for (const output of pending) {
    const out = meta.outputs[output]!;
    for (const input of Object.keys(out.inputs)) included.add(input);
    const entry = out.entryPoint;
    if (entry) from.set(entry, undefined);
    else for (const parent of refs.get(output) ?? []) pending.add(parent);
  }
  // Prefer edges retained in this output. A re-export can disappear entirely, so
  // fill in missing paths from the input graph without replacing retained paths.
  for (const retainedOnly of [true, false]) {
    for (const file of from.keys()) {
      for (const edge of meta.inputs[file]?.imports ?? []) {
        if (edge.external || from.has(edge.path)) continue;
        if (!retainedOnly || included.has(edge.path)) from.set(edge.path, file);
      }
    }
  }
  return from;
}

function analyze(dirs: string[], why?: string) {
  const rows = new Map<string, { bytes: number; extra: number; files: Set<string> }>();
  const largest = new Map<string, number>();
  const hashes = new Map<string, string>();
  const lines: string[] = [];
  let total = 0;
  let identical = 0;
  for (const dir of new Set(dirs.map((d) => realpathSync(d)))) {
    const local = relative(process.cwd(), dir) || ".";
    const path = resolve(dir, "dist/metafile-esm.json");
    const meta: Meta = JSON.parse(readFileSync(path, "utf8"));
    const outputs = Object.entries(meta.outputs).filter(([name]) => /\.[cm]?js$/.test(name));
    if (!outputs.length) throw new Error("No JavaScript outputs: " + path);
    const root = buildRoot(dir, outputs[0]![0]);
    const refs = new Map<string, Set<string>>();
    for (const [name, out] of outputs) {
      for (const edge of out.imports) {
        if (edge.external) continue;
        const importers = refs.get(edge.path) ?? new Set<string>();
        importers.add(name);
        refs.set(edge.path, importers);
      }
    }
    let bytes = 0;
    let shared = 0;
    let emitted = 0;
    const paths = new Set<string>();
    for (const [name, out] of outputs) {
      const file = resolve(root, name);
      const from = why ? parents(meta, name, refs) : undefined;
      const data = readFileSync(file);
      // tsup can append source map links after esbuild measures the output.
      emitted += out.bytes;
      bytes += data.length;
      if ((refs.get(name)?.size ?? 0) > 1) shared += data.length;
      const hash = createHash("sha256").update(data).digest("hex");
      const previous = hashes.get(hash);
      const label = relative(process.cwd(), file);
      if (previous) {
        identical += data.length;
        lines.push(label + " identical to " + previous + " (" + data.length + " B)");
      } else hashes.set(hash, label);
      for (const [input, { bytesInOutput: n }] of Object.entries(out.inputs)) {
        if (!n) continue;
        const key = resolve(root, input);
        let pkg = dependency(input);
        if (!pkg) {
          const manifest = existsSync(key) && findPackageJSON(pathToFileURL(key));
          pkg = manifest ? relative(process.cwd(), dirname(manifest)) || "." : local;
        }
        if (why && why !== pkg) continue;
        const row = rows.get(pkg) ?? { bytes: 0, extra: 0, files: new Set<string>() };
        const max = largest.get(key) ?? 0;
        row.bytes += n;
        row.extra += Math.min(n, max);
        largest.set(key, Math.max(n, max));
        row.files.add(label);
        rows.set(pkg, row);
        if (why && !paths.has(label)) {
          const chain = [input];
          for (let p = from?.get(input); p; p = from?.get(p)) chain.unshift(p);
          paths.add(label);
          const names = chain.map((p) => dependency(p) ?? p);
          const trace = names.filter((n, i) => n !== names[i - 1]).join(" -> ");
          lines.push(label + (from?.has(input) ? " (candidate path): " + trace : ": " + input));
        }
      }
    }
    if (why && !paths.size) lines.push(local + ": no emitted input for " + why);
    if (bytes !== emitted) {
      lines.push(local + ": esbuild reported " + emitted + " B before postprocessing");
    }
    total += bytes;
    lines.push(
      local + ": " + bytes + " B JS (" + shared + " B referenced multiple times, counted once)",
    );
  }
  lines.push(
    "JS on disk: " + total + " B; identical whole-file copies beyond first: " + identical + " B",
  );
  lines.push("Attributed B | Repeat estimate B | Outputs | Package or local build");
  for (const [pkg, row] of [...rows].sort((a, b) => b[1].bytes - a[1].bytes)) {
    lines.push([row.bytes, row.extra, row.files.size, pkg].join(" | "));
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
    .option("-i, --why <package>", "Show a candidate import path per matching output")
    .addHelpText(
      "after",
      "\nReads dist/metafile-esm.json from tsup --metafile (default: current package)." +
        "\n\nExamples:\n  pek size\n  pek size packages/server plugins/backup" +
        "\n  pek size plugins/backup plugins/task-manager -i hono",
    )
    .action((dirs: string[], opts: { why?: string }) =>
      io.stdout(analyze(dirs.length ? dirs : ["."], opts.why)),
    );
}
