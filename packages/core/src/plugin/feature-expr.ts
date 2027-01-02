/**
 * PRFC-0027 `FeatureExpr` LL(1) parser, canonicalizer, and short-circuit evaluator,
 * built on `chevrotain` with strict lexical isolation and anti-pathology caps.
 *
 * Grammar (LL(1)):
 *   expr     := or_expr EOF
 *   or_expr  := and_expr ( "||" and_expr )*
 *   and_expr := unary ( "&&" unary )*
 *   unary    := "!" primary
 *             | primary
 *   primary  := "(" or_expr ")"
 *             | atom
 *   atom     := NS ":" VALUE
 *             | IDENT
 */
import { createToken, EmbeddedActionsParser, Lexer } from "chevrotain";

export type FeatureExpr =
  | { readonly op: "and"; readonly args: readonly FeatureExpr[] }
  | { readonly op: "or"; readonly args: readonly FeatureExpr[] }
  | { readonly op: "not"; readonly arg: FeatureExpr }
  | { readonly op: "partition"; readonly ns: string; readonly value: string }
  | { readonly op: "additive"; readonly name: string };

export class FeatureExprError extends Error {
  constructor(
    message: string,
    readonly column?: number,
  ) {
    super(column !== undefined ? `column ${column}: ${message}` : message);
    this.name = "FeatureExprError";
  }
}

export const FEATURE_EXPR_MAX_LENGTH = 65_536;
export const FEATURE_EXPR_MAX_NODES = 65_536;
export const FEATURE_EXPR_MAX_DEPTH = 256;

export const NS_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
export const VALUE_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const IDENT_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;
export const RESERVED_WORDS: ReadonlySet<string> = new Set(["and", "or", "not", "true", "false"]);

// ── Chevrotain lexer tokens (strictly disjoint from operator characters) ─────

const WhiteSpace = createToken({ name: "WhiteSpace", pattern: /\s+/, group: Lexer.SKIPPED });
const AndOp = createToken({ name: "AndOp", pattern: /&&/ });
const OrOp = createToken({ name: "OrOp", pattern: /\|\|/ });
const NotOp = createToken({ name: "NotOp", pattern: /!/ });
const LParen = createToken({ name: "LParen", pattern: /\(/ });
const RParen = createToken({ name: "RParen", pattern: /\)/ });
const PartitionAtom = createToken({
  name: "PartitionAtom",
  pattern: /[a-z][a-z0-9-]{0,31}:[a-z0-9][a-z0-9._-]{0,63}(?![a-z0-9._:-])/,
});
const Ident = createToken({
  name: "Ident",
  pattern: /[a-z][a-z0-9-]{0,63}(?![a-z0-9._:-])/,
});

const allTokens = [WhiteSpace, AndOp, OrOp, NotOp, LParen, RParen, PartitionAtom, Ident];
let cachedFeatureLexer: Lexer | null = null;
function getFeatureLexer(): Lexer {
  return (cachedFeatureLexer ??= new Lexer(allTokens, { ensureOptimizations: false }));
}

class FeatureExprParser extends EmbeddedActionsParser {
  private nodeCount = 0;
  private depth = 0;

  constructor() {
    super(allTokens, { maxLookahead: 1, recoveryEnabled: false });
    this.performSelfAnalysis();
  }

  public resetLimits(): void {
    this.nodeCount = 0;
    this.depth = 0;
  }

  private bumpNode(col?: number): void {
    this.nodeCount += 1;
    if (this.nodeCount > FEATURE_EXPR_MAX_NODES) {
      throw new FeatureExprError(
        `expression exceeds maximum of ${FEATURE_EXPR_MAX_NODES} AST nodes`,
        col,
      );
    }
  }

  public readonly expr = this.RULE("expr", (): FeatureExpr => {
    return this.SUBRULE(this.orExpr);
  });

  private readonly orExpr = this.RULE("orExpr", (): FeatureExpr => {
    const args: FeatureExpr[] = [this.SUBRULE(this.andExpr)];
    this.MANY(() => {
      const op = this.CONSUME(OrOp);
      this.ACTION(() => this.bumpNode(op.startColumn));
      args.push(this.SUBRULE2(this.andExpr));
    });
    return args.length === 1 ? args[0]! : { op: "or", args };
  });

  private readonly andExpr = this.RULE("andExpr", (): FeatureExpr => {
    const args: FeatureExpr[] = [this.SUBRULE(this.unary)];
    this.MANY(() => {
      const op = this.CONSUME(AndOp);
      this.ACTION(() => this.bumpNode(op.startColumn));
      args.push(this.SUBRULE2(this.unary));
    });
    return args.length === 1 ? args[0]! : { op: "and", args };
  });

