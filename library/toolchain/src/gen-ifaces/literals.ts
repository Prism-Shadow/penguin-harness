import path from "node:path";
import type ts from "typescript";
import type { RefToken, Ts } from "./types.js";

export function where(node: ts.Node): string {
  const sf = node.getSourceFile();
  const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
  return `${path.relative(process.cwd(), sf.fileName)}:${line + 1}`;
}

export function unwrap(tsMod: Ts, e: ts.Expression): ts.Expression {
  return tsMod.isSatisfiesExpression(e) ||
    tsMod.isAsExpression(e) ||
    tsMod.isParenthesizedExpression(e)
    ? unwrap(tsMod, e.expression)
    : e;
}

/** A key as it reads in a path: `.id`, or `["PluginLibraryModule.skills"]`. */
export function keyLabel(key: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
}

export function decoratorCall(
  tsMod: Ts,
  node: ts.HasDecorators,
  name: string,
): ts.CallExpression | null {
  for (const dec of tsMod.getDecorators?.(node) ?? []) {
    const call = dec.expression;
    if (
      tsMod.isCallExpression(call) &&
      tsMod.isIdentifier(call.expression) &&
      call.expression.text === name
    ) {
      return call;
    }
  }
  return null;
}

/** An `@Interface()` decorator, like every other decorator here a factory call. */
export function hasInterfaceDecorator(tsMod: Ts, d: ts.Node): boolean {
  if (!tsMod.canHaveDecorators(d)) return false;
  return (tsMod.getDecorators?.(d) ?? []).some(
    (dec) =>
      tsMod.isCallExpression(dec.expression) &&
      tsMod.isIdentifier(dec.expression.expression) &&
      dec.expression.expression.text === "Interface",
  );
}

/**
 * An interface handle, wherever it is declared, in either spelling: `@Interface()`
 * on a class that declares its own abstract members, or `extends Interface<…>()` for
 * an interface that IS an existing type (see core kernel/markers.ts).
 */
/** An explicit key pins the table key: `@Interface("<pkg>#<Name>")` on the class. */
export function ifaceKeyOverrideOf(tsMod: Ts, d: ts.Node): string | null {
  if (!tsMod.canHaveDecorators(d)) return null;
  for (const dec of tsMod.getDecorators?.(d) ?? []) {
    if (
      tsMod.isCallExpression(dec.expression) &&
      tsMod.isIdentifier(dec.expression.expression) &&
      dec.expression.expression.text === "Interface" &&
      dec.expression.arguments.length > 0 &&
      tsMod.isStringLiteral(dec.expression.arguments[0]!) &&
      dec.expression.arguments[0]!.text
    ) {
      return dec.expression.arguments[0]!.text;
    }
  }
  return null;
}

/**
 * The explicit `@Interface("<pkg>#<Name>")` pin on a symbol, read from the symbol's own
 * declarations when the key chain needs it.
 */
export function explicitKeyOf(tsMod: Ts, symbol: ts.Symbol): string | null {
  for (const d of symbol.declarations ?? []) {
    if (tsMod.isClassDeclaration(d)) {
      const key = ifaceKeyOverrideOf(tsMod, d);
      if (key) return key;
    }
  }
  return null;
}

export function isInterfaceClassDecl(tsMod: Ts, d: ts.Node): boolean {
  return (
    tsMod.isClassDeclaration(d) &&
    (hasInterfaceDecorator(tsMod, d) ||
      (d.heritageClauses ?? []).some((h) =>
        h.types.some(
          (t) =>
            tsMod.isCallExpression(t.expression) &&
            tsMod.isIdentifier(t.expression.expression) &&
            t.expression.expression.text === "Interface",
        ),
      ))
  );
}

/**
 * A decorated interface class must be exactly a declaration. Anything else — a base to
 * inherit members from, a constructor, a member with a body, a private one — would put
 * implementation into the contract or hide part of it, and which of the two was meant
 * is not something to guess at.
 */
