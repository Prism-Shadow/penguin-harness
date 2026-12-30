/** What a TypeScript module offers to whoever imports it, by name. */
import ts from "typescript";

export interface ModuleExports {
  /** Usable at run time: functions, components, constants, classes. */
  values: Set<string>;
  /** Usable as a type; a class is both. */
  types: Set<string>;
}

/** The exports of each entry file, those it passes on from other modules included. */
export function moduleExports(entries: readonly string[]): ModuleExports[] {
  const program = ts.createProgram([...entries], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    allowImportingTsExtensions: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
  });
  const checker = program.getTypeChecker();
  return entries.map((entry) => {
    const offered: ModuleExports = { values: new Set(), types: new Set() };
    const module = checker.getSymbolAtLocation(program.getSourceFile(entry)!);
    for (const symbol of checker.getExportsOfModule(module!)) {
      const { flags } =
        symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
      if (flags & ts.SymbolFlags.Value) offered.values.add(symbol.name);
      if (flags & ts.SymbolFlags.Type) offered.types.add(symbol.name);
    }
    return offered;
  });
}