  /** `unary := "!" primary | primary` — forbids `!!x` stacked negation at the grammar level. */
  private readonly unary = this.RULE("unary", (): FeatureExpr => {
    return this.OR([
      {
        ALT: () => {
          const bang = this.CONSUME(NotOp);
          this.ACTION(() => this.bumpNode(bang.startColumn));
          const arg = this.SUBRULE(this.primary);
          return { op: "not", arg } as FeatureExpr;
        },
      },
      {
        ALT: () => this.SUBRULE2(this.primary),
      },
    ]);
  });

  private readonly primary = this.RULE("primary", (): FeatureExpr => {
    return this.OR([
      {
        ALT: () => {
          const lp = this.CONSUME(LParen);
          this.ACTION(() => {
            this.depth += 1;
            if (this.depth > FEATURE_EXPR_MAX_DEPTH) {
              throw new FeatureExprError(
                `expression exceeds maximum nesting depth of ${FEATURE_EXPR_MAX_DEPTH}`,
                lp.startColumn,
              );
            }
          });
          const inner = this.SUBRULE(this.orExpr);
          this.CONSUME(RParen);
          this.ACTION(() => {
            this.depth -= 1;
          });
          return inner;
        },
      },
      {
        ALT: () => {
          const tok = this.CONSUME(PartitionAtom);
          return this.ACTION(() => {
            this.bumpNode(tok.startColumn);
            const sep = tok.image.indexOf(":");
            const ns = tok.image.slice(0, sep);
            const value = tok.image.slice(sep + 1);
            if (RESERVED_WORDS.has(ns)) {
              throw new FeatureExprError(
                `reserved word "${ns}" cannot be used as a partition namespace`,
                tok.startColumn,
              );
            }
            return { op: "partition", ns, value } as FeatureExpr;
          });
        },
      },
      {
        ALT: () => {
          const tok = this.CONSUME(Ident);
          return this.ACTION(() => {
            this.bumpNode(tok.startColumn);
            if (RESERVED_WORDS.has(tok.image)) {
              throw new FeatureExprError(
                `reserved word "${tok.image}" is not allowed (use &&, ||, or ! for boolean operators)`,
                tok.startColumn,
              );
            }
            return { op: "additive", name: tok.image } as FeatureExpr;
          });
        },
      },
    ]);
  });
}

let cachedParser: FeatureExprParser | null = null;
function getFeatureParser(): FeatureExprParser {
  return (cachedParser ??= new FeatureExprParser());
}

function parseSingleExpr(source: string): FeatureExpr {
  if (source.length === 0 || source.trim().length === 0) {
    throw new FeatureExprError("feature expression must not be empty", 1);
  }
  if (source.length > FEATURE_EXPR_MAX_LENGTH) {
    throw new FeatureExprError(
      `feature expression exceeds maximum length of ${FEATURE_EXPR_MAX_LENGTH} characters`,
      FEATURE_EXPR_MAX_LENGTH + 1,
    );
  }

  const lexResult = getFeatureLexer().tokenize(source);
  if (lexResult.errors.length > 0) {
    const first = lexResult.errors[0]!;
    throw new FeatureExprError(first.message, first.column ?? first.offset + 1);
  }

  const parser = getFeatureParser();
  parser.resetLimits();
  parser.input = lexResult.tokens;
  const ast = parser.expr();
  if (parser.errors.length > 0) {
    const first = parser.errors[0]!;
    const col = first.token?.startColumn;
    const resolvedCol =
      typeof col === "number" && Number.isFinite(col) && col > 0 ? col : source.length + 1;
    throw new FeatureExprError(first.message, resolvedCol);
  }
  return ast;
}

/**
 * Parses a single FeatureExpr string or an array shorthand (joined by implicit `&&`).
 * Throws `FeatureExprError` with column info on any invalid or pathological input.
 */