export function checkDecoratedInterface(
  tsMod: Ts,
  d: ts.Node,
  file: string,
  errors: string[],
): void {
  if (!tsMod.isClassDeclaration(d) || !hasInterfaceDecorator(tsMod, d)) return;
  const name = d.name?.text ?? "?";
  const abstract = (d.modifiers ?? []).some((m) => m.kind === tsMod.SyntaxKind.AbstractKeyword);
  if (!abstract) errors.push(`${file}: @Interface() ${name}: must be an abstract class`);
  if ((d.heritageClauses ?? []).length > 0) {
    errors.push(
      `${file}: @Interface() ${name}: must not extend or implement anything — an interface that IS an existing type uses \`extends Interface<T>()\``,
    );
  }
  for (const m of d.members) {
    const mods = tsMod.canHaveModifiers(m) ? (tsMod.getModifiers(m) ?? []) : [];
    const has = (k: ts.SyntaxKind) => mods.some((x) => x.kind === k);
    const label = m.name?.getText?.() ?? "member";
    if (tsMod.isConstructorDeclaration(m)) {
      errors.push(`${file}: @Interface() ${name}: must not declare a constructor`);
      continue;
    }
    if (has(tsMod.SyntaxKind.PrivateKeyword) || has(tsMod.SyntaxKind.ProtectedKeyword)) {
      errors.push(`${file}: @Interface() ${name}.${label}: every member is public`);
    }
    if (has(tsMod.SyntaxKind.StaticKeyword)) {
      errors.push(`${file}: @Interface() ${name}.${label}: static members are not part of it`);
    }
    if (!has(tsMod.SyntaxKind.AbstractKeyword)) {
      errors.push(
        `${file}: @Interface() ${name}.${label}: must be abstract — a member with a body is implementation`,
      );
    }
  }
}

export interface LiteralReaders {
  literal(node: ts.Expression, file: string): unknown;
  contributionLiteral(node: ts.Expression, label: string): unknown;
  metaLiteral(
    arg: ts.Expression,
    file: string,
    decorator: string,
    owner: string,
  ): Record<string, unknown>;
  refLiteral(node: ts.Expression, file: string, owner?: string | null): unknown;
}

