/** Finds a named thing in one file of the repository, and reads a constant's value. */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export interface Found {
  line: number;
  value?: unknown;
}

/** Parsed files, by absolute path. */
export type SourceCache = Map<string, ts.SourceFile>;

const SCRIPT = /\.(?:[cm]?[jt]s|tsx|jsx)$/;

function parse(file: string, cache: SourceCache): ts.SourceFile {
  let source = cache.get(file);
  if (source === undefined) {
    source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    cache.set(file, source);
  }
  return source;
}

function nameOf(node: ts.Node): string | undefined {
  const name = (node as ts.NamedDeclaration).name;
  if (name === undefined) return undefined;
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name))
    return name.text;
  return undefined;
}

const isDeclaration = (node: ts.Node): boolean =>
  ts.isVariableDeclaration(node) ||
  ts.isFunctionDeclaration(node) ||
  ts.isClassDeclaration(node) ||
  ts.isInterfaceDeclaration(node) ||
  ts.isTypeAliasDeclaration(node) ||
  ts.isEnumDeclaration(node);

/** The declaration of `name`, nearest the top of the tree. */
function declared(root: ts.Node, name: string): ts.Node | undefined {
  let level: ts.Node[] = [root];
  while (level.length > 0) {
    const hit = level.find((node) => isDeclaration(node) && nameOf(node) === name);
    if (hit !== undefined) return hit;
    level = level.flatMap((node) => {
      const children: ts.Node[] = [];
      ts.forEachChild(node, (child) => void children.push(child));
      return children;
    });
  }
  return undefined;
}

/** Past the wrappers that do not change a literal's value: `as const`, `Object.freeze(…)`, … */
function unwrap(node: ts.Expression): ts.Expression {
  if (
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node)
  )
    return unwrap(node.expression);
  if (
    (ts.isCallExpression(node) && node.expression.getText() === "Object.freeze") ||
    (ts.isNewExpression(node) && ["Set", "Map"].includes(node.expression.getText()))
  ) {
    const [first] = node.arguments ?? [];
    if (first !== undefined) return unwrap(first);
  }
  return node;
}

/** The object literal a function returns, its last `return` first: early ones are special cases. */
function returned(node: ts.FunctionLikeDeclaration): ts.ObjectLiteralExpression | undefined {
  const { body } = node;
  if (body === undefined) return undefined;
  const results = ts.isBlock(body)
    ? body.statements.flatMap((item) =>
        ts.isReturnStatement(item) && item.expression ? [item.expression] : [],
      )
    : [body];
  return results
    .map(unwrap)
    .reverse()
    .find((item) => ts.isObjectLiteralExpression(item));
}

/**
 * The member `name` of a class, interface, enum or object literal; of a function, a parameter or
 * else a key of the object it returns.
 */
function member(node: ts.Node, name: string): ts.Node | undefined {
  const target =
    (ts.isVariableDeclaration(node) ||
      ts.isPropertyAssignment(node) ||
      ts.isPropertyDeclaration(node)) &&
    node.initializer
      ? unwrap(node.initializer)
      : node;
  const members = ts.isObjectLiteralExpression(target)
    ? target.properties
    : ts.isClassLike(target) || ts.isInterfaceDeclaration(target) || ts.isEnumDeclaration(target)
      ? target.members
      : ts.isFunctionLike(target)
        ? target.parameters
        : undefined;
  const own = [...(members ?? [])].find((item: ts.Node) => nameOf(item) === name);
  if (own !== undefined || !ts.isFunctionLike(target)) return own;
  const result = returned(target as ts.FunctionLikeDeclaration);
  return result && member(result, name);
}

const UNKNOWN = Symbol("unknown");

