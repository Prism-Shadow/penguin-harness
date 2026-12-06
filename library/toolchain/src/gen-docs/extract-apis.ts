import path from "node:path";
import type ts from "typescript";
import { unwrap } from "../gen-ifaces/literals.js";
import type { Ts } from "../gen-ifaces/types.js";
import type { ExtractedHttp, ExtractedNode } from "./types.js";

const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "ALL", "HEAD", "OPTIONS"]);

export function lineOf(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

export function resolveIdentDecl(
  tsMod: Ts,
  ident: ts.Identifier,
  checker: ts.TypeChecker,
): ts.Declaration | null {
  let sym = checker.getSymbolAtLocation(ident);
  if (!sym) return null;
  if (sym.flags & tsMod.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
  return sym.valueDeclaration ?? sym.declarations?.[0] ?? null;
}

export function strLiteralOf(tsMod: Ts, expr: ts.Expression | undefined): string | null {
  if (!expr) return null;
  const u = unwrap(tsMod, expr);
  return tsMod.isStringLiteral(u) || tsMod.isNoSubstitutionTemplateLiteral(u) ? u.text : null;
}

function evalStaticValue(
  tsMod: Ts,
  expr: ts.Expression | undefined,
  checker?: ts.TypeChecker,
  depth = 0,
): string | string[] | null {
  if (!expr || depth > 4) return null;
  const u = unwrap(tsMod, expr);
  if (tsMod.isStringLiteral(u) || tsMod.isNoSubstitutionTemplateLiteral(u)) return u.text;
  if (tsMod.isArrayLiteralExpression(u)) {
    const items: string[] = [];
    for (const el of u.elements) {
      if (!tsMod.isExpression(el)) continue;
      const v = evalStaticValue(tsMod, el, checker, depth + 1);
      if (typeof v === "string") items.push(v);
    }
    return items;
  }
  if (tsMod.isIdentifier(u) && checker) {
    const decl = resolveIdentDecl(tsMod, u, checker);
    if (decl && tsMod.isVariableDeclaration(decl) && decl.initializer) {
      return evalStaticValue(tsMod, decl.initializer, checker, depth + 1);
    }
  }
  return null;
}

/**
 * Extract HTTP endpoints (`.get/.post/...` and `.on(method | methods[], path, ...)`) from a
 * Hono router AST subtree. Shared by `penguin-kit docs` and `packages/docs` reference builds.
 */
export function extractEndpoints(
  tsMod: Ts,
  root: ts.Node,
  sf: ts.SourceFile,
  checker?: ts.TypeChecker,
): Array<{ method: string; path: string; line: number }> {
  const eps: Array<{ method: string; path: string; line: number }> = [];
  const seen = new Set<string>();
  const record = (m: string, p: string, line: number) => {
    if (!HTTP_METHODS.has(m) || (!p.startsWith("/") && p !== "*")) return;
    const key = `${m} ${p}`;
    if (!seen.has(key)) {
      seen.add(key);
      eps.push({ method: m, path: p, line });
    }
  };
  const visit = (node: ts.Node) => {
    if (tsMod.isCallExpression(node) && tsMod.isPropertyAccessExpression(node.expression)) {
      const m = node.expression.name.text.toUpperCase();
      const line = lineOf(sf, node.getStart(sf));
      if (m === "ON" && node.arguments.length >= 3) {
        const mv = evalStaticValue(tsMod, node.arguments[0], checker);
        const pv = evalStaticValue(tsMod, node.arguments[1], checker);
        const methods = Array.isArray(mv) ? mv : typeof mv === "string" ? [mv] : [];
        if (typeof pv === "string") {
          for (const meth of methods) record(meth.toUpperCase(), pv, line);
        }
      } else if (HTTP_METHODS.has(m) && node.arguments.length >= 2) {
        const p = evalStaticValue(tsMod, node.arguments[0], checker);
        if (typeof p === "string") record(m, p, line);
      }
    }
    tsMod.forEachChild(node, visit);
  };
  visit(root);
  return eps;
}

/**
 * Resolve all HTTP endpoints mounted by a `@Module`/`@Component` class's `HttpModule.routes`
 * entries by following `@Bind` field initializers and `this.<field> = ...` assignments.
 */
export function extractClassHttpEndpoints(params: {
  tsMod: Ts;
  clsDecl: ts.ClassDeclaration | undefined;
  sf: ts.SourceFile;
  pkgRoot: string;
  binds: ExtractedNode["binds"];
  entries: ExtractedHttp["entries"];
  soleNodeInFile: boolean;
  checker: ts.TypeChecker;
}): ExtractedHttp["endpoints"] {
  const { tsMod, clsDecl, sf, pkgRoot, binds, entries, soleNodeInFile, checker } = params;
  const endpoints: ExtractedHttp["endpoints"] = [];
  const seen = new Set<string>();
  const pushEps = (
    list: Array<{ method: string; path: string; line: number }>,
    mountPrefix?: string,
    auth?: string,
    file?: string,
  ) => {
    for (const ep of list) {
      const k = `${mountPrefix ?? ""} ${auth ?? ""} ${ep.method} ${ep.path}`;
      if (seen.has(k)) continue;
      seen.add(k);
      endpoints.push({
        ...ep,
        ...(mountPrefix ? { mountPrefix } : {}),
        ...(auth ? { auth } : {}),
        ...(file ? { file } : {}),
      });
    }
  };
  if (!clsDecl) return endpoints;

  const bindIdByField = new Map(binds.map((b) => [b.field, b.id]));
  const entryById = new Map(entries.map((e) => [e.id, e]));
  const fallbackEntry = entries.length === 1 ? entries[0] : undefined;
  const visitedTargets: Array<{
    node: ts.Node;
    sf: ts.SourceFile;
    entry: ExtractedHttp["entries"][number];
    relFile?: string;
  }> = [];
  const seenTargets = new Set<string>();

  const recordBoundExpr = (fieldName: string, expr: ts.Expression) => {
    const bindId = bindIdByField.get(fieldName);
    if (bindId === undefined) return;
    const mountEntry = entryById.get(bindId) ?? fallbackEntry;
    if (!mountEntry) return;
    const rhs = tsMod.isCallExpression(expr) ? expr.expression : expr;
    const resolved = tsMod.isIdentifier(rhs) ? resolveIdentDecl(tsMod, rhs, checker) : null;
    const targetNode: ts.Node = resolved ?? expr;
    const targetSf = targetNode.getSourceFile();
    const tk = `${mountEntry.id}:${targetSf.fileName}:${targetNode.pos}`;
    if (seenTargets.has(tk)) return;
    seenTargets.add(tk);
    visitedTargets.push({
      node: targetNode,
      sf: targetSf,
      entry: mountEntry,
      ...(resolved
        ? { relFile: path.relative(pkgRoot, targetSf.fileName).split(path.sep).join("/") }
        : {}),
    });
  };

  for (const member of clsDecl.members) {
    if (tsMod.isPropertyDeclaration(member) && member.name && member.initializer) {
      recordBoundExpr(member.name.getText(sf), member.initializer);
    }
  }
  const findAssignments = (n: ts.Node) => {
    if (
      tsMod.isBinaryExpression(n) &&
      n.operatorToken.kind === tsMod.SyntaxKind.EqualsToken &&
      tsMod.isPropertyAccessExpression(n.left) &&
      n.left.expression.kind === tsMod.SyntaxKind.ThisKeyword
    ) {
      recordBoundExpr(n.left.name.text, n.right);
    }
    tsMod.forEachChild(n, findAssignments);
  };
  findAssignments(clsDecl);

  for (const { node: targetNode, sf: targetSf, entry, relFile } of visitedTargets) {
    pushEps(
      extractEndpoints(tsMod, targetNode, targetSf, checker),
      entry.prefix,
      entry.auth,
      relFile,
    );
  }
  if (fallbackEntry) {
    pushEps(
      extractEndpoints(tsMod, clsDecl, sf, checker),
      fallbackEntry.prefix,
      fallbackEntry.auth,
    );
    if (endpoints.length === 0 && soleNodeInFile) {
      pushEps(extractEndpoints(tsMod, sf, sf, checker), fallbackEntry.prefix, fallbackEntry.auth);
    }
  }
  return endpoints;
}

export function extractCliDetails(
  tsMod: Ts,
  root: ts.Node,
  checker: ts.TypeChecker,
  rootSegments: readonly string[],
  visited = new Set<string>(),
  depth = 0,
): { subcommands: string[]; options: Array<{ flag: string; desc: string; required?: boolean }> } {
  if (depth > 5) return { subcommands: [], options: [] };
  const sf = root.getSourceFile();
  const visitKey = `${sf.fileName}:${root.pos}:${rootSegments.join("\0")}`;
  if (visited.has(visitKey)) return { subcommands: [], options: [] };
  visited.add(visitKey);

  const subcommands: string[] = [];
  const options: Array<{ flag: string; desc: string; required?: boolean }> = [];
  const seenOpts = new Set<string>();
  const prefix = rootSegments.join(" ");

  const visit = (node: ts.Node) => {
    if (tsMod.isCallExpression(node)) {
      if (tsMod.isPropertyAccessExpression(node.expression)) {
        // Visit receiver first so chained `.command().option()` calls record in source order.
        visit(node.expression.expression);
        for (const a of node.arguments) visit(a);
        const name = node.expression.name.text;
        const flagOrSub = strLiteralOf(tsMod, node.arguments[0]);
        if (name === "command" && flagOrSub) {
          const clean = flagOrSub.trim();
          const full =
            prefix && clean !== prefix && !clean.startsWith(`${prefix} `)
              ? `${prefix} ${clean}`
              : clean;
          if (!subcommands.includes(full)) subcommands.push(full);
        } else if ((name === "option" || name === "requiredOption") && flagOrSub) {
          if (!seenOpts.has(flagOrSub)) {
            seenOpts.add(flagOrSub);
            options.push({
              flag: flagOrSub,
              desc: strLiteralOf(tsMod, node.arguments[1]) ?? "",
              ...(name === "requiredOption" ? { required: true } : {}),
            });
          }
        }
        return;
      }
      if (tsMod.isIdentifier(node.expression) && node.arguments.length > 0) {
        const target = resolveIdentDecl(tsMod, node.expression, checker);
        if (target && !target.getSourceFile().isDeclarationFile) {
          const sub = extractCliDetails(tsMod, target, checker, rootSegments, visited, depth + 1);
          for (const s of sub.subcommands) if (!subcommands.includes(s)) subcommands.push(s);
          for (const o of sub.options) {
            if (!seenOpts.has(o.flag)) {
              seenOpts.add(o.flag);
              options.push(o);
            }
          }
        }
      }
    }
    tsMod.forEachChild(node, visit);
  };
  visit(root);
  return { subcommands, options };
}
