import fs from "node:fs";
import path from "node:path";
import type ts from "typescript";
import { decoratorCall, isInterfaceClassDecl, where } from "./literals.js";
import { dtsKeyStampOf, namespaceForPackage } from "./namespace.js";
import type { ExternalIfaceResolver } from "./external-ifaces.js";
import type { GenState, PendingIface } from "./types.js";

/** The lib's keyed and unkeyed collections, by the expression that carries them. */
const COLLECTIONS = new Map<string, "map" | "set">([
  ["Map", "map"],
  ["ReadonlyMap", "map"],
  ["Set", "set"],
  ["ReadonlySet", "set"],
]);

const LIFECYCLE = new Set(["setup", "park", "migrations"]);

const quote = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

export interface TypeProjector {
  keyOf(symbol: ts.Symbol, decl: ts.Declaration): string;
  drainPending(): void;
  ifaceOf(symbol: ts.Symbol, decl: ts.Declaration): Record<string, unknown>;
  slotsOf(symbol: ts.Symbol, decl: ts.Declaration): Record<string, unknown>;
  readonly keys: Map<ts.Symbol, string>;
}

export function createTypeProjector(
  state: GenState,
  checker: ts.TypeChecker,
  componentKeyBySymbol: ReadonlyMap<ts.Symbol, string>,
  externalIfaces: ExternalIfaceResolver,
): TypeProjector {
  const {
    ts: tsMod,
    options,
    names,
    warnings,
    errors,
    fatalErrors,
    table,
    types,
    ownerByKey,
    typeOwnerByKey,
  } = state;

  /** The last reason dataOf answered null, for the error that follows it. */
  let notData = "";
  /** True while a component member is being projected (see `tolerant` in ifaceOf). */
  let lenient = false;

  /** interfaces with methods, by symbol → key; filled as they are met so references resolve. */
  const keys = new Map<ts.Symbol, string>();
  const pending: PendingIface[] = [];

  const canonicalPathCache = new Map<string, string>();
  const canonicalPath = (fileName: string): string => {
    const cached = canonicalPathCache.get(fileName);
    if (cached !== undefined) return cached;
    let resolved: string;
    try {
      const real = fs.realpathSync(fileName);
      const stat = fs.statSync(real);
      // pnpm `injectWorkspacePackages` hardlinks workspace dist files into `.pnpm/*@file+...`;
      // unify hardlinks to the same physical file by device + inode so identical declarations do not collide.
      resolved = stat.ino > 0 ? `ino:${stat.dev}:${stat.ino}` : real;
    } catch {
      resolved = path.resolve(fileName);
    }
    canonicalPathCache.set(fileName, resolved);
    return resolved;
  };

  const declIdentity = (decl: ts.Declaration): string =>
    `${canonicalPath(decl.getSourceFile().fileName)}:${decl.getStart()}`;

  // Every symbol is keyed by its DECLARATION namespace — never by a barrel or re-exporter.
  const claimKey = (key: string, decl: ts.Declaration): boolean => {
    const id = declIdentity(decl);
    const prev = ownerByKey.get(key);
    if (prev && prev.id !== id) {
      fatalErrors.push(`${where(decl)}: interface key '${key}' is already claimed by ${prev.loc}`);
      return false;
    }
    ownerByKey.set(key, { id, loc: where(decl) });
    return true;
  };

  const keyOf = (symbol: ts.Symbol, decl: ts.Declaration): string => {
    if (keys.has(symbol)) return keys.get(symbol)!;
    const declFile = decl.getSourceFile();
    const stamp = dtsKeyStampOf(tsMod, decl);
    const key =
      componentKeyBySymbol.get(symbol) ??
      stamp?.key ??
      `${names.namespaceOf(declFile.fileName)}#${symbol.getName()}`;
    if (!claimKey(key, decl)) {
      keys.set(symbol, key);
      return key;
    }
    keys.set(symbol, key);
    pending.push({ symbol, decl, key });
    return key;
  };

  const fail = (node: ts.Node, message: string): Record<string, unknown> => {
    errors.push(`${where(node)}: ${message}`);
    return { data: "unknown" };
  };

  const isMethodLike = (symbol: ts.Symbol, atNode: ts.Node): boolean => {
    const t = checker.getTypeOfSymbolAtLocation(symbol, atNode);
    return t.getCallSignatures().length > 0 && t.getProperties().length === 0;
  };

  const hasMethods = (type: ts.Type, atNode: ts.Node): boolean =>
    type.getProperties().some((p) => isMethodLike(p, atNode));

  const hasUndefined = (type: ts.Type): boolean =>
    type.isUnion() && type.types.some((t) => (t.getFlags() & tsMod.TypeFlags.Undefined) !== 0);

  const hasNull = (type: ts.Type): boolean =>
    type.isUnion()
      ? type.types.some((t) => (t.getFlags() & tsMod.TypeFlags.Null) !== 0)
      : (type.getFlags() & tsMod.TypeFlags.Null) !== 0;

  const sansUndefined = (type: ts.Type): { type: ts.Type; nullable: boolean } => ({
    type:
      type.flags & (tsMod.TypeFlags.Unknown | tsMod.TypeFlags.Any)
        ? type
        : checker.getNonNullableType(type),
    nullable: type.isUnion() && hasNull(type),
  });

  const orNull = (def: unknown): unknown =>
    typeof def === "string"
      ? def
          .split("|")
          .map((s) => s.trim())
          .includes("null")
        ? def
        : `${def}|null`
      : [def, "|", "null"];

  const exprOrNull = (expr: Record<string, unknown>): Record<string, unknown> =>
    "data" in expr ? { ...expr, data: orNull(expr.data) } : { oneOf: [expr, { data: "null" }] };

  const isIfaceClass = (symbol: ts.Symbol | undefined): boolean =>
    symbol !== undefined &&
    (componentKeyBySymbol.has(symbol) ||
      (symbol.declarations ?? []).some((d) => isInterfaceClassDecl(tsMod, d)) ||
      externalIfaces.resolve(symbol) !== null);

  const isHostDeclared = (symbol: ts.Symbol | undefined): boolean =>
    symbol !== undefined &&
    (symbol.declarations ?? []).length > 0 &&
    symbol.declarations!.every((d) => {
      const f = d.getSourceFile();
      if (!f.isDeclarationFile) return false;
      const fileName = f.fileName.split(path.sep).join("/");
      if (options.sourceRoots.length > 0) {
        return !options.sourceRoots.some((root) => fileName.startsWith(root));
      }
      return fileName.includes("/node_modules/") || /\/lib\.[\w.]+\.d\.ts$/.test(fileName);
    });

  /** The `types` key and canonical declaration for a named data type, or null for an anonymous one. */
  function namedInfoOf(type: ts.Type): { key: string; decl: ts.Declaration } | null {
    const alias = type.aliasSymbol;
    const symbol = alias ?? type.getSymbol();
    if (!symbol) return null;
    const name = symbol.getName();
    const decl = symbol.declarations?.[0];
    if (!decl) return null;
    if (!(symbol.flags & (tsMod.SymbolFlags.Interface | tsMod.SymbolFlags.TypeAlias))) return null;
    if (name === "__type" || name === "__object" || name.startsWith("__")) return null;
    const declFile = decl.getSourceFile();
    const rawStamp = dtsKeyStampOf(tsMod, decl);
    const stamp =
      rawStamp !== null && name.replace(/\$\d+$/, "") === rawStamp.name ? rawStamp : null;
    // Instantiated generics (AmspRecord<AmspPayload>) are named by their instantiation.
    const args = alias
      ? type.aliasTypeArguments
      : checker.getTypeArguments?.(type as ts.TypeReference);
    const suffix =
      args && args.length > 0 ? `<${args.map((a) => checker.typeToString(a)).join(",")}>` : "";
    const namespace = stamp ? stamp.namespace : names.namespaceOf(declFile.fileName);
    const logicalName = stamp ? stamp.name : name;
    return { key: `${namespace}#${logicalName}${suffix}`, decl };
  }

  const primitiveFlag = (tsMod.TypeFlags as unknown as { Primitive?: number }).Primitive ?? 0;
  const activeCollisionProbes = new Set<string>();

  /** arktype definition for a DATA type, or null when the type is not data. */
  function dataOf(type: ts.Type, atNode: ts.Node, stack: readonly ts.Type[]): unknown {
    // A named data type is emitted once and referenced — so a recursive one refers to
    // itself and needs no cut. Anonymous shapes still guard on identity.
    // Never short-circuit on `stack.includes(type)` here: `ifaceOf` pushes method-bearing
    // interfaces onto `stack`, which are NOT in `types` and must not emit dangling `$ref`s.
    const named = namedInfoOf(type);
    if (named !== null && !(type.getFlags() & (primitiveFlag | tsMod.TypeFlags.Literal))) {
      const { key, decl } = named;
      const id = declIdentity(decl);
      const prev = typeOwnerByKey.get(key);
      if (prev && prev.id === id) return { $ref: key };
      if (prev && prev.id !== id) {
        const probeId = `${id}\0${key}`;
        if (activeCollisionProbes.has(probeId)) return { $ref: key };
        activeCollisionProbes.add(probeId);
        const probed = projectData(type, atNode, [type]);
        activeCollisionProbes.delete(probeId);
        if (probed === null) return null;
        fatalErrors.push(
          `${where(decl)}: data type key '${key}' is already claimed by ${prev.loc}`,
        );
        return { $ref: key };
      }
      if (decl.getSourceFile().isDeclarationFile && key in types) {
        typeOwnerByKey.set(key, { id, loc: where(decl) });
        return { $ref: key };
      }
      typeOwnerByKey.set(key, { id, loc: where(decl) });
      types[key] = null; // reserve: a self-reference met while projecting resolves to $ref
      // Projected from ITS OWN root so named types cut at the same depth regardless of reach path.
      const projected = projectData(type, atNode, [type]);
      if (projected === null) {
        delete types[key];
        typeOwnerByKey.delete(key);
        return null;
      }
      types[key] = projected;
      return { $ref: key };
    }
    if (stack.includes(type)) {
      const label = type.aliasSymbol?.getName() ?? type.getSymbol()?.getName() ?? "type";
      warnings.push(
        `${where(atNode)}: '${label}' is recursive; compared as unknown past the cycle`,
      );
      return "unknown";
    }
    return projectData(type, atNode, stack);
  }

  /** dataOf without the naming step. */
  function projectData(type: ts.Type, atNode: ts.Node, stack: readonly ts.Type[]): unknown {
    if (stack.length > 12) {
      warnings.push(
        `${where(atNode)}: '${checker.typeToString(type)}' is deeper than 12 levels; compared as unknown past that`,
      );
      return "unknown";
    }
    stack = [...stack, type];
    const f = type.getFlags();
    if (f & tsMod.TypeFlags.String) return "string";
    if (f & tsMod.TypeFlags.Number) return "number";
    if (f & tsMod.TypeFlags.BigInt) return "bigint";
    if (f & tsMod.TypeFlags.Boolean) return "boolean";
    if (f & tsMod.TypeFlags.BooleanLiteral) return checker.typeToString(type);
    if (f & tsMod.TypeFlags.Null) return "null";
    if (f & tsMod.TypeFlags.Undefined) return "undefined";
    if (f & (tsMod.TypeFlags.Unknown | tsMod.TypeFlags.Any)) return "unknown";
    if (f & tsMod.TypeFlags.Never) return "never";
    if (f & tsMod.TypeFlags.StringLiteral) return quote((type as ts.StringLiteralType).value);
    // A template literal type (`page-${string}`) is a pattern: every member it admits is a string.
    if (f & tsMod.TypeFlags.TemplateLiteral) return "string";
    if (f & tsMod.TypeFlags.NumberLiteral) return String((type as ts.NumberLiteralType).value);
    if (f & tsMod.TypeFlags.EnumLiteral && type.isUnion()) {
      return type.types.map((t) => dataOf(t, atNode, stack)).join("|");
    }
    if (type.isUnion()) {
      const parts = type.types.map((t) => dataOf(t, atNode, stack));
      if (parts.some((p) => p === null)) {
        notData = `member of '${checker.typeToString(type)}': ${notData || "not data"}`;
        return null;
      }
      // Collapse `true | false` back to boolean and keep string-only unions readable.
      if (parts.every((p): p is string => typeof p === "string")) {
        const set = new Set(parts);
        if (set.has("true") && set.has("false")) {
          set.delete("true");
          set.delete("false");
          set.add("boolean");
        }
        return [...set].join("|");
      }
      return parts.slice(1).reduce((acc, p) => [acc, "|", p], parts[0]);
    }
    if (type.isIntersection()) {
      const opaque = type.types.find((t) => t.getProperty("__opaque"));
      if (opaque) {
        notData = `'${checker.typeToString(type)}' is opaque`;
        return null; // handled as opaque by exprOf
      }
      const parts = type.types.map((t) => dataOf(t, atNode, stack));
      if (parts.some((p) => p === null)) {
        notData = `part of '${checker.typeToString(type)}': ${notData || "not data"}`;
        return null;
      }
      return parts.slice(1).reduce((acc, p) => [acc, "&", p], parts[0]);
    }
    if (f & tsMod.TypeFlags.TypeParameter) {
      // Erased: a type parameter has no wire form, so the contract says `unknown` here.
      warnings.push(
        `${where(atNode)}: type parameter '${checker.typeToString(type)}' erased to unknown`,
      );
      return "unknown";
    }
    if (f & tsMod.TypeFlags.Object) {
      const symbol = type.getSymbol();
      const name = symbol?.getName();
      if (name === "Date") return "Date";
      if (checker.isArrayType(type) || name === "ReadonlyArray") {
        const elem = checker.getTypeArguments(type as ts.TypeReference)[0]!;
        const inner = dataOf(elem, atNode, stack);
        if (inner === null) {
          notData = `element of '${checker.typeToString(type)}': ${notData || "not data"}`;
          return null;
        }
        return typeof inner === "string" && /^[\w'|]+$/.test(inner) ? `${inner}[]` : [inner, "[]"];
      }
      if (checker.isTupleType(type)) {
        const elems = checker
          .getTypeArguments(type as ts.TypeReference)
          .map((t) => dataOf(t, atNode, stack));
        if (elems.some((e) => e === null)) {
          notData = `tuple element: ${notData || "not data"}`;
          return null;
        }
        return elems;
      }
      if (name !== undefined && COLLECTIONS.has(name) && isHostDeclared(symbol)) {
        notData = `'${name}' is a live collection`;
        return null;
      }
      if (name === "WeakMap" || name === "WeakSet") {
        fail(atNode, `${name} cannot be a contract type; its keys are object identities`);
        return "unknown";
      }
      if (type.getCallSignatures().length > 0) {
        notData = `'${checker.typeToString(type)}' is a function`;
        return null;
      }
      if (
        isHostDeclared(symbol) &&
        ((symbol!.flags & tsMod.SymbolFlags.Class) !== 0 || hasMethods(type, atNode))
      ) {
        notData = `'${name}' is a host object`;
        return null;
      }
      if (symbol && symbol.flags & tsMod.SymbolFlags.Class) {
        if (isIfaceClass(symbol)) {
          notData = `'${name}' is an interface class`;
          return null;
        }
        fail(atNode, `class '${name}' cannot be a data type; wrap it as Opaque<"${name}">`);
        return "unknown";
      }
      if (hasMethods(type, atNode)) {
        notData = `'${checker.typeToString(type)}' has methods`;
        return null;
      }
      const next = stack;
      const out: Record<string, unknown> = {};
      const stringIndex = checker.getIndexInfoOfType(type, tsMod.IndexKind.String);
      if (stringIndex) {
        const v = dataOf(stringIndex.type, atNode, next);
        if (v === null) {
          notData = `${name ?? "object"}.[string]: ${notData || checker.typeToString(stringIndex.type)}`;
          return null;
        }
        out["[string]"] = v;
      }
      for (const prop of type.getProperties()) {
        const propType = checker.getTypeOfSymbolAtLocation(prop, atNode);
        const optional = (prop.flags & tsMod.SymbolFlags.Optional) !== 0 || hasUndefined(propType);
        const { type: kept, nullable } = optional
          ? sansUndefined(propType)
          : { type: propType, nullable: false };
        let v = dataOf(kept, atNode, next);
        if (v === null) {
          notData = `${name ?? "object"}.${prop.getName()}: ${notData || `'${checker.typeToString(propType)}' flags=${propType.getFlags()} sym=${propType.getSymbol()?.getName()}`}`;
          return null;
        }
        if (nullable) v = orNull(v);
        out[optional ? `${prop.getName()}?` : prop.getName()] = v;
      }
      return out;
    }
    notData = `'${checker.typeToString(type)}' (flags ${type.getFlags()}) has no data form`;
    return null;
  }

  /** `<namespace>#<name>`: an opaque identity, never a bare name. */
  const opaqueId = (name: string, fileName: string): string =>
    `${namespaceForPackage(names.packageOf(fileName))}#${name}`;

  function opaqueName(type: ts.Type, atNode: ts.Node): string | null {
    const prop = type.getProperty("__opaque");
    if (!prop) return null;
    const t = checker.getNonNullableType(checker.getTypeOfSymbol(prop));
    if (!t.isStringLiteral()) return null;
    const parts = type.isIntersection()
      ? type.types.filter((x) => !x.getProperty("__opaque") || x.getProperties().length > 1)
      : [type];
    const declaring = parts
      .map((x) => (x.aliasSymbol ?? x.getSymbol())?.declarations?.[0]?.getSourceFile()?.fileName)
      .find((f) => f !== undefined);
    return opaqueId(t.value, declaring ?? atNode.getSourceFile().fileName);
  }

  /** TypeExpr for any type in a signature position. */
  function exprOf(
    type: ts.Type,
    atNode: ts.Node,
    stack: readonly ts.Type[] = [],
  ): Record<string, unknown> {
    notData = "";
    const f = type.getFlags();
    if (f & tsMod.TypeFlags.Void) return { void: true };
    const opaque = opaqueName(type, atNode);
    if (opaque !== null) return { opaque };
    const symbol = type.getSymbol();
    const name = symbol?.getName();
    if (name === "Promise" || name === "PromiseLike") {
      return {
        promise: exprOf(checker.getTypeArguments(type as ts.TypeReference)[0]!, atNode, stack),
      };
    }
    if (name === "AsyncIterable" || name === "AsyncIterableIterator" || name === "AsyncGenerator") {
      const [t, r] = checker.getTypeArguments(type as ts.TypeReference);
      const out: Record<string, unknown> = { stream: exprOf(t!, atNode, stack) };
      if (
        name === "AsyncGenerator" &&
        r &&
        !(r.getFlags() & (tsMod.TypeFlags.Void | tsMod.TypeFlags.Any | tsMod.TypeFlags.Unknown))
      ) {
        out.returns = exprOf(r, atNode, stack);
      }
      return out;
    }
    if (name !== undefined && COLLECTIONS.has(name) && isHostDeclared(symbol)) {
      const [first, second] = checker.getTypeArguments(type as ts.TypeReference);
      return COLLECTIONS.get(name) === "map"
        ? { map: [exprOf(first!, atNode, stack), exprOf(second!, atNode, stack)] }
        : { set: exprOf(first!, atNode, stack) };
    }
    const data = dataOf(type, atNode, stack);
    if (data !== null) return { data };
    if (type.isUnion()) {
      const rest = type.types.filter(
        (t) => !(t.getFlags() & (tsMod.TypeFlags.Null | tsMod.TypeFlags.Undefined)),
      );
      const absent = type.types.some((t) => (t.getFlags() & tsMod.TypeFlags.Undefined) !== 0);
      if (rest.length > 0) {
        const members = rest.map((t) => exprOf(t, atNode, stack));
        if (hasNull(type)) members.push({ data: "null" });
        const inner = members.length === 1 ? members[0]! : { oneOf: members };
        return absent ? { maybe: inner } : inner;
      }
      return fail(
        atNode,
        `union '${checker.typeToString(type)}' mixes data with a function, promise or interface (${notData})`,
      );
    }
    const sigs = type.getCallSignatures();
    if (sigs.length === 1 && type.getProperties().length === 0) {
      return { fn: sigOf(sigs[0]!, atNode, stack) };
    }
    if (f & tsMod.TypeFlags.Object) {
      if (checker.isArrayType(type)) {
        return {
          array: exprOf(checker.getTypeArguments(type as ts.TypeReference)[0]!, atNode, stack),
        };
      }
      if (checker.isTupleType(type)) {
        return fail(
          atNode,
          `tuple '${checker.typeToString(type)}' holds a non-data element (${notData})`,
        );
      }
      const anonymous = name === "__type" || name === "__object";
      if (anonymous && type.aliasSymbol && hasMethods(type, atNode)) {
        const aliasDecl = type.aliasSymbol.declarations?.[0];
        if (aliasDecl) return { iface: keyOf(type.aliasSymbol, aliasDecl) };
      }
      const externalIface = symbol ? externalIfaces.resolve(symbol) : null;
      if (externalIface !== null) {
        return { iface: externalIfaces.importInto(externalIface) };
      }
      if (!anonymous && isHostDeclared(symbol)) {
        return { opaque: opaqueId(name!, symbol!.declarations![0]!.getSourceFile().fileName) };
      }
      if (
        (!hasMethods(type, atNode) || anonymous) &&
        !(symbol && symbol.flags & tsMod.SymbolFlags.Class) &&
        !stack.includes(type)
      ) {
        const members: Record<string, unknown> = {};
        const optional: string[] = [];
        for (const prop of type.getProperties()) {
          const t = checker.getTypeOfSymbolAtLocation(prop, atNode);
          const opt = (prop.flags & tsMod.SymbolFlags.Optional) !== 0 || hasUndefined(t);
          if (opt) optional.push(prop.getName());
          const { type: kept, nullable } = opt ? sansUndefined(t) : { type: t, nullable: false };
          const e = exprOf(kept, prop.valueDeclaration ?? atNode, [...stack, type]);
          members[prop.getName()] = nullable ? exprOrNull(e) : e;
        }
        return optional.length > 0 ? { object: members, optional } : { object: members };
      }
      if (symbol && symbol.flags & tsMod.SymbolFlags.Class && !isIfaceClass(symbol)) {
        return fail(atNode, `class '${name}' in a signature: wrap it as Opaque<"${name}">`);
      }
      if (lenient && hasMethods(type, atNode) && !isIfaceClass(symbol)) {
        return {
          opaque: opaqueId(
            String(name),
            symbol?.declarations?.[0]?.getSourceFile()?.fileName ?? atNode.getSourceFile().fileName,
          ),
        };
      }
      if (hasMethods(type, atNode) || isIfaceClass(symbol)) {
        const decl = symbol?.declarations?.find(
          (d) =>
            tsMod.isInterfaceDeclaration(d) ||
            tsMod.isTypeAliasDeclaration(d) ||
            tsMod.isClassDeclaration(d),
        );
        if (!decl || !symbol) {
          return fail(atNode, `anonymous object with methods; declare it as an exported interface`);
        }
        return { iface: keyOf(symbol, decl) };
      }
    }
    return fail(atNode, `unsupported type '${checker.typeToString(type)}' (${notData})`);
  }

  function sigOf(
    signature: ts.Signature,
    atNode: ts.Node,
    stack: readonly ts.Type[],
  ): Record<string, unknown> {
    if (signature.getTypeParameters()?.length) {
      warnings.push(
        `${where(atNode)}: generic method — its type parameters are erased to unknown in the contract`,
      );
    }
    const params = signature.getParameters().map((p) => {
      const decl = p.valueDeclaration;
      if (decl && tsMod.isParameter(decl) && decl.dotDotDotToken) {
        fail(decl, "rest parameters are not allowed on an interface");
      }
      const t = checker.getTypeOfSymbolAtLocation(p, atNode);
      const optional = Boolean(
        decl &&
        tsMod.isParameter(decl) &&
        (decl.questionToken !== undefined || decl.initializer !== undefined),
      );
      const { type: kept, nullable } = optional ? sansUndefined(t) : { type: t, nullable: false };
      let expr = exprOf(kept, decl ?? atNode, stack);
      if (nullable) expr = exprOrNull(expr);
      if (optional) {
        if (!("data" in expr)) return { maybe: expr };
        expr.data =
          typeof expr.data === "string" && !expr.data.includes("undefined")
            ? `${expr.data}|undefined`
            : [expr.data, "|", "undefined"];
      }
      return expr;
    });
    return { params, returns: exprOf(signature.getReturnType(), atNode, stack) };
  }

  /** A member of a component class that is not part of its interface. */
  const isHiddenMember = (prop: ts.Symbol): boolean => {
    const d = prop.valueDeclaration;
    if (!d) return false;
    const flags = tsMod.getCombinedModifierFlags(d);
    if (
      flags &
      (tsMod.ModifierFlags.Private | tsMod.ModifierFlags.Protected | tsMod.ModifierFlags.Static)
    ) {
      return true;
    }
    if ("name" in d && d.name && tsMod.isPrivateIdentifier(d.name as ts.Node)) return true;
    if (LIFECYCLE.has(prop.getName())) return true;
    if (!tsMod.canHaveDecorators(d)) return false;
    return ["Use", "Provide", "Bind"].some((n) => decoratorCall(tsMod, d, n));
  };

  function ifaceOf(symbol: ts.Symbol, decl: ts.Declaration): Record<string, unknown> {
    const type = checker.getDeclaredTypeOfSymbol(symbol);
    const key = componentKeyBySymbol.get(symbol);
    const component = key !== undefined;
    const methods: Record<string, unknown> = {};
    const fields: Record<string, unknown> = {};
    const tolerant = (
      prop: ts.Symbol,
      project: () => Record<string, unknown>,
    ): Record<string, unknown> => {
      if (!component) return project();
      const mark = errors.length;
      lenient = true;
      let out: Record<string, unknown>;
      try {
        out = project();
      } finally {
        lenient = false;
      }
      if (errors.length === mark) return out;
      const why = errors.splice(mark).map((e) => e.slice(e.indexOf(": ") + 2));
      warnings.push(
        `${where(prop.valueDeclaration ?? decl)}: component member '${prop.getName()}' is opaque in the contract (${why.join("; ")})`,
      );
      return {
        opaque: opaqueId(`${symbol.getName()}.${prop.getName()}`, decl.getSourceFile().fileName),
      };
    };
    for (const prop of type.getProperties()) {
      if (component && isHiddenMember(prop)) continue;
      if (!isMethodLike(prop, decl)) {
        const t = checker.getTypeOfSymbolAtLocation(prop, decl);
        const optional = (prop.flags & tsMod.SymbolFlags.Optional) !== 0 || hasUndefined(t);
        const { type: kept, nullable } = optional ? sansUndefined(t) : { type: t, nullable: false };
        const projected = tolerant(prop, () => exprOf(kept, prop.valueDeclaration ?? decl, [type]));
        const expr = nullable ? exprOrNull(projected) : projected;
        fields[prop.getName()] = optional && !("maybe" in expr) ? { maybe: expr } : expr;
        continue;
      }
      const t = checker.getTypeOfSymbolAtLocation(prop, decl);
      const sigs = t.getCallSignatures();
      if (sigs.length !== 1) {
        tolerant(prop, () =>
          fail(
            prop.valueDeclaration ?? decl,
            `method '${prop.getName()}' has ${sigs.length} overloads; one signature per method`,
          ),
        );
        continue;
      }
      const sig = tolerant(prop, () => sigOf(sigs[0]!, prop.valueDeclaration ?? decl, [type]));
      if ("opaque" in sig) fields[prop.getName()] = sig;
      else methods[prop.getName()] = sig;
    }
    const stamp = dtsKeyStampOf(tsMod, decl);
    const out: Record<string, unknown> = {
      name: component ? key.slice(key.indexOf("#") + 1) : (stamp?.name ?? symbol.getName()),
      methods,
    };
    if (Object.keys(fields).length > 0) out.fields = fields;
    out.slots = {};
    return out;
  }

  function slotsOf(symbol: ts.Symbol, decl: ts.Declaration): Record<string, unknown> {
    const type = checker.getDeclaredTypeOfSymbol(symbol);
    const slots: Record<string, unknown> = {};
    for (const prop of type.getProperties()) {
      const t = checker.getTypeOfSymbolAtLocation(prop, decl);
      const at = prop.valueDeclaration ?? decl;
      const dataProp = t.getProperty("data");
      const codeProp = t.getProperty("code");
      const isSlot = t.getSymbol()?.getName() === "Slot" && dataProp && codeProp;
      if (isSlot) {
        const data = dataOf(checker.getTypeOfSymbol(dataProp), at, []);
        if (data === null) {
          fail(at, `slot '${prop.getName()}': the data half must be a data type`);
          continue;
        }
        const codeType = checker.getTypeOfSymbol(codeProp);
        const slot: Record<string, unknown> = { data };
        if (!(codeType.getFlags() & tsMod.TypeFlags.Never)) slot.code = exprOf(codeType, at, []);
        slots[prop.getName()] = slot;
      } else {
        const data = dataOf(t, at, []);
        if (data === null) {
          fail(
            at,
            `slot '${prop.getName()}' must be a data type, or Slot<Data, Code> for a code half`,
          );
          continue;
        }
        slots[prop.getName()] = { data };
      }
    }
    return slots;
  }

  function drainPending(): void {
    while (pending.length > 0) {
      const { symbol, decl, key } = pending.shift()!;
      table[key] = ifaceOf(symbol, decl);
    }
  }

  return { keyOf, drainPending, ifaceOf, slotsOf, keys };
}