export function createLiteralReaders(
  tsMod: Ts,
  checker: ts.TypeChecker,
  errors: string[],
): LiteralReaders {
  const literal = (node: ts.Expression, file: string): unknown => {
    if (tsMod.isObjectLiteralExpression(node)) {
      const out: Record<string, unknown> = {};
      for (const prop of node.properties) {
        if (!tsMod.isPropertyAssignment(prop)) {
          errors.push(
            `${file}:${node.getStart()}: manifest literal: only plain properties are allowed`,
          );
          continue;
        }
        const key = tsMod.isIdentifier(prop.name)
          ? prop.name.text
          : tsMod.isStringLiteral(prop.name)
            ? prop.name.text
            : null;
        if (key === null) {
          errors.push(`${file}: manifest literal: computed property names are not allowed`);
          continue;
        }
        out[key] = literal(prop.initializer, file);
      }
      return out;
    }
    if (tsMod.isArrayLiteralExpression(node)) return node.elements.map((e) => literal(e, file));
    if (tsMod.isStringLiteral(node) || tsMod.isNoSubstitutionTemplateLiteral(node))
      return node.text;
    if (tsMod.isNumericLiteral(node)) return Number(node.text);
    if (node.kind === tsMod.SyntaxKind.TrueKeyword) return true;
    if (node.kind === tsMod.SyntaxKind.FalseKeyword) return false;
    if (node.kind === tsMod.SyntaxKind.NullKeyword) return null;
    if (
      tsMod.isAsExpression(node) ||
      tsMod.isSatisfiesExpression(node) ||
      tsMod.isParenthesizedExpression(node)
    ) {
      return literal(node.expression, file);
    }
    errors.push(
      `${file}:${node.getStart()}: manifest literal: '${node.getText().slice(0, 40)}' is not a literal — a manifest is data`,
    );
    return null;
  };

  /**
   * A value under a class's `contributes`. The host reads contributions out of ifaces.json
   * without running the package (a content plugin has no code to run), so each one is written
   * out in full.
   */
  const contributionLiteral = (node: ts.Expression, label: string): unknown => {
    const refuse = (at: ts.Node, what: string, keyPath = label): null => {
      errors.push(
        `${where(at)}: ${keyPath}: ${what} — a contribution is data the host reads without running the package; write the value out`,
      );
      return null;
    };
    const value = unwrap(tsMod, node);
    if (tsMod.isObjectLiteralExpression(value)) {
      const out: Record<string, unknown> = {};
      for (const prop of value.properties) {
        if (tsMod.isSpreadAssignment(prop)) refuse(prop, `'${prop.getText()}' is a spread`);
        else if (tsMod.isShorthandPropertyAssignment(prop))
          refuse(
            prop,
            `'${prop.name.text}' is shorthand for a reference`,
            `${label}${keyLabel(prop.name.text)}`,
          );
        else if (!tsMod.isPropertyAssignment(prop))
          refuse(prop, `'${prop.getText().slice(0, 40)}' is not a plain property`);
        else if (!tsMod.isIdentifier(prop.name) && !tsMod.isStringLiteral(prop.name))
          refuse(prop.name, `the key '${prop.name.getText()}' is not a plain name`);
        else
          out[prop.name.text] = contributionLiteral(
            prop.initializer,
            `${label}${keyLabel(prop.name.text)}`,
          );
      }
      return out;
    }
    if (tsMod.isArrayLiteralExpression(value)) {
      return value.elements.map((e, i) =>
        tsMod.isSpreadElement(e)
          ? refuse(e, `'${e.getText()}' is a spread`)
          : contributionLiteral(e, `${label}[${i}]`),
      );
    }
    if (tsMod.isIdentifier(value)) return refuse(value, `'${value.text}' is a reference`);
    if (tsMod.isStringLiteral(value) || tsMod.isNoSubstitutionTemplateLiteral(value))
      return value.text;
    if (tsMod.isNumericLiteral(value)) return Number(value.text);
    if (value.kind === tsMod.SyntaxKind.TrueKeyword) return true;
    if (value.kind === tsMod.SyntaxKind.FalseKeyword) return false;
    if (value.kind === tsMod.SyntaxKind.NullKeyword) return null;
    return refuse(value, `'${value.getText().slice(0, 40)}' is not a literal`);
  };

  const refLiteral = (node: ts.Expression, file: string, owner: string | null = null): unknown => {
    if (tsMod.isIdentifier(node)) {
      const sym = checker.getSymbolAtLocation(node);
      const resolved =
        sym && sym.flags & tsMod.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
      // An import whose target is not in any scanned project (a workspace package's `exports`
      // points at unbuilt `dist`) resolves to the checker's error symbol; keep the identifier
      // text so the deferred children resolution below can still fall back to the class name.
      const usable = Boolean(resolved && (resolved.declarations?.length ?? 0) > 0);
      const token: RefToken = usable ? { $id: resolved } : { $id: undefined, $name: node.text };
      return token;
    }
    if (tsMod.isObjectLiteralExpression(node)) {
      const out: Record<string, unknown> = {};
      for (const prop of node.properties) {
        if (!tsMod.isPropertyAssignment(prop)) {
          errors.push(`${file}: @Module literal: only plain properties are allowed`);
          continue;
        }
        const key = tsMod.isIdentifier(prop.name)
          ? prop.name.text
          : tsMod.isStringLiteral(prop.name)
            ? prop.name.text
            : null;
        if (key === null) {
          errors.push(`${file}: @Module literal: computed property names are not allowed`);
          continue;
        }
        out[key] =
          owner !== null && key === "contributes"
            ? contributionLiteral(prop.initializer, `${owner} contributes`)
            : refLiteral(prop.initializer, file);
      }
      return out;
    }
    if (tsMod.isArrayLiteralExpression(node)) return node.elements.map((e) => refLiteral(e, file));
    return literal(node, file);
  };

  const metaLiteral = (
    arg: ts.Expression,
    file: string,
    decorator: string,
    owner: string,
  ): Record<string, unknown> => {
    const inner = unwrap(tsMod, arg);
    if (tsMod.isObjectLiteralExpression(inner)) {
      return refLiteral(inner, file, owner) as Record<string, unknown>;
    }
    errors.push(
      `${where(arg)}: @${decorator}(${arg.getText().slice(0, 40)}) on ${owner}: the argument must be an object literal — the generator reads it off the source and never runs it`,
    );
    return {};
  };

  return { literal, contributionLiteral, metaLiteral, refLiteral };
}
