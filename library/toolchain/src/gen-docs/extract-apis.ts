import type ts from "typescript";
import { unwrap } from "../gen-ifaces/literals.js";
import type { Ts } from "../gen-ifaces/types.js";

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

export function extractEndpoints(
  tsMod: Ts,
  root: ts.Node,
  sf: ts.SourceFile,
  literal: (expr: ts.Expression, file: string) => unknown,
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
        const mv = literal(node.arguments[0]!, sf.fileName);
        const pv = literal(node.arguments[1]!, sf.fileName);
        const methods = Array.isArray(mv)
          ? mv.filter((x): x is string => typeof x === "string")
          : typeof mv === "string"
            ? [mv]
            : [];
        if (typeof pv === "string")
          for (const meth of methods) record(meth.toUpperCase(), pv, line);
      } else if (HTTP_METHODS.has(m) && node.arguments.length >= 2) {
        const p = strLiteralOf(tsMod, node.arguments[0]);
        if (p !== null) record(m, p, line);
      }
    }
    tsMod.forEachChild(node, visit);
  };
  visit(root);
  return eps;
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