function evaluate(input: ts.Expression, source: ts.SourceFile, cache: SourceCache): unknown {
  const node = unwrap(input);
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text.replaceAll("_", ""));
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken) {
    const value = evaluate(node.operand, source, cache);
    return typeof value === "number" ? -value : UNKNOWN;
  }
  if (ts.isArrayLiteralExpression(node)) {
    const values = node.elements.map((item) => evaluate(item, source, cache));
    return values.includes(UNKNOWN) ? UNKNOWN : values;
  }
  if (ts.isBinaryExpression(node)) {
    const right = evaluate(node.right, source, cache);
    // `configured ?? 20`: the default is what stands on the right.
    if (
      [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(
        node.operatorToken.kind,
      )
    )
      return right;
    const left = evaluate(node.left, source, cache);
    if (typeof left !== "number" || typeof right !== "number") return UNKNOWN;
    switch (node.operatorToken.kind) {
      case ts.SyntaxKind.AsteriskToken:
        return left * right;
      case ts.SyntaxKind.AsteriskAsteriskToken:
        return left ** right;
      case ts.SyntaxKind.SlashToken:
        return left / right;
      case ts.SyntaxKind.PlusToken:
        return left + right;
      case ts.SyntaxKind.MinusToken:
        return left - right;
      default:
        return UNKNOWN;
    }
  }
  // A schema's own default: `z.number().int().default(20)`.
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.arguments.length > 0 &&
    node.expression.name.text === "default"
  )
    return evaluate(node.arguments[0]!, source, cache);
  if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
    const names = node.getText(source).split(".");
    const local = lookup(source, names);
    if (local !== undefined) return valueOf(local, source, cache);
    return imported(names, source, cache);
  }
  return UNKNOWN;
}

/** The value of a name brought in by a relative import. */
function imported(names: string[], source: ts.SourceFile, cache: SourceCache): unknown {
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
      continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
    const element = bindings.elements.find((item) => item.name.text === names[0]);
    if (element === undefined || !statement.moduleSpecifier.text.startsWith(".")) continue;
    const base = path.resolve(path.dirname(source.fileName), statement.moduleSpecifier.text);
    const file = [base.replace(/\.js$/, ".ts"), `${base}.ts`, path.join(base, "index.ts")].find(
      (candidate) => candidate.endsWith(".ts") && fs.existsSync(candidate),
    );
    if (file === undefined) continue;
    const target = parse(file, cache);
    const original = (element.propertyName ?? element.name).text;
    const node = lookup(target, [original, ...names.slice(1)]);
    if (node !== undefined) return valueOf(node, target, cache);
  }
  return UNKNOWN;
}

function lookup(source: ts.SourceFile, names: readonly string[]): ts.Node | undefined {
  const [first, ...rest] = names;
  let node = first === undefined ? undefined : declared(source, first);
  for (const name of rest) node = node === undefined ? undefined : member(node, name);
  return node;
}

function valueOf(node: ts.Node, source: ts.SourceFile, cache: SourceCache): unknown {
  const initializer = (node as ts.VariableDeclaration).initializer;
  return initializer === undefined ? UNKNOWN : evaluate(initializer, source, cache);
}

/**
 * Finds `symbol` (`NAME`, `Class.member` or `OBJECT.key.key`) in a file. In a script it must be
 * declared there; in JSON it is a key path; in any other text file it is a string the file holds.
 * Undefined when the file has no such thing; `value` is absent when it is not a constant.
 */
export function findInFile(file: string, symbol: string, cache: SourceCache): Found | undefined {
  if (SCRIPT.test(file)) {
    const source = parse(file, cache);
    const node = lookup(source, symbol.split("."));
    if (node === undefined) return undefined;
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    const value = valueOf(node, source, cache);
    return value === UNKNOWN ? { line } : { line, value };
  }
  const text = fs.readFileSync(file, "utf8");
  if (file.endsWith(".json")) {
    let value: unknown = JSON.parse(text);
    for (const key of symbol.split(".")) {
      if (value === null || typeof value !== "object" || !(key in value)) return undefined;
      value = (value as Record<string, unknown>)[key];
    }
    const last = JSON.stringify(symbol.split(".").at(-1));
    return { line: text.split("\n").findIndex((line) => line.includes(last)) + 1, value };
  }
  const at = text.split("\n").findIndex((line) => line.includes(symbol));
  return at < 0 ? undefined : { line: at + 1 };
}
