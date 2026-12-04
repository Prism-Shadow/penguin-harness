/**
 * gen-docs: single-package AST Markdown reference generator for PenguinHarness plugins.
 *
 * Reads one plugin package's `package.json` and `tsconfig.json` (or multiple `--project`
 * tsconfigs, e.g. server + cli), extracts `@Module`, `@Component`, `@Interface`, HTTP routes,
 * CLI commands, and slot contributions directly from the TypeScript AST, and writes a
 * self-contained `<out>/` directory (`plugin-index.json`, `index.md`, and per-symbol `.md`
 * detail pages) that ships inside the plugin package and is collected at runtime by
 * `DocsModule` / `PluginLibraryModule.docs`.
 */
import fs from "node:fs";
import path from "node:path";
import { parse as parseComment } from "comment-parser";
import type ts from "typescript";
import { loadTypeScript, readInterfaceProject } from "../gen-ifaces/project.js";
import type { Ts } from "../gen-ifaces/types.js";

export interface GenDocsOptions {
  readonly projects: string[];
  readonly outDir: string;
  readonly sourceRoots: string[];
  readonly checkOnly: boolean;
}

export interface PluginDocsModuleSummary {
  name: string;
  pkg: string;
  area: "plugin";
  summary: string;
  relPath: string;
}

export interface PluginDocsIfaceSummary {
  name: string;
  pkg: string;
  area: "plugin";
  memberCount: number;
  summary: string;
  relPath: string;
}

export interface PluginDocsHttpSummary {
  cls: string;
  pkg: string;
  prefixes: string[];
  endpointCount: number;
  summary: string;
  relPath: string;
}

export interface PluginDocsCliSummary {
  name: string;
  pkg: string;
  subcommandCount: number;
  brief: string;
  relPath: string;
}

export interface PluginDocsSlotContributor {
  name: string;
  pkg: string;
  relPath: string;
  count: number;
}

export interface PluginDocsWorkbenchSummary {
  name: string;
  pkg: string;
  title: string;
  version: string;
  appCenter: boolean;
  tabCount: number;
  summary: string;
  relPath: string;
}

export interface PluginDocsSystemAppSummary {
  key: string;
  title: string;
  path: string;
  order: number;
  admin: boolean;
  pkg: string;
  moduleName: string;
  relPath: string;
  summary: string;
}

export interface PluginDocsSessionWorkbenchSummary {
  kind: string;
  title: string;
  order: number;
  appCenterDirectory: boolean;
  pkg: string;
  moduleName: string;
  relPath: string;
  summary: string;
}

export interface PluginDocsIndex {
  version: 1;
  pkg: string;
  slug: string;
  componentCount: number;
  modules: PluginDocsModuleSummary[];
  ifaces: PluginDocsIfaceSummary[];
  http: PluginDocsHttpSummary[];
  cli: PluginDocsCliSummary[];
  workbenches: PluginDocsWorkbenchSummary[];
  systemApps: PluginDocsSystemAppSummary[];
  sessionWorkbenches: PluginDocsSessionWorkbenchSummary[];
  slotContribs: Record<string, PluginDocsSlotContributor[]>;
}

interface ParsedJsDoc {
  summary: string;
  markdown: string;
}

interface ExtractedMember {
  name: string;
  kind: "method" | "property";
  sig: string;
  summary: string;
}

interface ExtractedNode {
  kind: "module" | "component";
  name: string;
  slug: string;
  file: string;
  line: number;
  doc: ParsedJsDoc;
  uses: Array<{ field: string; type: string; from: string | null }>;
  provides: Array<{ field: string; type: string }>;
  binds: Array<{ field: string; id: string; type: string }>;
  exports: string[];
  contributes: Record<string, unknown>;
  methods: ExtractedMember[];
  rawDecl: string;
}

interface ExtractedIface {
  name: string;
  slug: string;
  file: string;
  line: number;
  doc: ParsedJsDoc;
  members: ExtractedMember[];
  rawDecl: string;
}

interface ExtractedHttp {
  cls: string;
  slug: string;
  file: string;
  line: number;
  doc: ParsedJsDoc;
  entries: Array<{
    id: string;
    prefix: string;
    auth: string;
    order: string | number;
    origin: string;
  }>;
  endpoints: Array<{
    method: string;
    path: string;
    auth?: string;
    file?: string;
    line: number;
    mountPrefix?: string;
  }>;
}

interface ExtractedCli {
  name: string;
  slug: string;
  slot: string;
  file: string;
  line: number;
  brief: string;
  doc: ParsedJsDoc;
  subcommands: string[];
  options: Array<{ flag: string; desc: string; required?: boolean }>;
}

interface ExtractedWorkbenchTab {
  id: string;
  key: string;
  title: string;
  renderer: string;
}

interface ExtractedWorkbenchModule {
  name: string;
  requires: string[];
  provides: string[];
  contributes: string[];
}

interface ExtractedWorkbench {
  name: string;
  slug: string;
  relDir: string;
  packageName: string;
  title: string;
  version: string;
  appCenter: boolean;
  onboarding: boolean;
  doc: ParsedJsDoc;
  tabs: ExtractedWorkbenchTab[];
  modules: ExtractedWorkbenchModule[];
  routes: Array<{ method: string; path: string }>;
}

