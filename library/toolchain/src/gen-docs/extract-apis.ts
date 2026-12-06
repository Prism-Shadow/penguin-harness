import path from "node:path";
import type ts from "typescript";
import { unwrap } from "../gen-ifaces/literals.js";
import type { Ts } from "../gen-ifaces/types.js";
import type { ExtractedHttp, ExtractedNode } from "./types.js";

const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "ALL", "HEAD", "OPTIONS"]);

export interface ExtractedCliOption {
  flag: string;
  desc: string;
  required: boolean;
  command?: string;
}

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
  seen = new Set<ts.Node>(),
): string | string[] | null {
  if (!expr || seen.has(expr)) return null;
  const u = unwrap(tsMod, expr);
  if (tsMod.isStringLiteral(u) || tsMod.isNoSubstitutionTemplateLiteral(u)) return u.text;
  if (tsMod.isArrayLiteralExpression(u)) {
    const items: string[] = [];
    for (const el of u.elements) {
      if (tsMod.isSpreadElement(el)) {
        const v = evalStaticValue(tsMod, el.expression, checker, seen);
        if (Array.isArray(v)) items.push(...v);
      } else if (tsMod.isExpression(el)) {
        const v = evalStaticValue(tsMod, el, checker, seen);
        if (typeof v === "string") items.push(v);
      }
    }
    return items;
  }
  if (tsMod.isIdentifier(u) && checker) {
    const decl = resolveIdentDecl(tsMod, u, checker);
    if (
      decl &&
      tsMod.isVariableDeclaration(decl) &&
      decl.initializer &&
      decl.parent &&
      tsMod.isVariableDeclarationList(decl.parent) &&
      Boolean(decl.parent.flags & tsMod.NodeFlags.Const) &&
      !seen.has(decl)
    ) {
      seen.add(decl);
      try {
        return evalStaticValue(tsMod, decl.initializer, checker, seen);
      } finally {
        seen.delete(decl);
      }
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

function propKeyText(tsMod: Ts, nameNode: ts.PropertyName, sf: ts.SourceFile): string {
  if (
    tsMod.isIdentifier(nameNode) ||
    tsMod.isStringLiteral(nameNode) ||
    tsMod.isNumericLiteral(nameNode) ||
    tsMod.isPrivateIdentifier(nameNode)
  ) {
    return nameNode.text;
  }
  if (tsMod.isComputedPropertyName(nameNode)) {
    const inner = unwrap(tsMod, nameNode.expression);
    if (
      tsMod.isStringLiteral(inner) ||
      tsMod.isNumericLiteral(inner) ||
      tsMod.isNoSubstitutionTemplateLiteral(inner)
    ) {
      return inner.text;
    }
  }
  return nameNode.getText(sf);
}

/** Collect identifiers referenced by a bound field RHS expression (calls, factories, objects). */
export function collectExprIdentifiers(
  tsMod: Ts,
  expr: ts.Expression,
  idents: ts.Identifier[] = [],
): ts.Identifier[] {
  const pushCallee = (callee: ts.Expression): void => {
    if (tsMod.isIdentifier(callee)) idents.push(callee);
    else if (tsMod.isPropertyAccessExpression(callee) && tsMod.isIdentifier(callee.name)) {
      idents.push(callee.name);
    }
  };
  if (tsMod.isCallExpression(expr)) {
    pushCallee(expr.expression);
    for (const a of expr.arguments) collectExprIdentifiers(tsMod, a, idents);
  } else if (tsMod.isArrowFunction(expr) || tsMod.isFunctionExpression(expr)) {
    const walkBody = (n: ts.Node): void => {
      if (tsMod.isCallExpression(n)) pushCallee(n.expression);
      tsMod.forEachChild(n, walkBody);
    };
    walkBody(expr.body);
  } else if (tsMod.isIdentifier(expr)) {
    idents.push(expr);
  } else if (tsMod.isPropertyAccessExpression(expr) && tsMod.isIdentifier(expr.name)) {
    idents.push(expr.name);
  } else if (tsMod.isObjectLiteralExpression(expr)) {
    for (const p of expr.properties) {
      if (tsMod.isPropertyAssignment(p)) collectExprIdentifiers(tsMod, p.initializer, idents);
      else if (tsMod.isShorthandPropertyAssignment(p)) idents.push(p.name);
    }
  }
  return idents;
}

/** Collect RHS expressions assigned to or initializing a class's `@Bind` fields. */
export function findBoundTargetExpressions(
  tsMod: Ts,
  clsNode: ts.ClassDeclaration,
  bindFields: ReadonlySet<string>,
  sf: ts.SourceFile,
): ts.Expression[] {
  const exprs: ts.Expression[] = [];
  const assignedThisField = (left: ts.Expression): string | null => {
    if (
      tsMod.isPropertyAccessExpression(left) &&
      left.expression.kind === tsMod.SyntaxKind.ThisKeyword
    ) {
      return left.name.text;
    }
    if (
      tsMod.isElementAccessExpression(left) &&
      left.expression.kind === tsMod.SyntaxKind.ThisKeyword
    ) {
      const arg = unwrap(tsMod, left.argumentExpression);
      if (
        tsMod.isStringLiteral(arg) ||
        tsMod.isNumericLiteral(arg) ||
        tsMod.isNoSubstitutionTemplateLiteral(arg)
      ) {
        return arg.text;
      }
    }
    return null;
  };
  const visit = (n: ts.Node): void => {
    if (tsMod.isBinaryExpression(n) && n.operatorToken.kind === tsMod.SyntaxKind.EqualsToken) {
      const field = assignedThisField(n.left);
      if (field && bindFields.has(field)) exprs.push(n.right);
    } else if (
      tsMod.isPropertyDeclaration(n) &&
      n.name &&
      n.initializer &&
      bindFields.has(propKeyText(tsMod, n.name, sf))
    ) {
      exprs.push(n.initializer);
    }
    tsMod.forEachChild(n, visit);
  };
  visit(clsNode);
  return exprs;
}

/** Collect identifiers referenced by `@Bind` field initializers and `this.<field> = ...` assignments. */
export function findBoundTargetIdentifiers(
  tsMod: Ts,
  clsNode: ts.ClassDeclaration,
  bindFields: ReadonlySet<string>,
  sf: ts.SourceFile,
): ts.Identifier[] {
  const idents: ts.Identifier[] = [];
  for (const expr of findBoundTargetExpressions(tsMod, clsNode, bindFields, sf)) {
    collectExprIdentifiers(tsMod, expr, idents);
  }
  return idents;
}

/** Resolve all HTTP endpoints mounted by a `@Module`/`@Component` class's `HttpModule.routes`. */
export function extractClassHttpEndpoints(
  tsMod: Ts,
  clsDecl: ts.ClassDeclaration | undefined,
  sf: ts.SourceFile,
  pkgRoot: string,
  binds: ExtractedNode["binds"],
  entries: ExtractedHttp["entries"],
  soleNodeInFile: boolean,
  checker: ts.TypeChecker,
): ExtractedHttp["endpoints"] {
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

  for (const entry of entries) {
    const matchingBinds = binds.filter((b) => entry.id && b.id === entry.id);
    const fields = new Set(
      (matchingBinds.length > 0 ? matchingBinds : entries.length === 1 ? binds : []).map(
        (b) => b.field,
      ),
    );
    if (fields.size === 0) continue;
    for (const expr of findBoundTargetExpressions(tsMod, clsDecl, fields, sf)) {
      pushEps(extractEndpoints(tsMod, expr, sf, checker), entry.prefix, entry.auth);
      const idents: ts.Identifier[] = [];
      collectExprIdentifiers(tsMod, expr, idents);
      for (const ident of idents) {
        const decl = resolveIdentDecl(tsMod, ident, checker);
        if (!decl || decl.getSourceFile().isDeclarationFile) continue;
        const declSf = decl.getSourceFile();
        const relFile = path.relative(pkgRoot, declSf.fileName).split(path.sep).join("/");
        pushEps(extractEndpoints(tsMod, decl, declSf, checker), entry.prefix, entry.auth, relFile);
      }
    }
  }
  if (entries.length === 1) {
    const only = entries[0]!;
    pushEps(extractEndpoints(tsMod, clsDecl, sf, checker), only.prefix, only.auth);
    if (endpoints.length === 0 && soleNodeInFile) {
      pushEps(extractEndpoints(tsMod, sf, sf, checker), only.prefix, only.auth);
    }
  }
  return endpoints;
}

const CHAINABLE_COMMANDER_METHODS = new Set([
  "option",
  "requiredOption",
  "addOption",
  "addCommand",
  "argument",
  "action",
  "addHelpText",
  "allowUnknownOption",
  "passThroughOptions",
  "configureHelp",
  "showHelpAfterError",
]);
const SETTER_COMMANDER_METHODS = new Set(["description", "alias", "summary", "usage", "version"]);

function formatCmdDisplay(parent: readonly string[], rawSub: string): string {
  const cleanSub = rawSub.trim();
  if (parent.length === 0) return cleanSub;
  const prefix = parent.join(" ");
  if (!cleanSub || cleanSub === prefix) return prefix;
  return cleanSub.startsWith(`${prefix} `) ? cleanSub : `${prefix} ${cleanSub}`;
}

function appendCmdSegments(parent: readonly string[], rawSub: string): string[] {
  const cleanSub = rawSub.trim();
  if (!cleanSub) return [...parent];
  const prefix = parent.join(" ");
  const token = cleanSub.split(/[ \t]/, 1)[0]!;
  if (prefix && (cleanSub === prefix || cleanSub.startsWith(`${prefix} `))) {
    const rest = cleanSub.slice(prefix.length).trim();
    return rest ? [...parent, rest.split(/[ \t]/, 1)[0]!] : [...parent];
  }
  return [...parent, token];
}

function paramsOfDecl(tsMod: Ts, decl: ts.Node): ts.NodeArray<ts.ParameterDeclaration> | undefined {
  if (
    tsMod.isFunctionDeclaration(decl) ||
    tsMod.isArrowFunction(decl) ||
    tsMod.isFunctionExpression(decl) ||
    tsMod.isMethodDeclaration(decl)
  ) {
    return decl.parameters;
  }
  if (
    tsMod.isVariableDeclaration(decl) &&
    decl.initializer &&
    (tsMod.isArrowFunction(decl.initializer) || tsMod.isFunctionExpression(decl.initializer))
  ) {
    return decl.initializer.parameters;
  }
  return undefined;
}

function evalStaticString(
  tsMod: Ts,
  expr: ts.Expression | undefined,
  checker: ts.TypeChecker,
  constParams: ReadonlyMap<string, string>,
): string | null {
  if (!expr) return null;
  const u = unwrap(tsMod, expr);
  if (tsMod.isIdentifier(u) && constParams.has(u.text)) return constParams.get(u.text)!;
  const v = evalStaticValue(tsMod, u, checker);
  return typeof v === "string" ? v : null;
}

function bindCallConstParams(
  tsMod: Ts,
  call: ts.CallExpression,
  targetDecl: ts.Declaration,
  checker: ts.TypeChecker,
  constParams: ReadonlyMap<string, string>,
): Map<string, string> {
  const next = new Map<string, string>();
  const params = paramsOfDecl(tsMod, targetDecl);
  if (!params) return next;
  for (let i = 0; i < params.length && i < call.arguments.length; i++) {
    const param = params[i]!;
    if (!tsMod.isIdentifier(param.name)) continue;
    const val = evalStaticString(tsMod, call.arguments[i], checker, constParams);
    if (val !== null) next.set(param.name.text, val);
  }
  return next;
}

/**
 * Extract Commander subcommands, options, and descriptions from a CLI command registration AST.
 * Shared by `penguin-kit docs` and `packages/docs` reference builds.
 */
export function extractCommanderInfo(
  tsMod: Ts,
  root: ts.Node,
  checker: ts.TypeChecker,
  rootSegments: readonly string[] = [],
  visited = new Set<string>(),
  depth = 0,
  cmdParamIdx = 0,
  constParams: ReadonlyMap<string, string> = new Map(),
): { commands: string[]; options: ExtractedCliOption[]; descriptions: string[] } {
  if (depth > 6) return { commands: [], options: [], descriptions: [] };
  const sf = root.getSourceFile();
  const paramSig =
    constParams.size > 0
      ? [...constParams.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${k}=${v}`)
          .join("\0")
      : "";
  const visitKey = `${sf.fileName}:${root.pos}:${rootSegments.join("\0")}:${cmdParamIdx}:${paramSig}`;
  if (visited.has(visitKey)) return { commands: [], options: [], descriptions: [] };
  visited.add(visitKey);

  const commands: string[] = [];
  const options: ExtractedCliOption[] = [];
  const descriptions: string[] = [];
  const varPaths = new Map<string, readonly string[]>();

  const rootParams = paramsOfDecl(tsMod, root);
  if (rootParams) {
    const param = rootParams[cmdParamIdx];
    if (param && tsMod.isIdentifier(param.name)) varPaths.set(param.name.text, rootSegments);
  }

  const resolveExprPath = (expr: ts.Expression): readonly string[] | null => {
    const u = unwrap(tsMod, expr);
    if (tsMod.isIdentifier(u)) return varPaths.get(u.text) ?? null;
    if (
      tsMod.isNewExpression(u) &&
      tsMod.isIdentifier(u.expression) &&
      u.expression.text === "Command"
    ) {
      const lit = strLiteralOf(tsMod, u.arguments?.[0]);
      return lit !== null ? appendCmdSegments(rootSegments, lit) : rootSegments;
    }
    if (tsMod.isCallExpression(u)) {
      if (tsMod.isPropertyAccessExpression(u.expression)) {
        const meth = u.expression.name.text;
        const parentPath = resolveExprPath(u.expression.expression);
        if (meth === "command") {
          const lit = strLiteralOf(tsMod, u.arguments[0]);
          if (lit !== null) return appendCmdSegments(parentPath ?? rootSegments, lit);
        }
        if (
          parentPath !== null &&
          (CHAINABLE_COMMANDER_METHODS.has(meth) ||
            (u.arguments.length > 0 && SETTER_COMMANDER_METHODS.has(meth)))
        ) {
          return parentPath;
        }
        return null;
      }
      for (const a of u.arguments) {
        const p = resolveExprPath(a);
        if (p !== null) return p;
      }
    }
    return null;
  };

  const mergeSub = (sub: {
    commands: string[];
    options: ExtractedCliOption[];
    descriptions: string[];
  }): void => {
    commands.push(...sub.commands);
    options.push(...sub.options);
    descriptions.push(...sub.descriptions);
  };

  const visit = (node: ts.Node): void => {
    if (tsMod.isSwitchStatement(node)) {
      const disc = evalStaticString(tsMod, node.expression, checker, constParams);
      if (disc !== null) {
        const clauses = node.caseBlock.clauses;
        let matchIdx = -1;
        let defaultIdx = -1;
        let allStatic = true;
        for (let i = 0; i < clauses.length; i++) {
          const c = clauses[i]!;
          if (tsMod.isDefaultClause(c)) {
            defaultIdx = i;
          } else {
            const cv = evalStaticString(tsMod, c.expression, checker, constParams);
            if (cv === null) allStatic = false;
            else if (cv === disc && matchIdx === -1) matchIdx = i;
          }
        }
        const startIdx = matchIdx !== -1 ? matchIdx : allStatic ? defaultIdx : -1;
        if (startIdx !== -1 || (matchIdx === -1 && allStatic && defaultIdx === -1)) {
          if (startIdx !== -1) {
            for (let i = startIdx; i < clauses.length; i++) {
              const stmts = clauses[i]!.statements;
              for (const s of stmts) visit(s);
              if (
                stmts.some(
                  (s) =>
                    tsMod.isBreakStatement(s) ||
                    tsMod.isReturnStatement(s) ||
                    tsMod.isThrowStatement(s),
                )
              ) {
                break;
              }
            }
          }
          return;
        }
      }
    }
    if (tsMod.isIfStatement(node)) {
      const cond = unwrap(tsMod, node.expression);
      if (tsMod.isBinaryExpression(cond)) {
        const opKind = cond.operatorToken.kind;
        const isEq =
          opKind === tsMod.SyntaxKind.EqualsEqualsEqualsToken ||
          opKind === tsMod.SyntaxKind.EqualsEqualsToken;
        const isNeq =
          opKind === tsMod.SyntaxKind.ExclamationEqualsEqualsToken ||
          opKind === tsMod.SyntaxKind.ExclamationEqualsToken;
        if (isEq || isNeq) {
          const lhs = evalStaticString(tsMod, cond.left, checker, constParams);
          const rhs = evalStaticString(tsMod, cond.right, checker, constParams);
          if (lhs !== null && rhs !== null) {
            const matched = isEq ? lhs === rhs : lhs !== rhs;
            if (matched) visit(node.thenStatement);
            else if (node.elseStatement) visit(node.elseStatement);
            return;
          }
        }
      }
    }
    if (
      tsMod.isMethodDeclaration(node) &&
      node.name &&
      propKeyText(tsMod, node.name, sf) === "register"
    ) {
      const first = node.parameters[0];
      if (first && tsMod.isIdentifier(first.name)) varPaths.set(first.name.text, rootSegments);
    } else if (
      tsMod.isPropertyAssignment(node) &&
      propKeyText(tsMod, node.name, sf) === "register"
    ) {
      const init = unwrap(tsMod, node.initializer);
      if (tsMod.isArrowFunction(init) || tsMod.isFunctionExpression(init)) {
        const first = init.parameters[0];
        if (first && tsMod.isIdentifier(first.name)) varPaths.set(first.name.text, rootSegments);
      } else if (tsMod.isIdentifier(init)) {
        const targetDecl = resolveIdentDecl(tsMod, init, checker);
        if (targetDecl && !targetDecl.getSourceFile().isDeclarationFile) {
          mergeSub(
            extractCommanderInfo(tsMod, targetDecl, checker, rootSegments, visited, depth + 1, 0),
          );
          return;
        }
      }
    } else if (tsMod.isShorthandPropertyAssignment(node) && node.name.text === "register") {
      const targetDecl = resolveIdentDecl(tsMod, node.name, checker);
      if (targetDecl && !targetDecl.getSourceFile().isDeclarationFile) {
        mergeSub(
          extractCommanderInfo(tsMod, targetDecl, checker, rootSegments, visited, depth + 1, 0),
        );
        return;
      }
    }
    if (tsMod.isVariableDeclaration(node) && tsMod.isIdentifier(node.name) && node.initializer) {
      const boundPath = resolveExprPath(node.initializer);
      if (boundPath !== null) varPaths.set(node.name.text, boundPath);
    }
    if (tsMod.isCallExpression(node)) {
      if (tsMod.isPropertyAccessExpression(node.expression)) {
        visit(node.expression.expression);
        for (const a of node.arguments) visit(a);
        const name = node.expression.name.text;
        const arg0 = node.arguments[0];
        const receiverPath = resolveExprPath(node.expression.expression);
        if (
          receiverPath === null &&
          node.expression.expression.kind === tsMod.SyntaxKind.ThisKeyword &&
          tsMod.isIdentifier(node.expression.name) &&
          node.arguments.length > 0
        ) {
          const cmdArgIdx = node.arguments.findIndex((a) => resolveExprPath(a) !== null);
          if (cmdArgIdx !== -1) {
            const cmdArgSegs = resolveExprPath(node.arguments[cmdArgIdx]!)!;
            const targetDecl = resolveIdentDecl(tsMod, node.expression.name, checker);
            if (targetDecl && !targetDecl.getSourceFile().isDeclarationFile) {
              const childParams = bindCallConstParams(
                tsMod,
                node,
                targetDecl,
                checker,
                constParams,
              );
              mergeSub(
                extractCommanderInfo(
                  tsMod,
                  targetDecl,
                  checker,
                  cmdArgSegs,
                  visited,
                  depth + 1,
                  cmdArgIdx,
                  childParams,
                ),
              );
              return;
            }
          }
        }
        const receiverSegs = receiverPath ?? rootSegments;
        const receiverDisplay = receiverSegs.join(" ");

        if (name === "addCommand" && arg0) {
          const subSegs = resolveExprPath(arg0);
          if (subSegs && subSegs.length > rootSegments.length) commands.push(subSegs.join(" "));
        } else if (
          name === "addOption" &&
          arg0 &&
          tsMod.isNewExpression(arg0) &&
          tsMod.isIdentifier(arg0.expression) &&
          arg0.expression.text === "Option"
        ) {
          const flag = strLiteralOf(tsMod, arg0.arguments?.[0]);
          if (flag !== null) {
            options.push({
              flag,
              desc: strLiteralOf(tsMod, arg0.arguments?.[1]) ?? "",
              required: false,
              command: receiverDisplay || undefined,
            });
          }
        } else {
          const lit0 = strLiteralOf(tsMod, arg0);
          if (lit0 !== null) {
            if (name === "command") commands.push(formatCmdDisplay(receiverSegs, lit0));
            else if (name === "description") descriptions.push(lit0);
            else if (name === "option" || name === "requiredOption") {
              options.push({
                flag: lit0,
                desc: strLiteralOf(tsMod, node.arguments[1]) ?? "",
                required: name === "requiredOption",
                command: receiverDisplay || undefined,
              });
            }
          }
        }
        return;
      }
      if (tsMod.isIdentifier(node.expression) && node.arguments.length > 0) {
        const cmdArgIdx = node.arguments.findIndex((a) => resolveExprPath(a) !== null);
        if (cmdArgIdx !== -1) {
          const cmdArgSegs = resolveExprPath(node.arguments[cmdArgIdx]!)!;
          const targetDecl = resolveIdentDecl(tsMod, node.expression, checker);
          if (targetDecl && !targetDecl.getSourceFile().isDeclarationFile) {
            const childParams = bindCallConstParams(tsMod, node, targetDecl, checker, constParams);
            mergeSub(
              extractCommanderInfo(
                tsMod,
                targetDecl,
                checker,
                cmdArgSegs,
                visited,
                depth + 1,
                cmdArgIdx,
                childParams,
              ),
            );
          }
        }
      }
    }
    tsMod.forEachChild(node, visit);
  };
  visit(root);
  return { commands, options, descriptions };
}

/**
 * Resolve Commander subcommands, options, and descriptions for a single CLI entry contributed by a
 * `@Module`/`@Component` class, strictly scoped to that entry's bound expressions so sibling
 * commands on the same class never cross-contaminate each other.
 */
export function extractClassCliInfo(
  tsMod: Ts,
  clsNode: ts.ClassDeclaration,
  sf: ts.SourceFile,
  binds: ReadonlyArray<{ field: string; id: string }>,
  entryId: string,
  rootSegments: readonly string[],
  isSoleEntryInClass: boolean,
  checker: ts.TypeChecker,
): { commands: string[]; options: ExtractedCliOption[]; descriptions: string[] } {
  const commands: string[] = [];
  const options: ExtractedCliOption[] = [];
  const descriptions: string[] = [];
  const visited = new Set<string>();
  const merge = (info: {
    commands: string[];
    options: ExtractedCliOption[];
    descriptions: string[];
  }): void => {
    commands.push(...info.commands);
    options.push(...info.options);
    descriptions.push(...info.descriptions);
  };

  const matchingBinds = binds.filter((b) => entryId && b.id === entryId);
  const fields = new Set(
    (matchingBinds.length > 0 ? matchingBinds : isSoleEntryInClass ? binds : []).map(
      (b) => b.field,
    ),
  );
  const exprs = fields.size > 0 ? findBoundTargetExpressions(tsMod, clsNode, fields, sf) : [];

  const followBoundExpr = (target: ts.Expression): void => {
    const u = unwrap(tsMod, target);
    if (tsMod.isCallExpression(u)) {
      const calleeIdent = tsMod.isIdentifier(u.expression)
        ? u.expression
        : tsMod.isPropertyAccessExpression(u.expression) && tsMod.isIdentifier(u.expression.name)
          ? u.expression.name
          : null;
      if (calleeIdent) {
        const decl = resolveIdentDecl(tsMod, calleeIdent, checker);
        if (decl && !decl.getSourceFile().isDeclarationFile) {
          const callParams = bindCallConstParams(tsMod, u, decl, checker, new Map());
          merge(
            extractCommanderInfo(tsMod, decl, checker, rootSegments, visited, 0, 0, callParams),
          );
        }
      }
      for (const a of u.arguments) followBoundExpr(a);
    } else if (tsMod.isIdentifier(u)) {
      const decl = resolveIdentDecl(tsMod, u, checker);
      if (decl && !decl.getSourceFile().isDeclarationFile) {
        merge(extractCommanderInfo(tsMod, decl, checker, rootSegments, visited));
      }
    } else if (tsMod.isPropertyAccessExpression(u) && tsMod.isIdentifier(u.name)) {
      const decl = resolveIdentDecl(tsMod, u.name, checker);
      if (decl && !decl.getSourceFile().isDeclarationFile) {
        merge(extractCommanderInfo(tsMod, decl, checker, rootSegments, visited));
      }
    } else if (tsMod.isObjectLiteralExpression(u)) {
      for (const p of u.properties) {
        if (tsMod.isPropertyAssignment(p)) {
          const pInit = unwrap(tsMod, p.initializer);
          if (
            propKeyText(tsMod, p.name, sf) === "register" &&
            (tsMod.isArrowFunction(pInit) || tsMod.isFunctionExpression(pInit))
          ) {
            // Inline `register` is already walked by `extractCommanderInfo(expr)` with exact cmdParamIdx.
            continue;
          }
          followBoundExpr(p.initializer);
        } else if (tsMod.isShorthandPropertyAssignment(p) && p.name.text !== "register") {
          followBoundExpr(p.name);
        }
      }
    } else if (tsMod.isArrowFunction(u) || tsMod.isFunctionExpression(u)) {
      const walkBody = (n: ts.Node): void => {
        if (tsMod.isCallExpression(n)) {
          followBoundExpr(n);
          return;
        }
        tsMod.forEachChild(n, walkBody);
      };
      walkBody(u.body);
    }
  };

  for (const expr of exprs) {
    merge(extractCommanderInfo(tsMod, expr, checker, rootSegments, visited));
    followBoundExpr(expr);
  }
  if (exprs.length === 0 && isSoleEntryInClass) {
    merge(extractCommanderInfo(tsMod, clsNode, checker, rootSegments, visited));
  }
  return { commands, options, descriptions };
}
