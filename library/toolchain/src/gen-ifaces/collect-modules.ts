import fs from "node:fs";
import path from "node:path";
import type ts from "typescript";
import { decoratorCall, isInterfaceClassDecl, unwrap, type LiteralReaders } from "./literals.js";
import type { ExternalIfaceResolver } from "./external-ifaces.js";
import type { TypeProjector } from "./type-projector.js";
import type { GenState, ManifestEntry, RefToken } from "./types.js";

export function collectModuleClasses(
  state: GenState,
  program: ts.Program,
  checker: ts.TypeChecker,
  literals: LiteralReaders,
  isModuleSource: (sf: ts.SourceFile) => boolean,
): Map<ts.Symbol, string> {
  const { ts: tsMod, errors, moduleClasses, namedNodes, moduleNameByClassName, names } = state;

  for (const sf of program.getSourceFiles()) {
    if (!isModuleSource(sf)) continue;
    const file = path.relative(process.cwd(), sf.fileName);
    const visit = (node: ts.Node): void => {
      if (tsMod.isClassDeclaration(node) && node.name) {
        const asModule = decoratorCall(tsMod, node, "Module");
        const asComponent = decoratorCall(tsMod, node, "Component");
        const call = asModule ?? asComponent;
        if (asModule && asComponent) {
          errors.push(`${file}: class '${node.name.text}' is both a @Module and a @Component`);
        }
        if (call && call.arguments.length <= 1) {
          const sym = checker.getSymbolAtLocation(node.name);
          if (sym) {
            moduleClasses.set(sym, {
              node,
              meta:
                call.arguments.length === 0
                  ? {}
                  : literals.metaLiteral(
                      call.arguments[0]!,
                      file,
                      asModule ? "Module" : "Component",
                      node.name.text,
                    ),
              file,
              kind: asModule ? "module" : "component",
              className: node.name.text,
            });
          }
        }
      }
      tsMod.forEachChild(node, visit);
    };
    visit(sf);
  }

  /** component class symbol → its interface key: a component's name is its own module. */
  const componentKeyBySymbol = new Map<ts.Symbol, string>();
  for (const [sym, { node, meta, file, kind, className }] of moduleClasses) {
    // A node is named by its class: `export class AuthService` is the node `AuthService`.
    // An explicit `name` in the meta keeps a moved implementation's node name (the assembly's
    // plugin-facing contract) — the class it wraps carries a different name.
    const declId = `${file}\0${className}`;
    if ("name" in meta) {
      if (typeof meta.name !== "string" || meta.name === "") {
        errors.push(
          `${file}: @${kind === "module" ? "Module" : "Component"} meta name must be a non-empty string on '${className}'`,
        );
        continue;
      }
    } else {
      meta.name = className;
    }
    const nodeName = meta.name as string;
    namedNodes.add(declId);
    state.moduleNameBySymbol.set(sym, nodeName);
    moduleNameByClassName.set(className, nodeName);
    // `export default class X` names its symbol "default"; the class keeps its own name.
    if (kind === "component") {
      if (meta.key !== undefined) {
        errors.push(
          `${file}: @Component key override is not allowed on '${className}'; namespace is owned by the declaring package`,
        );
        continue;
      }
      componentKeyBySymbol.set(
        sym,
        `${names.namespaceOf(node.getSourceFile().fileName)}#${className}`,
      );
    }
  }
  return componentKeyBySymbol;
}

/**
 * The plugin declaration: `export default { modules: [...], replaces: [...] }`, or a
 * default-exported binding initialized to that literal (`const plugin: Plugin = {...}`).
 */
