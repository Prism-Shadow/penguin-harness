import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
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

function owner(file: string, local: string) {
  const at = file.lastIndexOf("node_modules/");
  if (at < 0) return local;
  const parts = file.slice(at + "node_modules/".length).split("/");
  return parts.slice(0, parts[0]?.startsWith("@") ? 2 : 1).join("/");
}

// One shortest import path per input, including re-exports that emitted no code.
function parents(meta: Meta) {
  const from = new Map<string, string | undefined>();
  for (const out of Object.values(meta.outputs)) {
    if (out.entryPoint) from.set(out.entryPoint, undefined);
  }
  for (const file of from.keys()) {
    for (const edge of meta.inputs[file]?.imports ?? []) {
      if (!edge.external && !from.has(edge.path)) from.set(edge.path, file);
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
    const from = why ? parents(meta) : undefined;
    const refs = new Map<string, number>();
    for (const out of Object.values(meta.outputs)) {
      for (const edge of out.imports) {
        if (!edge.external) refs.set(edge.path, (refs.get(edge.path) ?? 0) + 1);
      }
    }
    let bytes = 0;
    let shared = 0;
    let emitted = 0;
    const paths = new Set<string>();
    for (const [name, out] of Object.entries(meta.outputs)) {
      if (!/\.[cm]?js$/.test(name)) continue;
      const file = resolve(dir, name);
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
      for (const [input, { bytesInOutput: n }] of Object.entries(out.inputs)) {
        if (!n) continue;
        const key = resolve(dir, input);
        // A sibling workspace source belongs to the same row in every consuming build.
        const boundary = key.lastIndexOf(sep + "src" + sep);
        const source = boundary < 0 ? key : key.slice(0, boundary);
        const pkg = owner(input, relative(process.cwd(), source) || ".");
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
          const names = chain.map((p) => owner(p, p));
          lines.push(label + ": " + names.filter((n, i) => n !== names[i - 1]).join(" -> "));
        }
      }
    }
    if (!bytes) throw new Error("No JavaScript outputs: " + path);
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
    .option("-i, --why <package>", "Show one import path per matching output")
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
