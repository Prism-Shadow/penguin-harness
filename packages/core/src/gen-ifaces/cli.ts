/**
 * gen-ifaces: project every interface class (`@Interface()`, or `extends Interface<…>()`) and
 * every `@Component` / `@Module` class of a package into the kernel's signature-level form
 * (`kernel/sig.ts`) and write ONE `ifaces.json` per package.
 */
import path from "node:path";
import type ts from "typescript";
import {
  buildModuleManifests,
  collectModuleClasses,
  collectPluginDeclaration,
  resolveDeferredChildrenAndWiring,
} from "./collect-modules.js";
import { writeOrCheckOutputs } from "./emit.js";
import {
  checkDecoratedInterface,
  createLiteralReaders,
  isInterfaceClassDecl,
  where,
} from "./literals.js";
import { createNameResolvers, loadTypeScript, readInterfaceProject } from "./project.js";
import { createTypeProjector } from "./type-projector.js";
import type { CliOptions, GenState, SlotCompanion } from "./types.js";

function parseCliArgs(argv: readonly string[]): CliOptions {
  const projects: string[] = [];
  const sourceRoots: string[] = [];
  let outPath: string | null = null;
  let componentsOut: string | null = null;
  let checkOnly = false;
  let rootModulesOnly = false;

  const missingOperand = (flag: string): never => {
    console.error(`gen-ifaces: missing value for ${flag}`);
    process.exit(2);
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--project") {
      if (i + 1 >= argv.length) missingOperand(arg);
      projects.push(argv[++i]!);
    } else if (arg === "--out") {
      if (i + 1 >= argv.length) missingOperand(arg);
      outPath = argv[++i]!;
    } else if (arg === "--components-out") {
      if (i + 1 >= argv.length) missingOperand(arg);
      componentsOut = argv[++i]!;
    } else if (arg === "--sources") {
      if (i + 1 >= argv.length) missingOperand(arg);
      sourceRoots.push(`${path.resolve(argv[++i]!).split(path.sep).join("/")}/`);
    } else if (arg === "--check") {
      checkOnly = true;
    } else if (arg === "--root-modules") {
      rootModulesOnly = true;
    }
  }

  if (projects.length === 0 || outPath === null) {
    console.error(
      "usage: gen-ifaces --project <tsconfig> [--project ...] --out <ifaces.json> [--components-out <cli-commands.gen.ts>] [--root-modules] [--check]",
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
  };
}

function runGenIfaces(argv: readonly string[] = process.argv.slice(2)): void {
  const tsMod = loadTypeScript();
  const options = parseCliArgs(argv);
  const names = createNameResolvers();

  const state: GenState = {
    ts: tsMod,
    options,
    names,
    warnings: [],
    errors: [],
    table: {},
    exportAliases: new Map(),
    implementationDeps: [],
    types: {},
    manifests: {},
    pluginDecl: null,
    ownPackage: undefined,
    moduleNameByClassName: new Map(),
    moduleNameBySymbol: new Map(),
    pendingChildren: [],
    moduleClasses: new Map(),
    namedNodes: new Set(),
    manifestOwner: new Map(),
    projectsFile: (sf: ts.SourceFile) =>
      !sf.isDeclarationFile &&
      !sf.fileName.includes("/node_modules/") &&
      (options.sourceRoots.length === 0 ||
        options.sourceRoots.some((root) => sf.fileName.startsWith(root))),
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
    if (
      state.table[alias] &&
      JSON.stringify(state.table[alias]) !== JSON.stringify(state.table[primary])
    ) {
      state.errors.push(`interface '${alias}' has conflicting declarations`);
    } else {
      state.table[alias] = state.table[primary]!;
    }
  }
  for (const w of state.warnings) console.warn(`gen-ifaces: warning: ${w}`);
  for (const dep of state.implementationDeps) {
    state.errors.push(
      `${dep}: a @Use field names an implementation; require the interface it implements`,
    );
  }
  if (state.errors.length > 0) {
    for (const e of state.errors) console.error(`gen-ifaces: error: ${e}`);
    process.exit(1);
  }

  writeOrCheckOutputs(state);
}

runGenIfaces();