export function collectPluginDeclaration(
  state: GenState,
  program: ts.Program,
  checker: ts.TypeChecker,
  isModuleSource: (sf: ts.SourceFile) => boolean,
): void {
  const { ts: tsMod, errors, names, moduleNameBySymbol } = state;

  for (const sf of program.getSourceFiles()) {
    if (!isModuleSource(sf) || names.packageNameOf(sf.fileName) !== state.ownPackage) continue;
    for (const st of sf.statements) {
      if (!tsMod.isExportAssignment(st) || st.isExportEquals) continue;
      let literalExpr = unwrap(tsMod, st.expression);
      if (tsMod.isIdentifier(literalExpr)) {
        const sym0 = checker.getSymbolAtLocation(literalExpr);
        const sym =
          sym0 && sym0.flags & tsMod.SymbolFlags.Alias ? checker.getAliasedSymbol(sym0) : sym0;
        const decl = sym?.valueDeclaration;
        if (decl && tsMod.isVariableDeclaration(decl) && decl.initializer) {
          literalExpr = unwrap(tsMod, decl.initializer);
        }
      }
      if (!tsMod.isObjectLiteralExpression(literalExpr)) continue;
      const lists = { modules: [] as string[], replaces: [] as string[] };
      let isPlugin = false;
      for (const prop of literalExpr.properties) {
        if (!tsMod.isPropertyAssignment(prop) || !tsMod.isIdentifier(prop.name)) continue;
        const key = prop.name.text;
        if (key !== "modules" && key !== "replaces") continue;
        isPlugin = true;
        const file = path.relative(process.cwd(), sf.fileName);
        const arr = unwrap(tsMod, prop.initializer);
        if (!tsMod.isArrayLiteralExpression(arr)) {
          errors.push(
            `${file}: the default export's ${key} must be an array literal of module classes`,
          );
          continue;
        }
        for (const el of arr.elements) {
          const sym0 = tsMod.isIdentifier(el) ? checker.getSymbolAtLocation(el) : undefined;
          const sym =
            sym0 && sym0.flags & tsMod.SymbolFlags.Alias ? checker.getAliasedSymbol(sym0) : sym0;
          const name = sym === undefined ? undefined : moduleNameBySymbol.get(sym);
          if (name === undefined) {
            errors.push(
              `${file}: the default export's ${key} names '${el.getText()}', which is not a @Module or @Component class of this package`,
            );
            continue;
          }
          lists[key].push(name);
        }
      }
      if (!isPlugin) continue;
      // Separate declared secondary entry points (`browser` and `./cli`) from the default
      // server `plugin` declaration so a package carries ONE unified `ifaces.json`.
      const entryKind = (() => {
        const pkgFile = path.join(process.cwd(), "package.json");
        if (!fs.existsSync(pkgFile)) return null;
        try {
          const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8")) as {
            browser?: unknown;
            exports?: Record<string, unknown>;
          };
          const fileAbs = path.resolve(sf.fileName);
          const rootExport = pkg.exports?.["."];
          const browserRaw =
            typeof pkg.browser === "string"
              ? pkg.browser
              : rootExport &&
                  typeof rootExport === "object" &&
                  typeof (rootExport as { browser?: unknown }).browser === "string"
                ? (rootExport as { browser: string }).browser
                : null;
          if (
            typeof browserRaw === "string" &&
            path.resolve(process.cwd(), browserRaw) === fileAbs
          ) {
            return { kind: "browser" as const, raw: browserRaw };
          }
          const cliExport = pkg.exports?.["./cli"];
          const cliRaw =
            typeof cliExport === "string"
              ? cliExport
              : cliExport && typeof cliExport === "object"
                ? typeof (cliExport as { import?: unknown }).import === "string"
                  ? (cliExport as { import: string }).import
                  : typeof (cliExport as { default?: unknown }).default === "string"
                    ? (cliExport as { default: string }).default
                    : null
                : null;
          if (typeof cliRaw === "string" && path.resolve(process.cwd(), cliRaw) === fileAbs) {
            return { kind: "cli" as const, raw: cliRaw };
          }
          return null;
        } catch {
          return null;
        }
      })();
      if (entryKind !== null) {
        const normalized = entryKind.raw.startsWith("./") ? entryKind.raw : `./${entryKind.raw}`;
        const decl = { entry: normalized, modules: lists.modules, replaces: lists.replaces };
        if (entryKind.kind === "browser") state.browserDecl = decl;
        else state.cliDecl = decl;
        continue;
      }
      if (state.pluginDecl !== null) {
        errors.push(
          `${path.relative(process.cwd(), sf.fileName)}: a second default export names modules — a package has one plugin declaration`,
        );
      }
      state.pluginDecl = lists;
    }
  }
}

