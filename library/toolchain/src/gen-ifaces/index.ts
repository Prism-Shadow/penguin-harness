/**
 * gen-ifaces: project every interface class (`@Interface()`, or `extends Interface<…>()`) and
 * every `@Component` / `@Module` class of a package into the kernel's signature-level form
 * (`kernel/sig.ts`) and write ONE `ifaces.json` per package.
 */
import fs from "node:fs";
import path from "node:path";
import type ts from "typescript";
import {
  buildModuleManifests,
  collectModuleClasses,
  collectPluginDeclaration,
  resolveDeferredChildrenAndWiring,
} from "./collect-modules.js";
import { writeOrCheckOutputs } from "./emit.js";
import { extractFeatureTable } from "./extract-features.js";
import {
  checkDecoratedInterface,
  createLiteralReaders,
  isInterfaceClassDecl,
  where,
} from "./literals.js";
import { createNameResolvers, loadTypeScript, readInterfaceProject } from "./project.js";
import { createTypeProjector } from "./type-projector.js";
import type { CliOptions, GenIfacesHost, GenState, SlotCompanion } from "./types.js";
export type { GenIfacesHost } from "./types.js";

function parseCliArgs(argv: readonly string[]): CliOptions {
  const projects: string[] = [];
  const sourceRoots: string[] = [];
  const projectSourceRoots: string[] = [];
  const excludeGlobs: string[] = [];
  let outPath: string | null = null;
  let componentsOut: string | null = null;
  let checkOnly = false;
  let rootModulesOnly = false;

  const takeOperand = (flag: string, next: string | undefined): string => {
    if (next === undefined || next === "" || next.startsWith("-")) {
      console.error(`gen-ifaces: missing value for ${flag}`);
      process.exit(2);
    }
    return next;
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--project") {
      projects.push(takeOperand(arg, argv[++i]));
    } else if (arg === "--out") {
      outPath = takeOperand(arg, argv[++i]);
    } else if (arg === "--components-out") {
      componentsOut = takeOperand(arg, argv[++i]);
    } else if (arg === "--sources") {
      sourceRoots.push(`${path.resolve(takeOperand(arg, argv[++i])).split(path.sep).join("/")}/`);
    } else if (arg === "--project-sources") {
      projectSourceRoots.push(
        `${path.resolve(takeOperand(arg, argv[++i])).split(path.sep).join("/")}/`,
      );
    } else if (arg === "--exclude") {
      excludeGlobs.push(path.resolve(takeOperand(arg, argv[++i])).split(path.sep).join("/"));
    } else if (arg === "--check") {
      checkOnly = true;
    } else if (arg === "--root-modules") {
      rootModulesOnly = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "usage: penguin-kit build [--project <tsconfig> ...] [--project-sources <dir>] [--out <ifaces.json>] [--components-out <cli-commands.gen.ts>] [--exclude <glob>] [--root-modules] [--check]",
      );
      process.exit(0);
    }
  }

  if (projects.length === 0 && fs.existsSync(path.resolve("tsconfig.json"))) {
    projects.push("tsconfig.json");
  }
  if (outPath === null) outPath = "ifaces.json";

  if (projects.length === 0) {
    console.error(
      "usage: penguin-kit build --project <tsconfig> [--project ...] [--project-sources <dir>] [--out <ifaces.json>] [--components-out <cli-commands.gen.ts>] [--exclude <glob>] [--root-modules] [--check]",
    );
    process.exit(2);
  }

  return {
    projects,
    outPath,
    componentsOut,
    checkOnly,
    rootModulesOnly,
    sourceRoots,
    projectSourceRoots,
    excludeGlobs,
  };
}

