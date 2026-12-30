import fs from "node:fs";
import path from "node:path";
import { findPackageRoot } from "../kit-context.js";
import type { GenState, Ts } from "./types.js";

/** Only a Workbench declaring the precompiled entry opts in. Source-only
 * Workbenches still belong to the live compiler, as do their UI pages. */
export function buildWorkbenches({ ts, manifests, pluginFile, options }: GenState): void {
  if (!pluginFile) return;
  const root = fs.realpathSync(findPackageRoot(path.dirname(pluginFile)));
  for (const { contributes } of Object.values(manifests)) {
    const entries = contributes["PluginLibraryModule.workbenches"];
    if (!Array.isArray(entries)) continue;
    for (const { path: relative } of entries) {
      const dir = fs.realpathSync(path.resolve(root, relative));
      if (!dir.startsWith(root + path.sep)) throw Error(`Workbench outside plugin: ${relative}`);
      buildWorkbench(ts, dir, { checkOnly: options.checkOnly });
    }
  }
}

/** Return false for source-only packages that do not opt in to precompilation. */
export function buildWorkbench(
  ts: Ts,
  dir: string,
  { outputRoot = dir, checkOnly = false }: { outputRoot?: string; checkOnly?: boolean } = {},
): boolean {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  if (pkg.main !== "./dist/index.js" && pkg.main !== "dist/index.js") return false;
  if (pkg.type !== "module") throw Error(`Expected an ESM Workbench at ${dir}`);
  const outDir = path.join(outputRoot, "dist");
  // Only emit the handler graph. The live compiler separately checks the installed host contract.
  const input = path.join(dir, "index.ts");
  if (!fs.existsSync(input)) throw Error("Missing Workbench source: " + input);
  const program = ts.createProgram([input], {
    rootDir: dir,
    outDir,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    types: [],
    allowJs: true,
    noCheck: true,
    noEmitOnError: true,
  });
  const result = program.emit(undefined, (file, text) => {
    file = path.resolve(file);
    if (!file.startsWith(outDir + path.sep)) throw Error(`Invalid Workbench output: ${file}`);
    for (let p = file; p !== outputRoot; p = path.dirname(p)) {
      if (fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink())
        throw Error(`Refusing linked Workbench output: ${p}`);
    }
    if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === text) return;
    if (checkOnly) throw Error(`${file} is stale — run pek build`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  });
  if (result.emitSkipped)
    throw Error(ts.formatDiagnostics(result.diagnostics, ts.createCompilerHost({})));
  return true;
}