export function buildModuleManifests(
  state: GenState,
  checker: ts.TypeChecker,
  literals: LiteralReaders,
  projector: TypeProjector,
  componentKeyBySymbol: ReadonlyMap<ts.Symbol, string>,
  externalIfaces: ExternalIfaceResolver,
): void {
  const {
    ts: tsMod,
    options,
    names,
    errors,
    moduleClasses,
    moduleNameBySymbol,
    implementationDeps,
    pendingChildren,
    manifestOwner,
    manifests,
  } = state;

  const ifaceKeyOfType = (typeNode: ts.TypeNode | undefined, file: string): string => {
    const sym0 =
      typeNode && tsMod.isTypeReferenceNode(typeNode)
        ? checker.getSymbolAtLocation(typeNode.typeName)
        : undefined;
    const sym =
      sym0 && sym0.flags & tsMod.SymbolFlags.Alias ? checker.getAliasedSymbol(sym0) : sym0;
    if (sym && componentKeyBySymbol.has(sym)) return componentKeyBySymbol.get(sym)!;
    const decl = sym?.declarations?.find((d) => isInterfaceClassDecl(tsMod, d));
    if (!decl && sym) {
      const ext = externalIfaces.resolve(sym);
      if (ext !== null) return externalIfaces.importInto(ext);
    }
    if (!decl || !sym) {
      errors.push(
        `${file}: a @Use/@Provide field's type must be a @Component class or an interface class (@Interface(), or extends Interface<…>()) (got '${typeNode?.getText() ?? "?"}')`,
      );
      return "?";
    }
    const declFile = decl.getSourceFile();
    if (state.isExternalHostSource(declFile)) {
      return projector.keyOf(sym, decl);
    }
    return `${names.namespaceOf(declFile.fileName)}#${sym.getName()}`;
  };

  /** The component a bare `@Use()` field is wired to: the one its type names, if any. */
  const componentOfType = (typeNode: ts.TypeNode | undefined): string | undefined => {
    const sym0 =
      typeNode && tsMod.isTypeReferenceNode(typeNode)
        ? checker.getSymbolAtLocation(typeNode.typeName)
        : undefined;
    const sym =
      sym0 && sym0.flags & tsMod.SymbolFlags.Alias ? checker.getAliasedSymbol(sym0) : sym0;
    return sym && componentKeyBySymbol.has(sym) ? moduleNameBySymbol.get(sym) : undefined;
  };

  for (const [sym, { node, meta, file, kind, className }] of moduleClasses) {
    const m: ManifestEntry = {
      name: meta.name as string,
      kind,
      requires: {},
      provides: {},
      contributes: (meta.contributes as Record<string, unknown> | undefined) ?? {},
      children: [],
    };
    if (meta.context !== undefined) m.context = meta.context;
    if (kind === "component") {
      m.provides[className] = componentKeyBySymbol.get(sym)!;
      for (const clause of node.heritageClauses ?? []) {
        if (clause.token !== tsMod.SyntaxKind.ImplementsKeyword) continue;
        for (const t of clause.types) {
          const s0 = checker.getSymbolAtLocation(t.expression);
          const isym = s0 && s0.flags & tsMod.SymbolFlags.Alias ? checker.getAliasedSymbol(s0) : s0;
          const idecl = isym?.declarations?.find((d) => isInterfaceClassDecl(tsMod, d));
          if (!idecl && isym) {
            const ext = externalIfaces.resolve(isym);
            if (ext !== null) {
              m.provides[ext.ifaceName] = externalIfaces.importInto(ext);
              continue;
            }
          }
          if (!idecl || !isym) {
            errors.push(
              `${file}: ${className} implements '${t.getText()}', which is not an interface class (extends Interface<…>())`,
            );
            continue;
          }
          m.provides[isym.getName()] = projector.keyOf(isym, idecl);
        }
      }
      if (meta.children !== undefined) {
        errors.push(`${file}: a @Component has no children — it exports itself`);
      }
    }
    for (const member of node.members) {
      if (!tsMod.isPropertyDeclaration(member) || !member.name) continue;
      const field = tsMod.isIdentifier(member.name)
        ? member.name.text
        : tsMod.isStringLiteral(member.name)
          ? member.name.text
          : null;
      if (field === null) continue;
      const use = decoratorCall(tsMod, member, "Use");
      if (use) {
        const req: { iface: string; from?: string } = {
          iface: ifaceKeyOfType(member.type, file),
        };
        if (componentOfType(member.type) !== undefined) {
          implementationDeps.push(`${m.name}.${field} → ${member.type!.getText()}`);
        }
        if (use.arguments.length > 0) {
          const ref = literals.refLiteral(use.arguments[0]!, file) as RefToken | null;
          const fromName = ref?.$id ? moduleNameBySymbol.get(ref.$id) : undefined;
          if (fromName === undefined) {
            errors.push(
              `${file}: @Use(${use.arguments[0]!.getText()}) on '${field}': not a @Module class`,
            );
          }
          req.from = fromName ?? "?";
        } else {
          const from = componentOfType(member.type);
          if (from !== undefined) req.from = from;
        }
        m.requires[field] = req;
      }
      if (decoratorCall(tsMod, member, "Provide")) {
        if (kind === "component") {
          errors.push(`${file}: @Provide on a @Component: a component exports only itself`);
        }
        m.provides[field] = ifaceKeyOfType(member.type, file);
      }
    }
    for (const exp of (meta.exports as RefToken[] | undefined) ?? []) {
      const isym = exp?.$id;
      const idecl = isym?.declarations?.find((d) => isInterfaceClassDecl(tsMod, d));
      if (!idecl && isym) {
        const ext = externalIfaces.resolve(isym);
        if (ext !== null) {
          m.provides[ext.ifaceName] = externalIfaces.importInto(ext);
          (m.exports ??= []).push(ext.ifaceName);
          continue;
        }
      }
      if (!idecl || !isym) {
        errors.push(
          `${file}: exports: an entry is not an interface class (extends Interface<…>())`,
        );
        continue;
      }
      m.provides[isym.getName()] = projector.keyOf(isym, idecl);
      (m.exports ??= []).push(isym.getName());
    }
    for (const child of (meta.children as RefToken[] | undefined) ?? []) {
      const ordinal = m.children.length;
      m.children.push(child?.$id ?? "?");
      pendingChildren.push({ m, sym: child?.$id, file, name: child?.$name, ordinal });
    }
    const ownerDeclId = manifestOwner.get(m.name);
    if (ownerDeclId !== undefined) {
      if (ownerDeclId !== `${file}\0${className}`) {
        errors.push(
          `${file}: module '${m.name}' is defined twice — the name is already taken by another declaration`,
        );
      }
      continue;
    }
    manifestOwner.set(m.name, `${file}\0${className}`);
    manifests[m.name] = m;
  }
}