export function parseFeatureExpr(input: string | readonly string[]): FeatureExpr {
  if (typeof input === "string") return parseSingleExpr(input);
  if (input.length === 0) {
    throw new FeatureExprError("feature expression array must not be empty");
  }
  const parts: FeatureExpr[] = [];
  let totalNodes = 0;
  let combinedLen = 0;
  for (let i = 0; i < input.length; i++) {
    const item = input[i];
    if (typeof item !== "string") {
      throw new FeatureExprError("feature expression array elements must be strings");
    }
    combinedLen += (i > 0 ? 2 : 0) + item.length;
    if (combinedLen > FEATURE_EXPR_MAX_LENGTH) {
      throw new FeatureExprError(
        `combined feature expression exceeds maximum length of ${FEATURE_EXPR_MAX_LENGTH} characters`,
      );
    }
    const parsed = parseSingleExpr(item);
    totalNodes += countNodes(parsed) + (i > 0 ? 1 : 0);
    if (totalNodes > FEATURE_EXPR_MAX_NODES) {
      throw new FeatureExprError(
        `combined feature expression exceeds maximum of ${FEATURE_EXPR_MAX_NODES} AST nodes`,
      );
    }
    if (parsed.op === "and") parts.push(...parsed.args);
    else parts.push(parsed);
  }
  const combined: FeatureExpr = parts.length === 1 ? parts[0]! : { op: "and", args: parts };
  // Enforce combined length (including any inserted parens) and combined nesting depth by
  // verifying that the canonical serialization fits within budget and round-trips cleanly.
  const formatted = formatFeatureExpr(combined);
  parseSingleExpr(formatted);
  return combined;
}

function countNodes(expr: FeatureExpr): number {
  switch (expr.op) {
    case "additive":
    case "partition":
      return 1;
    case "not":
      return 1 + countNodes(expr.arg);
    case "and":
    case "or":
      return expr.args.reduce((sum, a) => sum + countNodes(a), expr.args.length - 1);
  }
}

function formatWithJoin(expr: FeatureExpr, andSep: string, orSep: string): string {
  switch (expr.op) {
    case "additive":
      return expr.name;
    case "partition":
      return `${expr.ns}:${expr.value}`;
    case "not": {
      const inner = formatWithJoin(expr.arg, andSep, orSep);
      return expr.arg.op === "and" || expr.arg.op === "or" || expr.arg.op === "not"
        ? `!(${inner})`
        : `!${inner}`;
    }
    case "and":
      return expr.args
        .map((a) =>
          a.op === "or"
            ? `(${formatWithJoin(a, andSep, orSep)})`
            : formatWithJoin(a, andSep, orSep),
        )
        .join(andSep);
    case "or":
      return expr.args.map((a) => formatWithJoin(a, andSep, orSep)).join(orSep);
  }
}

/**
 * Serializes a parsed FeatureExpr into its unique canonical string form.
 * Falls back to compact operator spacing if spaces would exceed {@link FEATURE_EXPR_MAX_LENGTH}.
 */
export function formatFeatureExpr(expr: FeatureExpr): string {
  const spaced = formatWithJoin(expr, " && ", " || ");
  if (spaced.length <= FEATURE_EXPR_MAX_LENGTH) return spaced;
  const compact = formatWithJoin(expr, "&&", "||");
  if (compact.length <= FEATURE_EXPR_MAX_LENGTH) return compact;
  throw new FeatureExprError(
    `formatted feature expression exceeds maximum length of ${FEATURE_EXPR_MAX_LENGTH} characters`,
  );
}

export interface FeatureEvalEnv {
  /** Additive features currently enabled on this package. */
  readonly enabledFeatures: ReadonlySet<string>;
  /** Evaluates a partition classifier `(ns, value)`. Unknown namespaces MUST return false. */
  checkPartition(ns: string, value: string): boolean | Promise<boolean>;
}

/** Short-circuit async evaluation of a parsed FeatureExpr. */
export async function evaluateFeatureExpr(
  expr: FeatureExpr,
  env: FeatureEvalEnv,
): Promise<boolean> {
  switch (expr.op) {
    case "additive":
      return env.enabledFeatures.has(expr.name);
    case "partition":
      return Boolean(await env.checkPartition(expr.ns, expr.value));
    case "not":
      return !(await evaluateFeatureExpr(expr.arg, env));
    case "and":
      for (const arg of expr.args) {
        if (!(await evaluateFeatureExpr(arg, env))) return false;
      }
      return true;
    case "or":
      for (const arg of expr.args) {
        if (await evaluateFeatureExpr(arg, env)) return true;
      }
      return false;
  }
}

/** Collects all referenced additive names and partition `(ns, value)` pairs from an AST. */
export function collectFeatureExprRefs(expr: FeatureExpr): {
  additives: Set<string>;
  partitions: Array<{ ns: string; value: string }>;
} {
  const additives = new Set<string>();
  const partitions: Array<{ ns: string; value: string }> = [];
  const walk = (node: FeatureExpr): void => {
    switch (node.op) {
      case "additive":
        additives.add(node.name);
        break;
      case "partition":
        partitions.push({ ns: node.ns, value: node.value });
        break;
      case "not":
        walk(node.arg);
        break;
      case "and":
      case "or":
        for (const a of node.args) walk(a);
        break;
    }
  };
  walk(expr);
  return { additives, partitions };
}