export function runGenIfaces(argv: readonly string[], host: GenIfacesHost): void {
  const options = parseCliArgs(argv);
  const tsMod = loadTypeScript();
  const names = createNameResolvers();

  const excluded = (fileName: string): boolean =>
    options.excludeGlobs.some((glob) => {
      const pattern = glob
        .replace(/[.+{}()[\]^$|\\?]/g, "\\$&")
        .replace(/(?<=^|\/)\*\*\//g, "\u0000")
        .replace(/\*\*/g, "\u0001")
        .replace(/\*/g, "[^/]*")
        .replaceAll("\u0000", "(?:[^/]*/)*")
        .replaceAll("\u0001", ".*");
      return new RegExp(`^${pattern}$`).test(fileName);
    });

  const projectsFile = (sf: ts.SourceFile): boolean =>
    !sf.isDeclarationFile &&
    (!sf.fileName.includes("/node_modules/") ||
      options.projectSourceRoots.some((root) => sf.fileName.startsWith(root))) &&
    (options.sourceRoots.length === 0 ||
      options.sourceRoots.some((root) => sf.fileName.startsWith(root))) &&
    !excluded(sf.fileName);

  const state: GenState = {
    ts: tsMod,
    options,
    names,
    warnings: [],
    errors: [],
    fatalErrors: [],
    table: {},
    exportAliases: new Map(),
    ownerByKey: new Map(),
    implementationDeps: [],
    types: {},
    manifests: {},
    pluginDecl: null,
    browserDecl: null,
    ownPackage: undefined,
    moduleNameByClassName: new Map(),
    moduleNameBySymbol: new Map(),
    pendingChildren: [],
    moduleClasses: new Map(),
    namedNodes: new Set(),
    manifestOwner: new Map(),
    projectsFile,
    isExternalHostSource: (sf: ts.SourceFile) =>
      !sf.isDeclarationFile && !sf.fileName.includes("/node_modules/") && !projectsFile(sf),
  };

  const inputs = readInterfaceProject(tsMod, options.projects);
  const program = tsMod.createProgram(inputs);
  const roots = new Set(inputs.rootNames.map((file) => path.resolve(file)));
  const isModuleSource = (sf: ts.SourceFile) =>
    state.projectsFile(sf) && (!options.rootModulesOnly || roots.has(path.resolve(sf.fileName)));
  const checker = program.getTypeChecker();
  if (state.ownPackage === undefined) {
    state.ownPackage = names.packageNameOf(inputs.rootNames[0] ?? options.projects[0]!);
  }

  const sourceFiles = program.getSourceFiles().filter((sf) => state.projectsFile(sf));
  const literals = createLiteralReaders(tsMod, checker, state.errors);
  const componentKeyBySymbol = collectModuleClasses(
    state,
    program,
    checker,
    literals,
    isModuleSource,
  );
  collectPluginDeclaration(state, program, checker, isModuleSource);

  const projector = createTypeProjector(state, checker, componentKeyBySymbol);

  // Every exported interface class (either spelling) anywhere in the package is
  // a table entry, and an exported `<Name>Slots` interface beside one names its slots;
  // everything else is a data type, reached only through references.
  const slotCompanions: SlotCompanion[] = [];
  for (const sf of sourceFiles) {
    const moduleSymbol = checker.getSymbolAtLocation(sf);
    if (!moduleSymbol) continue;
    for (const exp of checker.getExportsOfModule(moduleSymbol)) {
      const symbol = exp.flags & tsMod.SymbolFlags.Alias ? checker.getAliasedSymbol(exp) : exp;
      const decl = symbol.declarations?.[0];
      if (!decl) continue;
      const name = symbol.getName();
      if (tsMod.isInterfaceDeclaration(decl) && name.endsWith("Slots")) {
        slotCompanions.push({ symbol, decl, owner: name.slice(0, -"Slots".length), sf });
        continue;
      }
      if (!isInterfaceClassDecl(tsMod, decl)) continue;
      checkDecoratedInterface(tsMod, decl, path.relative(process.cwd(), sf.fileName), state.errors);
      projector.keyOf(symbol, decl, sf);
    }
  }
  for (const [sym, { node }] of state.moduleClasses) {
    if (componentKeyBySymbol.has(sym)) projector.keyOf(sym, node);
  }
  projector.drainPending();

  buildModuleManifests(state, checker, literals, projector, componentKeyBySymbol);
  projector.drainPending();

  for (const { symbol, decl, owner, sf } of slotCompanions) {
    const modSym = checker.getSymbolAtLocation(sf);
    const ownerExp = modSym
      ? checker.getExportsOfModule(modSym).find((e) => e.getName() === owner)
      : undefined;
    const ownerSym =
      ownerExp &&
      (ownerExp.flags & tsMod.SymbolFlags.Alias ? checker.getAliasedSymbol(ownerExp) : ownerExp);
    const key = ownerSym && projector.keys.get(ownerSym);
    if (!key || !state.table[key]) {
      state.errors.push(
        `${where(decl)}: '${symbol.getName()}' has no interface '${owner}' in the same module to attach to`,
      );
      continue;
    }
    state.table[key]!.slots = projector.slotsOf(symbol, decl);
  }
  projector.drainPending();

  resolveDeferredChildrenAndWiring(state);

  for (const [alias, primary] of state.exportAliases) {
    if (state.table[primary] !== undefined) state.table[alias] = state.table[primary]!;
  }

  const extractedFeatures = extractFeatureTable(state, host);
  if (extractedFeatures.features !== undefined) state.features = extractedFeatures.features;
  if (extractedFeatures.byFeature !== undefined) state.byFeature = extractedFeatures.byFeature;
  if (extractedFeatures.deps !== undefined) state.deps = extractedFeatures.deps;

  for (const w of state.warnings) console.warn(`gen-ifaces: warning: ${w}`);
  for (const dep of state.implementationDeps) {
    state.errors.push(
      `${dep}: a @Use field names an implementation; require the interface it implements`,
    );
  }
  state.errors.unshift(...state.fatalErrors);
  if (state.errors.length > 0) {
    for (const e of state.errors) console.error(`gen-ifaces: error: ${e}`);
    process.exit(1);
  }

  writeOrCheckOutputs(state, host);
}