const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "ALL", "HEAD", "OPTIONS"]);
const CLI_SLOTS = [
  "CliCommandsModule.commands",
  "ShippedCommandsModule.commands",
  "PluginCliCommandsProvider.commands",
];
const WINDOWS_RESERVED = new Set([
  "con",
  "prn",
  "aux",
  "nul",
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`),
]);

function slugOf(text: string): string {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function pluginSlugOf(pkgName: string): string {
  const stripped = pkgName.startsWith("@penguinharness/")
    ? pkgName.slice("@penguinharness/".length)
    : pkgName.replace(/^@/, "").replaceAll("/", "-");
  let slug = slugOf(stripped) || "plugin";
  if (WINDOWS_RESERVED.has(slug.split(".")[0]?.toLowerCase() ?? "")) slug = `_${slug}`;
  return slug;
}

function escCell(raw: string): string {
  return raw
    .replace(/\r?\n+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function shortSummary(raw: string, max = 140): string {
  const clean = escCell(raw);
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

function mdTable(headers: string[], rows: string[][]): string {
  if (rows.length === 0) return "";
  return [
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");
}

function mergeHonoPath(prefix: string | undefined, epPath: string): string {
  const normEp = epPath.startsWith("/") ? epPath : `/${epPath}`;
  if (!prefix || prefix === "/") return normEp;
  const normPrefix = prefix.startsWith("/") ? prefix : `/${prefix}`;
  const endsWithSlash = normPrefix.endsWith("/");
  const cleanPrefix = endsWithSlash ? normPrefix.slice(0, -1) : normPrefix;
  if (epPath === "/") return endsWithSlash ? `${cleanPrefix}/` : cleanPrefix;
  if (epPath === "*") return `${cleanPrefix}/*`;
  return `${cleanPrefix}${normEp}`;
}

function parseJsDocComment(raw: string): ParsedJsDoc {
  const blocks = parseComment(raw, { spacing: "preserve" });
  const desc = blocks
    .map((b) => b.description.trim())
    .filter(Boolean)
    .join("\n\n");
  const firstPara =
    desc
      .split(/\n\s*\n/)[0]
      ?.replace(/\s+/g, " ")
      .trim() ?? "";
  return { summary: firstPara, markdown: desc };
}

function extractJsDoc(tsMod: Ts, node: ts.Node, sf: ts.SourceFile): ParsedJsDoc {
  const ranges = tsMod.getLeadingCommentRanges(sf.text, node.pos);
  if (!ranges) return { summary: "", markdown: "" };
  const parts: ParsedJsDoc[] = [];
  for (const r of ranges) {
    const txt = sf.text.slice(r.pos, r.end);
    if (txt.startsWith("/**")) parts.push(parseJsDocComment(txt));
  }
  const markdown = parts
    .map((p) => p.markdown)
    .filter(Boolean)
    .join("\n\n");
  const summary = parts.find((p) => p.summary)?.summary ?? "";
  return { summary, markdown };
}

function extractFileTopJsDoc(tsMod: Ts, sf: ts.SourceFile): ParsedJsDoc {
  const ranges = tsMod.getLeadingCommentRanges(sf.text, 0);
  if (!ranges) return { summary: "", markdown: "" };
  for (const r of ranges) {
    const txt = sf.text.slice(r.pos, r.end);
    if (txt.startsWith("/**")) return parseJsDocComment(txt);
  }
  return { summary: "", markdown: "" };
}

function lineOf(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

function getDecorators(tsMod: Ts, node: ts.Node): readonly ts.Decorator[] {
  return tsMod.canHaveDecorators(node) ? (tsMod.getDecorators(node) ?? []) : [];
}

function decName(tsMod: Ts, dec: ts.Decorator): string {
  const expr = tsMod.isCallExpression(dec.expression) ? dec.expression.expression : dec.expression;
  if (tsMod.isIdentifier(expr)) return expr.text;
  if (tsMod.isPropertyAccessExpression(expr)) return expr.name.text;
  return "";
}

function evalSimple(tsMod: Ts, expr: ts.Expression, checker: ts.TypeChecker, depth = 0): unknown {
  if (depth > 8) return undefined;
  if (
    tsMod.isParenthesizedExpression(expr) ||
    tsMod.isAsExpression(expr) ||
    tsMod.isSatisfiesExpression(expr)
  ) {
    return evalSimple(tsMod, expr.expression, checker, depth + 1);
  }
  if (tsMod.isStringLiteral(expr) || tsMod.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
  if (tsMod.isNumericLiteral(expr)) return Number(expr.text);
  if (expr.kind === tsMod.SyntaxKind.TrueKeyword) return true;
  if (expr.kind === tsMod.SyntaxKind.FalseKeyword) return false;
  if (expr.kind === tsMod.SyntaxKind.NullKeyword) return null;
  if (tsMod.isPrefixUnaryExpression(expr) && expr.operator === tsMod.SyntaxKind.MinusToken) {
    const v = evalSimple(tsMod, expr.operand, checker, depth + 1);
    return typeof v === "number" ? -v : undefined;
  }
  if (tsMod.isArrayLiteralExpression(expr)) {
    const out: unknown[] = [];
    for (const el of expr.elements) {
      if (tsMod.isSpreadElement(el)) {
        const v = evalSimple(tsMod, el.expression, checker, depth + 1);
        if (Array.isArray(v)) out.push(...v);
      } else {
        out.push(evalSimple(tsMod, el, checker, depth + 1));
      }
    }
    return out;
  }
  if (tsMod.isObjectLiteralExpression(expr)) {
    const out: Record<string, unknown> = {};
    for (const p of expr.properties) {
      if (tsMod.isPropertyAssignment(p)) {
        const k =
          tsMod.isIdentifier(p.name) ||
          tsMod.isStringLiteral(p.name) ||
          tsMod.isNumericLiteral(p.name)
            ? p.name.text
            : undefined;
        if (k !== undefined) out[k] = evalSimple(tsMod, p.initializer, checker, depth + 1);
      } else if (tsMod.isShorthandPropertyAssignment(p)) {
        out[p.name.text] = evalSimple(tsMod, p.name, checker, depth + 1);
      } else if (tsMod.isSpreadAssignment(p)) {
        const v = evalSimple(tsMod, p.expression, checker, depth + 1);
        if (v && typeof v === "object" && !Array.isArray(v)) Object.assign(out, v);
      }
    }
    return out;
  }
  if (tsMod.isIdentifier(expr)) {
    const sym = checker.getSymbolAtLocation(expr);
    const resolved =
      sym && sym.flags & tsMod.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
    const decl = resolved?.valueDeclaration ?? resolved?.declarations?.[0];
    if (decl && tsMod.isVariableDeclaration(decl) && decl.initializer) {
      return evalSimple(tsMod, decl.initializer, checker, depth + 1);
    }
    return expr.text;
  }
  return undefined;
}

function resolveIdentDecl(
  tsMod: Ts,
  ident: ts.Identifier,
  checker: ts.TypeChecker,
): ts.Declaration | null {
  const sym = checker.getSymbolAtLocation(ident);
  if (!sym) return null;
  const resolved = sym.flags & tsMod.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
  return resolved.valueDeclaration ?? resolved.declarations?.[0] ?? null;
}

function extractEndpoints(
  tsMod: Ts,
  root: ts.Node,
  sf: ts.SourceFile,
  checker: ts.TypeChecker,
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
        const mv = evalSimple(tsMod, node.arguments[0]!, checker);
        const pv = evalSimple(tsMod, node.arguments[1]!, checker);
        const methods = Array.isArray(mv)
          ? mv.filter((x): x is string => typeof x === "string")
          : typeof mv === "string"
            ? [mv]
            : [];
        if (typeof pv === "string")
          for (const meth of methods) record(meth.toUpperCase(), pv, line);
      } else if (HTTP_METHODS.has(m) && node.arguments.length >= 2) {
        const first = node.arguments[0]!;
        if (tsMod.isStringLiteral(first) || tsMod.isNoSubstitutionTemplateLiteral(first)) {
          record(m, first.text, line);
        }
      }
    }
    tsMod.forEachChild(node, visit);
  };
  visit(root);
  return eps;
}

function extractCliDetails(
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

  const pushSub = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    const full =
      prefix && clean !== prefix && !clean.startsWith(`${prefix} `) ? `${prefix} ${clean}` : clean;
    if (!subcommands.includes(full)) subcommands.push(full);
  };

  const visit = (node: ts.Node) => {
    if (tsMod.isCallExpression(node)) {
      if (tsMod.isPropertyAccessExpression(node.expression)) {
        // Visit receiver chain first so chained `.command().option()` calls record in source order.
        visit(node.expression.expression);
        for (const a of node.arguments) visit(a);
        const name = node.expression.name.text;
        const a0 = node.arguments[0];
        const a1 = node.arguments[1];
        if (
          name === "command" &&
          a0 &&
          (tsMod.isStringLiteral(a0) || tsMod.isNoSubstitutionTemplateLiteral(a0))
        ) {
          pushSub(a0.text);
        } else if (
          (name === "option" || name === "requiredOption") &&
          a0 &&
          (tsMod.isStringLiteral(a0) || tsMod.isNoSubstitutionTemplateLiteral(a0))
        ) {
          const desc =
            a1 && (tsMod.isStringLiteral(a1) || tsMod.isNoSubstitutionTemplateLiteral(a1))
              ? a1.text
              : "";
          if (!seenOpts.has(a0.text)) {
            seenOpts.add(a0.text);
            options.push({
              flag: a0.text,
              desc,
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

function extractWorkbenchRoutes(
  tsMod: Ts,
  sf: ts.SourceFile,
): Array<{ method: string; path: string }> {
  const routes: Array<{ method: string; path: string }> = [];
  const seen = new Set<string>();
  const add = (method: string, routePath: string) => {
    const m = method.toUpperCase();
    if (!HTTP_METHODS.has(m) || !routePath.startsWith("/")) return;
    const k = `${m} ${routePath}`;
    if (!seen.has(k)) {
      seen.add(k);
      routes.push({ method: m, path: routePath });
    }
  };
  const strLit = (n: ts.Expression): string | null =>
    tsMod.isStringLiteral(n) || tsMod.isNoSubstitutionTemplateLiteral(n) ? n.text : null;
  const isMethodExpr = (n: ts.Expression): boolean =>
    (tsMod.isIdentifier(n) && n.text === "method") ||
    (tsMod.isPropertyAccessExpression(n) && n.name.text === "method");
  const isPathExpr = (n: ts.Expression): boolean =>
    (tsMod.isIdentifier(n) && (n.text === "route" || n.text === "pathname")) ||
    (tsMod.isPropertyAccessExpression(n) && n.name.text === "path");

  const collectEq = (expr: ts.Expression, methods: string[], paths: string[]): void => {
    if (tsMod.isParenthesizedExpression(expr)) {
      collectEq(expr.expression, methods, paths);
      return;
    }
    if (tsMod.isBinaryExpression(expr)) {
      const op = expr.operatorToken.kind;
      if (op === tsMod.SyntaxKind.AmpersandAmpersandToken || op === tsMod.SyntaxKind.BarBarToken) {
        collectEq(expr.left, methods, paths);
        collectEq(expr.right, methods, paths);
        return;
      }
      if (
        op === tsMod.SyntaxKind.EqualsEqualsEqualsToken ||
        op === tsMod.SyntaxKind.EqualsEqualsToken
      ) {
        const lStr = strLit(expr.left);
        const rStr = strLit(expr.right);
        if (isMethodExpr(expr.left) && rStr) methods.push(rStr);
        else if (isMethodExpr(expr.right) && lStr) methods.push(lStr);
        else if (isPathExpr(expr.left) && rStr) paths.push(rStr);
        else if (isPathExpr(expr.right) && lStr) paths.push(lStr);
      }
    }
  };

  const visit = (node: ts.Node) => {
    if (tsMod.isIfStatement(node)) {
      const methods: string[] = [];
      const paths: string[] = [];
      collectEq(node.expression, methods, paths);
      for (const m of methods) {
        for (const p of paths) add(m, p);
      }
    }
    tsMod.forEachChild(node, visit);
  };
  visit(sf);
  return routes;
}

function extractWorkbenches(
  tsMod: Ts,
  pkgRoot: string,
  components: readonly ExtractedNode[],
  card: Record<string, unknown> | undefined,
  allocSlug: (raw: string) => string,
): ExtractedWorkbench[] {
  const out: ExtractedWorkbench[] = [];
  const seen = new Set<string>();
  const onboardingName = typeof card?.onboarding === "string" ? card.onboarding : "";

  for (const comp of components) {
    const rawList = comp.contributes["PluginLibraryModule.workbenches"];
    if (!Array.isArray(rawList)) continue;
    for (const raw of rawList) {
      const entry = (raw ?? {}) as Record<string, unknown>;
      const name = typeof entry.name === "string" ? entry.name.trim() : "";
      const relDir =
        typeof entry.path === "string" ? entry.path.replace(/\\/g, "/").replace(/\/+$/, "") : "";
      if (!name || !relDir || seen.has(name)) continue;
      seen.add(name);

      const absDir = path.join(pkgRoot, ...relDir.split("/"));
      const wbPkgPath = path.join(absDir, "package.json");
      let wbPkg: Record<string, unknown> = {};
      if (fs.existsSync(wbPkgPath)) {
        try {
          wbPkg = JSON.parse(fs.readFileSync(wbPkgPath, "utf8")) as Record<string, unknown>;
        } catch {
          wbPkg = {};
        }
      }
      const penguin =
        wbPkg.penguin && typeof wbPkg.penguin === "object"
          ? (wbPkg.penguin as Record<string, unknown>)
          : {};
      const appCenterObj =
        penguin.appCenter && typeof penguin.appCenter === "object"
          ? (penguin.appCenter as Record<string, unknown>)
          : {};
      const version =
        typeof penguin.version === "string"
          ? penguin.version
          : typeof wbPkg.version === "string"
            ? wbPkg.version
            : "";
      const appCenter = appCenterObj.show === true;
      const packageName = typeof wbPkg.name === "string" ? wbPkg.name : name;

      const tabs: ExtractedWorkbenchTab[] = [];
      const wbModules: ExtractedWorkbenchModule[] = [];
      const rawMods = Array.isArray(penguin.modules) ? penguin.modules : [];
      for (const rm of rawMods) {
        if (!rm || typeof rm !== "object") continue;
        const m = rm as Record<string, unknown>;
        const mName = typeof m.name === "string" ? m.name : "Workbench";
        const reqs =
          m.requires && typeof m.requires === "object"
            ? Object.entries(m.requires as Record<string, unknown>).map(([k, v]) => {
                const iface =
                  v && typeof v === "object" && typeof (v as { iface?: unknown }).iface === "string"
                    ? (v as { iface: string }).iface
                    : "";
                return iface ? `${k}: ${iface}` : k;
              })
            : [];
        const provs =
          m.provides && typeof m.provides === "object"
            ? Object.entries(m.provides as Record<string, unknown>).map(([k, v]) =>
                typeof v === "string" ? `${k}: ${v}` : k,
              )
            : [];
        const contribObj =
          m.contributes && typeof m.contributes === "object"
            ? (m.contributes as Record<string, unknown>)
            : {};
        wbModules.push({
          name: mName,
          requires: reqs,
          provides: provs,
          contributes: Object.keys(contribObj),
        });
        const sessionTabs = Array.isArray(contribObj["WebModule.sessionTabs"])
          ? (contribObj["WebModule.sessionTabs"] as Array<Record<string, unknown>>)
          : [];
        for (const t of sessionTabs) {
          const rendererObj =
            t.renderer && typeof t.renderer === "object"
              ? (t.renderer as Record<string, unknown>)
              : {};
          const iframeSrc =
            rendererObj.iframe &&
            typeof rendererObj.iframe === "object" &&
            typeof (rendererObj.iframe as { src?: unknown }).src === "string"
              ? `iframe: ${(rendererObj.iframe as { src: string }).src}`
              : Object.keys(rendererObj).join(", ") || "—";
          tabs.push({
            id: typeof t.id === "string" ? t.id : "",
            key: typeof t.key === "string" ? t.key : "",
            title: typeof t.title === "string" ? t.title : name,
            renderer: iframeSrc,
          });
        }
      }

      const title =
        (typeof appCenterObj.title === "string" && appCenterObj.title.trim()) ||
        tabs[0]?.title ||
        name;

      let doc: ParsedJsDoc = { summary: "", markdown: "" };
      let routes: Array<{ method: string; path: string }> = [];
      for (const entryRel of ["index.ts", "src/index.ts", "index.js"]) {
        const entryFile = path.join(absDir, ...entryRel.split("/"));
        if (!fs.existsSync(entryFile)) continue;
        try {
          const text = fs.readFileSync(entryFile, "utf8");
          const wbSf = tsMod.createSourceFile(entryFile, text, tsMod.ScriptTarget.Latest, true);
          doc = extractFileTopJsDoc(tsMod, wbSf);
          routes = extractWorkbenchRoutes(tsMod, wbSf);
        } catch {
          // ignore parse failure on workbench entry
        }
        break;
      }

      out.push({
        name,
        slug: allocSlug(name),
        relDir,
        packageName,
        title,
        version,
        appCenter,
        onboarding: onboardingName === name,
        doc,
        tabs,
        modules: wbModules,
        routes,
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function extractMembers(
  tsMod: Ts,
  members: ts.NodeArray<ts.ClassElement>,
  sf: ts.SourceFile,
): ExtractedMember[] {
  const out: ExtractedMember[] = [];
  for (const m of members) {
    if (tsMod.isMethodDeclaration(m) && m.name) {
      const mods = tsMod.canHaveModifiers(m) ? tsMod.getModifiers(m) : undefined;
      if (mods?.some((mod) => mod.kind === tsMod.SyntaxKind.PrivateKeyword)) continue;
      const name = m.name.getText(sf);
      if (name === "setup" || name === "park" || name === "dispose") continue;
      const params = m.parameters.map((p) => p.getText(sf)).join(", ");
      const ret = m.type ? `: ${m.type.getText(sf)}` : "";
      out.push({
        name,
        kind: "method",
        sig: `${name}(${params})${ret}`,
        summary: extractJsDoc(tsMod, m, sf).summary,
      });
    } else if (tsMod.isPropertyDeclaration(m) && m.name && getDecorators(tsMod, m).length === 0) {
      const mods = tsMod.canHaveModifiers(m) ? tsMod.getModifiers(m) : undefined;
      if (mods?.some((mod) => mod.kind === tsMod.SyntaxKind.PrivateKeyword)) continue;
      const name = m.name.getText(sf);
      const type = m.type ? m.type.getText(sf) : "unknown";
      out.push({
        name,
        kind: "property",
        sig: `${name}: ${type}`,
        summary: extractJsDoc(tsMod, m, sf).summary,
      });
    }
  }
  return out;
}

function renderNodeMd(node: ExtractedNode, pkg: string): string {
  const lines = [
    `# ${node.name}`,
    "",
    `**Kind:** ${node.kind === "module" ? "Module" : "Component"} · **Package:** \`${pkg}\` · **Source:** \`${node.file}:${node.line}\``,
    "",
  ];
  if (node.doc.markdown) lines.push(node.doc.markdown, "");
  if (node.uses.length > 0) {
    lines.push(
      "## Dependencies (`@Use`)",
      "",
      mdTable(
        ["Field", "Interface / Type", "From"],
        node.uses.map((u) => [
          `\`${escCell(u.field)}\``,
          `\`${escCell(u.type)}\``,
          u.from ? `\`${escCell(u.from)}\`` : "—",
        ]),
      ),
      "",
    );
  }
  if (node.provides.length > 0) {
    lines.push(
      "## Provides (`@Provide`)",
      "",
      mdTable(
        ["Field", "Interface / Type"],
        node.provides.map((p) => [`\`${escCell(p.field)}\``, `\`${escCell(p.type)}\``]),
      ),
      "",
    );
  }
  if (node.binds.length > 0) {
    lines.push(
      "## Bindings (`@Bind`)",
      "",
      mdTable(
        ["Field", "Slot Contribution ID", "Type"],
        node.binds.map((b) => [
          `\`${escCell(b.field)}\``,
          `\`${escCell(b.id)}\``,
          `\`${escCell(b.type)}\``,
        ]),
      ),
      "",
    );
  }
  const slotKeys = Object.keys(node.contributes);
  if (slotKeys.length > 0) {
    lines.push(
      "## Contributes",
      "",
      `Target slots: ${slotKeys.map((sk) => `[\`${sk}\`](../../../contributions.md#${slugOf(sk)})`).join(" · ")}`,
      "",
      "```json",
      JSON.stringify(node.contributes, null, 2),
      "```",
      "",
    );
  }
  if (node.methods.length > 0) {
    lines.push(
      "## Members",
      "",
      mdTable(
        ["Name", "Kind", "Signature", "Summary"],
        node.methods.map((m) => [
          `\`${escCell(m.name)}\``,
          m.kind,
          `\`${escCell(m.sig)}\``,
          shortSummary(m.summary),
        ]),
      ),
      "",
    );
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

export function parseGenDocsArgs(argv: readonly string[]): GenDocsOptions {
  const projects: string[] = [];
  const sourceRoots: string[] = [];
  let outDir: string | null = null;
  let checkOnly = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--project" || a === "-p") {
      const v = argv[++i];
      if (!v) throw new Error(`gen-docs: missing value for ${a}`);
      projects.push(path.resolve(v));
    } else if (a === "--sources") {
      const v = argv[++i];
      if (!v) throw new Error("gen-docs: missing value for --sources");
      sourceRoots.push(path.resolve(v));
    } else if (a === "--out" || a === "-o") {
      const v = argv[++i];
      if (!v) throw new Error(`gen-docs: missing value for ${a}`);
      outDir = path.resolve(v);
    } else if (a === "--check") {
      checkOnly = true;
    } else {
      throw new Error(`gen-docs: unknown argument '${a}'`);
    }
  }
  if (projects.length === 0) {
    const fallback = path.resolve("tsconfig.json");
    if (fs.existsSync(fallback)) projects.push(fallback);
  }
  if (projects.length === 0 || !outDir) {
    throw new Error(
      "usage: penguin-gen-docs --project <tsconfig> [--project ...] [--sources <dir>] --out <docs-dir> [--check]",
    );
  }
  return { projects, outDir, sourceRoots, checkOnly };
}

/** Generate `<outDir>/` Markdown reference docs + `plugin-index.json` for a single plugin package. */
export function runGenDocs(argv: readonly string[] = process.argv.slice(2)): {
  outDir: string;
  pkg: string;
  fileCount: number;
  changed: boolean;
} {
  const options = parseGenDocsArgs(argv);
  const tsMod = loadTypeScript();
  const pkgRoot = path.dirname(options.projects[0]!);
  const pkgJsonPath = path.join(pkgRoot, "package.json");
  const pkgJson = fs.existsSync(pkgJsonPath)
    ? (JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")) as { name?: string; description?: string })
    : {};
  const pkg = pkgJson.name ?? path.basename(pkgRoot);
  const pkgDesc = (pkgJson.description ?? "").trim();
  const pSlug = pluginSlugOf(pkg);

  const effectiveRoots =
    options.sourceRoots.length > 0
      ? options.sourceRoots
      : [path.join(pkgRoot, "src")].filter((d) => fs.existsSync(d));

  const isOwnedFile = (fileName: string): boolean => {
    const abs = path.resolve(fileName);
    if (abs.includes(`${path.sep}node_modules${path.sep}`)) return false;
    if (effectiveRoots.length === 0) return abs.startsWith(pkgRoot + path.sep);
    return effectiveRoots.some((r) => abs === r || abs.startsWith(r + path.sep));
  };

  const nodesByKey = new Map<string, ExtractedNode>();
  const ifacesByKey = new Map<string, ExtractedIface>();
  const httpByKey = new Map<string, ExtractedHttp>();
  const cliByKey = new Map<string, ExtractedCli>();
  const usedSlugs = {
    mod: new Set<string>(),
    comp: new Set<string>(),
    iface: new Set<string>(),
    http: new Set<string>(),
    cli: new Set<string>(),
  };

  const allocSlug = (bucket: Set<string>, raw: string) => {
    let s = slugOf(raw) || "item";
    const base = s;
    for (let i = 2; bucket.has(s); i++) s = `${base}-${i}`;
    bucket.add(s);
    return s;
  };

  for (const proj of options.projects) {
    const parsed = readInterfaceProject(tsMod, [proj]);
    const program = tsMod.createProgram(parsed.rootNames, parsed.options);
    const checker = program.getTypeChecker();

    for (const sf of program.getSourceFiles()) {
      if (sf.isDeclarationFile || !isOwnedFile(sf.fileName)) continue;
      const rel = path.relative(pkgRoot, sf.fileName).split(path.sep).join("/");
      const fileNodes: ExtractedNode[] = [];
      const fileIfaces: ExtractedIface[] = [];
      const classDecls = new Map<string, ts.ClassDeclaration>();

      for (const st of sf.statements) {
        if (!tsMod.isClassDeclaration(st) || !st.name) continue;
        const name = st.name.text;
        const decs = getDecorators(tsMod, st);
        const names = decs.map((d) => decName(tsMod, d));
        const isModule = names.includes("Module");
        const isComp = names.includes("Component");
        const isIface = names.includes("Interface");

        if (isModule || isComp) {
          const key = `${rel}#${name}`;
          if (nodesByKey.has(key)) continue;
          classDecls.set(key, st);
          const dec = decs.find((d) => decName(tsMod, d) === (isModule ? "Module" : "Component"));
          const rawMeta =
            dec && tsMod.isCallExpression(dec.expression) && dec.expression.arguments[0]
              ? evalSimple(tsMod, dec.expression.arguments[0], checker)
              : {};
          const meta = (rawMeta && typeof rawMeta === "object" ? rawMeta : {}) as Record<
            string,
            unknown
          >;
          const uses: ExtractedNode["uses"] = [];
          const provides: ExtractedNode["provides"] = [];
          const binds: ExtractedNode["binds"] = [];
          for (const m of st.members) {
            if (!tsMod.isPropertyDeclaration(m) || !m.name) continue;
            const field = m.name.getText(sf);
            const type = m.type ? m.type.getText(sf).replace(/\s+/g, " ").trim() : "unknown";
            for (const md of getDecorators(tsMod, m)) {
              const dn = decName(tsMod, md);
              const arg0 =
                tsMod.isCallExpression(md.expression) && md.expression.arguments[0]
                  ? evalSimple(tsMod, md.expression.arguments[0], checker)
                  : undefined;
              if (dn === "Use")
                uses.push({ field, type, from: typeof arg0 === "string" ? arg0 : null });
              else if (dn === "Provide") provides.push({ field, type });
              else if (dn === "Bind") binds.push({ field, id: String(arg0 ?? ""), type });
            }
          }
          const baseSlugName =
            isModule && name.endsWith("Module") ? name.slice(0, -6) || name : name;
          const slugCandidate =
            rel.includes("/web/") && !baseSlugName.toLowerCase().endsWith("web")
              ? `${baseSlugName}-web`
              : baseSlugName;
          const rec: ExtractedNode = {
            kind: isModule ? "module" : "component",
            name,
            slug: allocSlug(isModule ? usedSlugs.mod : usedSlugs.comp, slugCandidate),
            file: rel,
            line: lineOf(sf, st.getStart(sf)),
            doc: extractJsDoc(tsMod, st, sf),
            uses,
            provides,
            binds,
            exports: Array.isArray(meta.exports)
              ? meta.exports.filter((x): x is string => typeof x === "string")
              : [],
            contributes:
              meta.contributes &&
              typeof meta.contributes === "object" &&
              !Array.isArray(meta.contributes)
                ? (meta.contributes as Record<string, unknown>)
                : {},
            methods: extractMembers(tsMod, st.members, sf).filter((m) => m.kind === "method"),
            rawDecl: "",
          };
          nodesByKey.set(key, rec);
          fileNodes.push(rec);
        }

        if (isIface) {
          const key = `${rel}#${name}`;
          if (ifacesByKey.has(key)) continue;
          const rec: ExtractedIface = {
            name,
            slug: allocSlug(usedSlugs.iface, name),
            file: rel,
            line: lineOf(sf, st.getStart(sf)),
            doc: extractJsDoc(tsMod, st, sf),
            members: extractMembers(tsMod, st.members, sf),
            rawDecl: "",
          };
          ifacesByKey.set(key, rec);
          fileIfaces.push(rec);
        }
      }

      const topDoc = extractFileTopJsDoc(tsMod, sf);
      if (topDoc.summary) {
        if (fileNodes.length === 1 && !fileNodes[0]!.doc.summary) fileNodes[0]!.doc = topDoc;
        else if (fileNodes.length === 0 && fileIfaces.length === 1 && !fileIfaces[0]!.doc.summary) {
          fileIfaces[0]!.doc = topDoc;
        }
      }

      // HTTP & CLI extraction for owned nodes in this file
      for (const node of fileNodes) {
        const clsDecl = classDecls.get(`${node.file}#${node.name}`);
        const httpRaw = node.contributes["HttpModule.routes"];
        if (Array.isArray(httpRaw) && httpRaw.length > 0 && !httpByKey.has(node.name)) {
          const entries = httpRaw.map((raw) => {
            const e = (raw ?? {}) as Record<string, unknown>;
            return {
              id: String(e.id ?? ""),
              prefix: String(e.prefix ?? ""),
              auth: String(e.auth ?? ""),
              order: typeof e.order === "number" || typeof e.order === "string" ? e.order : "",
              origin: e.origin ? String(e.origin) : "",
            };
          });
          const endpoints: ExtractedHttp["endpoints"] = [];
          const seen = new Set<string>();
          const pushEps = (
            list: Array<{ method: string; path: string; line: number }>,
            mountPrefix?: string,
            auth?: string,
            file?: string,
          ) => {
            for (const ep of list) {
              const k = `${mountPrefix ?? ""} ${ep.method} ${ep.path}`;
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
          if (clsDecl) {
            const boundFields = new Set(node.binds.map((b) => b.field));
            const visitedTargets = new Set<ts.Declaration>();
            const findTargets = (n: ts.Node) => {
              if (
                tsMod.isBinaryExpression(n) &&
                n.operatorToken.kind === tsMod.SyntaxKind.EqualsToken &&
                tsMod.isPropertyAccessExpression(n.left) &&
                n.left.expression.kind === tsMod.SyntaxKind.ThisKeyword &&
                boundFields.has(n.left.name.text)
              ) {
                const rhs = tsMod.isCallExpression(n.right) ? n.right.expression : n.right;
                if (tsMod.isIdentifier(rhs)) {
                  const d = resolveIdentDecl(tsMod, rhs, checker);
                  if (d) visitedTargets.add(d);
                }
              }
              tsMod.forEachChild(n, findTargets);
            };
            findTargets(clsDecl);
            const firstPrefix = entries[0]?.prefix;
            const firstAuth = entries[0]?.auth;
            for (const d of visitedTargets) {
              const dSf = d.getSourceFile();
              pushEps(
                extractEndpoints(tsMod, d, dSf, checker),
                firstPrefix,
                firstAuth,
                path.relative(pkgRoot, dSf.fileName).split(path.sep).join("/"),
              );
            }
            if (endpoints.length === 0)
              pushEps(extractEndpoints(tsMod, clsDecl, sf, checker), firstPrefix, firstAuth);
            if (endpoints.length === 0 && fileNodes.length === 1)
              pushEps(extractEndpoints(tsMod, sf, sf, checker), firstPrefix, firstAuth);
          }
          httpByKey.set(node.name, {
            cls: node.name,
            slug: allocSlug(usedSlugs.http, node.name),
            file: node.file,
            line: node.line,
            doc: node.doc,
            entries,
            endpoints,
          });
        }

        for (const slot of CLI_SLOTS) {
          const rawCli = node.contributes[slot];
          if (!Array.isArray(rawCli)) continue;
          for (const raw of rawCli) {
            const e = (raw ?? {}) as Record<string, unknown>;
            const cmdName = String(e.key ?? e.name ?? node.name);
            if (cliByKey.has(cmdName)) continue;
            const sum = e.summary as { en?: string } | string | undefined;
            const brief = typeof sum === "string" ? sum : (sum?.en ?? node.doc.summary);
            const details = clsDecl
              ? extractCliDetails(tsMod, clsDecl, checker, cmdName.split(".").filter(Boolean))
              : { subcommands: [], options: [] };
            cliByKey.set(cmdName, {
              name: cmdName,
              slug: allocSlug(usedSlugs.cli, cmdName),
              slot,
              file: node.file,
              line: node.line,
              brief,
              doc: node.doc,
              ...details,
            });
          }
        }
      }
    }
  }

  const allNodes = [...nodesByKey.values()];
  const modules = allNodes
    .filter((n) => n.kind === "module")
    .sort((a, b) => a.name.localeCompare(b.name));
  const components = allNodes
    .filter((n) => n.kind === "component")
    .sort((a, b) => a.name.localeCompare(b.name));
  const ifaces = [...ifacesByKey.values()].sort((a, b) => a.name.localeCompare(b.name));
  const http = [...httpByKey.values()].sort((a, b) => a.cls.localeCompare(b.cls));
  const cli = [...cliByKey.values()].sort((a, b) => a.name.localeCompare(b.name));

  const slotContribs: Record<string, PluginDocsSlotContributor[]> = {};
  for (const n of allNodes) {
    const relPath = `plugins/${pSlug}/${n.kind === "module" ? "modules" : "components"}/${n.slug}.md`;
    for (const [sk, raw] of Object.entries(n.contributes)) {
      const count = Array.isArray(raw) ? raw.length : 1;
      (slotContribs[sk] ??= []).push({ name: n.name, pkg, relPath, count });
    }
  }

  const emitted = new Map<string, string>();
  for (const m of modules) emitted.set(`modules/${m.slug}.md`, renderNodeMd(m, pkg));
  for (const c of components) emitted.set(`components/${c.slug}.md`, renderNodeMd(c, pkg));
  for (const it of ifaces) {
    const lines = [
      `# ${it.name}`,
      "",
      `**Kind:** \`@Interface\` · **Package:** \`${pkg}\` · **Source:** \`${it.file}:${it.line}\``,
      "",
      ...(it.doc.markdown ? [it.doc.markdown, ""] : []),
      ...(it.members.length > 0
        ? [
            "## Members",
            "",
            mdTable(
              ["Name", "Kind", "Signature", "Summary"],
              it.members.map((m) => [
                `\`${escCell(m.name)}\``,
                m.kind,
                `\`${escCell(m.sig)}\``,
                shortSummary(m.summary),
              ]),
            ),
            "",
          ]
        : []),
    ];
    emitted.set(`interfaces/${it.slug}.md`, `${lines.join("\n").trimEnd()}\n`);
  }
  for (const g of http) {
    const lines = [
      `# ${g.cls} (HTTP API)`,
      "",
      `**Package:** \`${pkg}\` · **Source:** \`${g.file}:${g.line}\``,
      "",
      ...(g.doc.markdown ? [g.doc.markdown, ""] : []),
      ...(g.entries.length > 0
        ? [
            "## Mounts (`HttpModule.routes`)",
            "",
            mdTable(
              ["ID", "Prefix", "Auth", "Order", "Origin"],
              g.entries.map((e) => [
                `\`${escCell(e.id)}\``,
                `\`${escCell(e.prefix || "/")}\``,
                `\`${escCell(e.auth || "—")}\``,
                escCell(String(e.order ?? "—")),
                e.origin ? `\`${escCell(e.origin)}\`` : "—",
              ]),
            ),
            "",
          ]
        : []),
      ...(g.endpoints.length > 0
        ? [
            "## Endpoints",
            "",
            mdTable(
              ["Method", "Path", "Auth", "Source"],
              g.endpoints.map((ep) => [
                `\`${escCell(ep.method)}\``,
                `\`${escCell(mergeHonoPath(ep.mountPrefix, ep.path))}\``,
                ep.auth ? `\`${escCell(ep.auth)}\`` : "—",
                `\`${escCell(`${ep.file ?? g.file}:${ep.line}`)}\``,
              ]),
            ),
            "",
          ]
        : []),
    ];
    emitted.set(`apis/http/${g.slug}.md`, `${lines.join("\n").trimEnd()}\n`);
  }
  for (const c of cli) {
    const cmdDisplay = c.name.split(".").join(" ");
    const hasOptDesc = c.options.some((o) => o.desc.trim().length > 0);
    const lines = [
      `# \`penguin ${cmdDisplay}\``,
      "",
      `**Package:** \`${pkg}\` · **Slot:** \`${c.slot}\` · **Source:** \`${c.file}:${c.line}\``,
      "",
      ...(c.brief ? [c.brief, ""] : []),
      ...(c.subcommands.length > 0
        ? ["## Subcommands", "", ...c.subcommands.map((s) => `- \`penguin ${s}\``), ""]
        : []),
      ...(c.options.length > 0
        ? [
            "## Options",
            "",
            mdTable(
              hasOptDesc ? ["Flag", "Required", "Description"] : ["Flag", "Required"],
              c.options.map((o) => [
                `\`${escCell(o.flag)}\``,
                o.required ? "yes" : "no",
                ...(hasOptDesc ? [escCell(o.desc)] : []),
              ]),
            ),
            "",
          ]
        : []),
    ];
    emitted.set(`apis/cli/${c.slug}.md`, `${lines.join("\n").trimEnd()}\n`);
  }

  // Overview index.md
  const cardComp = components.find((c) =>
    Array.isArray(c.contributes["PluginLibraryModule.cards"]),
  );
  const card = (
    (cardComp?.contributes["PluginLibraryModule.cards"] ?? []) as Array<Record<string, unknown>>
  )[0];
  const wbSlugs = new Set<string>();
  const workbenches = extractWorkbenches(tsMod, pkgRoot, components, card, (raw) =>
    allocSlug(wbSlugs, raw),
  );
  for (const wb of workbenches) {
    const meta = [
      `**Plugin:** \`${pkg}\``,
      ...(wb.version ? [`**Version:** \`${wb.version}\``] : []),
      `**Source:** \`${wb.relDir}\``,
      `**App Center:** ${wb.appCenter ? "yes" : "no"}`,
      ...(wb.onboarding ? ["**Onboarding:** yes"] : []),
    ];
    const lines = [
      `# Workbench: ${wb.title} (\`${wb.name}\`)`,
      "",
      meta.join(" · "),
      "",
      ...(wb.doc.markdown ? [wb.doc.markdown, ""] : wb.doc.summary ? [wb.doc.summary, ""] : []),
      ...(wb.tabs.length > 0
        ? [
            "## Session Tabs",
            "",
            mdTable(
              ["ID", "Key", "Title", "Renderer"],
              wb.tabs.map((t) => [
                `\`${escCell(t.id)}\``,
                `\`${escCell(t.key)}\``,
                escCell(t.title),
                `\`${escCell(t.renderer)}\``,
              ]),
            ),
            "",
          ]
        : []),
      ...(wb.modules.length > 0
        ? [
            "## Declared Modules",
            "",
            mdTable(
              ["Module", "Requires", "Provides", "Contributes"],
              wb.modules.map((m) => [
                `\`${escCell(m.name)}\``,
                m.requires.map((r) => `\`${escCell(r)}\``).join(", ") || "—",
                m.provides.map((p) => `\`${escCell(p)}\``).join(", ") || "—",
                m.contributes.map((s) => `\`${escCell(s)}\``).join(", ") || "—",
              ]),
            ),
            "",
          ]
        : []),
      ...(wb.routes.length > 0
        ? [
            "## Handler Routes",
            "",
            mdTable(
              ["Method", "Path"],
              wb.routes.map((r) => [`\`${r.method}\``, `\`${escCell(r.path)}\``]),
            ),
            "",
          ]
        : []),
    ];
    emitted.set(`workbenches/${wb.slug}.md`, `${lines.join("\n").trimEnd()}\n`);
  }

  const overview = [`# Plugin: \`${pkg}\``, ""];
  if (card) {
    const meta = [
      ...(typeof card.title === "string" ? [`**Title:** ${card.title}`] : []),
      ...(typeof card.category === "string" ? [`**Category:** \`${card.category}\``] : []),
    ];
    if (meta.length > 0) overview.push(meta.join(" · "), "");
  }
  const lead =
    pkgDesc || (typeof card?.shortDescription === "string" ? card.shortDescription.trim() : "");
  if (lead) overview.push(lead, "");
  if (workbenches.length > 0) {
    overview.push(
      "## Workbenches",
      "",
      mdTable(
        ["Workbench", "Title", "Version", "App Center", "Tabs", "Summary"],
        workbenches.map((wb) => [
          `[\`${escCell(wb.name)}\`](./workbenches/${wb.slug}.md)`,
          escCell(wb.title),
          wb.version ? `\`${escCell(wb.version)}\`` : "—",
          wb.appCenter ? "yes" : "no",
          String(wb.tabs.length),
          shortSummary(wb.doc.summary),
        ]),
      ),
      "",
    );
  }
  if (modules.length > 0) {
    overview.push(
      "## Modules",
      "",
      mdTable(
        ["Module", "Source", "Summary"],
        modules.map((m) => [
          `[\`${escCell(m.name)}\`](./modules/${m.slug}.md)`,
          `\`${escCell(m.file)}:${m.line}\``,
          shortSummary(m.doc.summary),
        ]),
      ),
      "",
    );
  }
  if (components.length > 0) {
    overview.push(
      "## Components",
      "",
      mdTable(
        ["Component", "Source", "Contributes"],
        components.map((c) => [
          `[\`${escCell(c.name)}\`](./components/${c.slug}.md)`,
          `\`${escCell(c.file)}:${c.line}\``,
          Object.keys(c.contributes)
            .map((k) => `\`${k}\``)
            .join(", ") || "—",
        ]),
      ),
      "",
    );
  }
  if (ifaces.length > 0) {
    overview.push(
      "## Interfaces",
      "",
      mdTable(
        ["Interface", "Members", "Summary"],
        ifaces.map((it) => [
          `[\`${escCell(it.name)}\`](./interfaces/${it.slug}.md)`,
          String(it.members.length),
          shortSummary(it.doc.summary),
        ]),
      ),
      "",
    );
  }
  if (http.length > 0) {
    overview.push(
      "## HTTP APIs",
      "",
      mdTable(
        ["Route Group", "Prefixes", "Endpoints"],
        http.map((g) => [
          `[\`${escCell(g.cls)}\`](./apis/http/${g.slug}.md)`,
          g.entries.map((e) => `\`${e.prefix || "/"}\``).join(", ") || "—",
          String(g.endpoints.length),
        ]),
      ),
      "",
    );
  }
  if (cli.length > 0) {
    overview.push(
      "## CLI Commands",
      "",
      mdTable(
        ["Command", "Summary"],
        cli.map((c) => [
          `[\`penguin ${escCell(c.name)}\`](./apis/cli/${c.slug}.md)`,
          shortSummary(c.brief),
        ]),
      ),
      "",
    );
  }
  const APP_CENTER_DOCK_KINDS = new Set(["terminal", "builtin-browser"]);
  const systemApps: PluginDocsSystemAppSummary[] = [];
  const sessionWorkbenches: PluginDocsSessionWorkbenchSummary[] = [];
  for (const n of allNodes) {
    const relPath =
      n.kind === "module"
        ? `plugins/${pSlug}/modules/${n.slug}.md`
        : `plugins/${pSlug}/components/${n.slug}.md`;
    const rawPages = n.contributes["WebAppModule.pages"];
    if (Array.isArray(rawPages)) {
      for (const raw of rawPages) {
        if (!raw || typeof raw !== "object") continue;
        const p = raw as Record<string, unknown>;
        const app = p.app && typeof p.app === "object" ? (p.app as Record<string, unknown>) : null;
        const order = typeof app?.order === "number" ? app.order : Number.NaN;
        const title = typeof p.title === "string" ? p.title.trim() : "";
        const key = typeof p.key === "string" ? p.key.trim() : "";
        const routePath = typeof p.path === "string" ? p.path.trim() : "";
        if (!Number.isFinite(order) || !title || !key || p.released === false) continue;
        systemApps.push({
          key,
          title,
          path: routePath,
          order,
          admin: p.admin === true,
          pkg,
          moduleName: n.name,
          relPath,
          summary: shortSummary(n.doc.summary),
        });
      }
    }
    const rawPanels = n.contributes["DockModule.panels"];
    if (Array.isArray(rawPanels)) {
      for (const raw of rawPanels) {
        if (!raw || typeof raw !== "object") continue;
        const d = raw as Record<string, unknown>;
        const kind = typeof d.kind === "string" ? d.kind.trim() : "";
        const title = typeof d.title === "string" ? d.title.trim() : kind;
        const order = typeof d.order === "number" ? d.order : 100;
        if (!kind) continue;
        sessionWorkbenches.push({
          kind,
          title,
          order,
          appCenterDirectory: APP_CENTER_DOCK_KINDS.has(kind),
          pkg,
          moduleName: n.name,
          relPath,
          summary: shortSummary(n.doc.summary),
        });
      }
    }
  }
  systemApps.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
  sessionWorkbenches.sort((a, b) => a.order - b.order || a.kind.localeCompare(b.kind));

  if (systemApps.length > 0) {
    overview.push(
      "## System Apps",
      "",
      mdTable(
        ["Key", "Title", "Route", "Visibility", "Module"],
        systemApps.map((a) => [
          `\`${escCell(a.key)}\``,
          escCell(a.title),
          a.path ? `\`${escCell(a.path)}\`` : "—",
          a.admin ? "admin" : "everyone",
          `[\`${escCell(a.moduleName)}\`](./${a.relPath.slice(`plugins/${pSlug}/`.length)})`,
        ]),
      ),
      "",
    );
  }
  if (sessionWorkbenches.length > 0) {
    overview.push(
      "## Session Workbenches (Dock Panels)",
      "",
      mdTable(
        ["Kind", "Title", "App Center Directory", "Module"],
        sessionWorkbenches.map((d) => [
          `\`${escCell(d.kind)}\``,
          escCell(d.title),
          d.appCenterDirectory ? "yes" : "no",
          `[\`${escCell(d.moduleName)}\`](./${d.relPath.slice(`plugins/${pSlug}/`.length)})`,
        ]),
      ),
      "",
    );
  }

  const slotKeys = Object.keys(slotContribs).sort();
  if (slotKeys.length > 0) {
    overview.push(
      "## Slot Contributions",
      "",
      ...slotKeys.map(
        (sk) =>
          `- [\`${sk}\`](../../contributions.md#${slugOf(sk)}): ${(slotContribs[sk] ?? [])
            .map((x) => `\`${x.name}\` (${x.count})`)
            .join(", ")}`,
      ),
      "",
    );
  }
  emitted.set("index.md", `${overview.join("\n").trimEnd()}\n`);

  const pluginIndex: PluginDocsIndex = {
    version: 1,
    pkg,
    slug: pSlug,
    componentCount: components.length,
    modules: modules.map((m) => ({
      name: m.name,
      pkg,
      area: "plugin",
      summary: shortSummary(m.doc.summary),
      relPath: `plugins/${pSlug}/modules/${m.slug}.md`,
    })),
    ifaces: ifaces.map((it) => ({
      name: it.name,
      pkg,
      area: "plugin",
      memberCount: it.members.length,
      summary: shortSummary(it.doc.summary),
      relPath: `plugins/${pSlug}/interfaces/${it.slug}.md`,
    })),
    http: http.map((g) => ({
      cls: g.cls,
      pkg,
      prefixes: g.entries.map((e) => e.prefix || "/"),
      endpointCount: g.endpoints.length,
      summary: shortSummary(g.doc.summary),
      relPath: `plugins/${pSlug}/apis/http/${g.slug}.md`,
    })),
    cli: cli.map((c) => ({
      name: c.name,
      pkg,
      subcommandCount: c.subcommands.length,
      brief: shortSummary(c.brief),
      relPath: `plugins/${pSlug}/apis/cli/${c.slug}.md`,
    })),
    workbenches: workbenches.map((wb) => ({
      name: wb.name,
      pkg,
      title: wb.title,
      version: wb.version,
      appCenter: wb.appCenter,
      tabCount: wb.tabs.length,
      summary: shortSummary(wb.doc.summary),
      relPath: `plugins/${pSlug}/workbenches/${wb.slug}.md`,
    })),
    systemApps,
    sessionWorkbenches,
    slotContribs,
  };
  emitted.set("plugin-index.json", `${JSON.stringify(pluginIndex, null, 2)}\n`);

  let changed = false;
  if (options.checkOnly) {
    for (const [rel, content] of emitted) {
      const full = path.join(options.outDir, ...rel.split("/"));
      if (!fs.existsSync(full) || fs.readFileSync(full, "utf8") !== content) {
        console.error(`gen-docs: ${full} is stale`);
        process.exit(1);
      }
    }
    return { outDir: options.outDir, pkg, fileCount: emitted.size, changed: false };
  }

  fs.mkdirSync(options.outDir, { recursive: true });
  for (const [rel, content] of emitted) {
    const full = path.join(options.outDir, ...rel.split("/"));
    if (!fs.existsSync(full) || fs.readFileSync(full, "utf8") !== content) {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, "utf8");
      changed = true;
    }
  }
  // Prune stale files inside outDir not emitted this run
  for (const entry of fs.readdirSync(options.outDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const abs = path.join(entry.parentPath, entry.name);
    const rel = path.relative(options.outDir, abs).split(path.sep).join("/");
    if (!emitted.has(rel)) {
      fs.unlinkSync(abs);
      changed = true;
    }
  }
  console.log(
    `gen-docs: ${changed ? "wrote" : "unchanged"} ${options.outDir} (${emitted.size} files for ${pkg})`,
  );
  return { outDir: options.outDir, pkg, fileCount: emitted.size, changed };
}