export function resolveDeferredChildrenAndWiring(state: GenState): void {
  const { pendingChildren, moduleNameBySymbol, moduleNameByClassName, errors, manifests } = state;

  // Resolve the deferred children now that this target's module classes are registered.
  for (const { m, sym, file, name, ordinal } of pendingChildren) {
    const childName =
      (sym && moduleNameBySymbol.get(sym)) ??
      (name && moduleNameByClassName.get(name)) ??
      (sym &&
        moduleNameByClassName.get(
          typeof sym.getName === "function" ? sym.getName() : (sym as { name: string }).name,
        ));
    if (childName === undefined) {
      errors.push(`${file}: children: an entry is not a @Module or @Component class`);
      continue;
    }
    m.children[ordinal] = childName;
  }

  // Wire every requirement that names no module to the module that will provide it —
  // the one visible provider declaring that very interface (siblings, or an ancestor's
  // siblings; never an ancestor). A module mounted in multiple parent trees (e.g. shared
  // between L1Root and PlatformModule) only pins `from` when every mounting resolves to
  // the exact same provider; otherwise the booter resolves it against the active tree.
  const parentsOf = new Map<string, Set<string>>();
  for (const m of Object.values(manifests)) {
    for (const c of m.children) {
      if (typeof c === "string" && c !== "*") {
        let parents = parentsOf.get(c);
        if (parents === undefined) {
          parents = new Set();
          parentsOf.set(c, parents);
        }
        parents.add(m.name);
      }
    }
  }
  const visibleVia = (name: string, firstParent: string): Set<string> | null => {
    const out = new Set<string>();
    const ancestors = new Set<string>([name]);
    let parent: string | undefined = firstParent;
    while (parent !== undefined) {
      if (ancestors.has(parent)) break;
      ancestors.add(parent);
      for (const s of manifests[parent]!.children) {
        if (typeof s === "string" && s !== "*" && s !== name) out.add(s);
      }
      const nextParents = parentsOf.get(parent);
      if (nextParents === undefined || nextParents.size === 0) break;
      if (nextParents.size > 1) return null; // ambiguous ancestor mounting: let the booter decide
      parent = [...nextParents][0];
    }
    for (const a of ancestors) out.delete(a); // an ancestor's exports face outward, not down
    return out;
  };
  for (const m of Object.values(manifests)) {
    const parents = parentsOf.get(m.name);
    if (parents === undefined || parents.size === 0) continue; // roots and extension modules: the booter decides
    const visibleSets: Set<string>[] = [];
    let ambiguousAncestor = false;
    for (const p of parents) {
      const v = visibleVia(m.name, p);
      if (v === null) {
        ambiguousAncestor = true;
        break;
      }
      visibleSets.push(v);
    }
    if (ambiguousAncestor) continue;
    for (const [, req] of Object.entries(m.requires)) {
      if (req.from !== undefined) continue;
      let agreed: string | undefined;
      let ok = true;
      for (const visible of visibleSets) {
        const declaring = [...visible].filter((v) =>
          Object.values(manifests[v]?.provides ?? {}).includes(req.iface),
        );
        if (declaring.length !== 1) {
          ok = false;
          break;
        }
        if (agreed === undefined) agreed = declaring[0];
        else if (agreed !== declaring[0]) {
          ok = false;
          break;
        }
      }
      if (ok && agreed !== undefined) req.from = agreed;
    }
  }
}
