/**
 * gen-docs: single-package AST Markdown reference generator for PenguinHarness plugins.
 *
 * Reads one plugin package's `package.json` and `--project` tsconfig(s), extracts `@Module`,
 * `@Component`, `@Interface`, HTTP routes, CLI commands, Workbenches, System Apps, Session
 * Workbenches, and slot contributions from the TypeScript AST, and emits a self-contained
 * `<out>/` directory (`plugin-index.json`, `index.md`, and per-symbol `.md` pages).
 */
import fs from "node:fs";
import path from "node:path";
import { parse as parseComment } from "comment-parser";
import type ts from "typescript";
import {
  escCell,
  extractWebAppSurfaces,
  mdTable,
  pluginSlugOf,
  shortSummary,
  slugOf,
} from "../docs-schema.js";
import type { MdPluginIndex, MdSlotContributorSummary } from "../docs-schema.js";
import {
  createLiteralReaders,
  decoratorCall,
  hasInterfaceDecorator,
  unwrap,
} from "../gen-ifaces/literals.js";
import { loadTypeScript, readInterfaceProject } from "../gen-ifaces/project.js";
import type { Ts } from "../gen-ifaces/types.js";

export interface GenDocsOptions {
  readonly projects: string[];
  readonly outDir: string;
  readonly sourceRoots: string[];
  readonly checkOnly: boolean;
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
}

interface ExtractedIface {
  name: string;
  slug: string;
  file: string;
  line: number;
  doc: ParsedJsDoc;
  members: ExtractedMember[];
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
  subcommands: string[];
  options: Array<{ flag: string; desc: string; required?: boolean }>;
}

interface ExtractedWorkbench {
  name: string;
  slug: string;
  relDir: string;
  title: string;
  version: string;
  appCenter: boolean;
  onboarding: boolean;
  doc: ParsedJsDoc;
  tabs: Array<{ id: string; key: string; title: string; renderer: string }>;
  modules: Array<{ name: string; requires: string[]; provides: string[]; contributes: string[] }>;
}

const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "ALL", "HEAD", "OPTIONS"]);
const CLI_SLOTS = [
  "CliCommandsModule.commands",
  "ShippedCommandsModule.commands",
  "PluginCliCommandsProvider.commands",
] as const;

function mergeHonoPath(prefix: string | undefined, epPath: string): string {
  const pre = (prefix ?? "").replace(/\/+$/, "");
  if (!pre) return epPath || "/";
  if (!epPath || epPath === "/") return pre || "/";
  return epPath.startsWith("/") ? `${pre}${epPath}` : `${pre}/${epPath}`;
}

function parseJsDocComment(raw: string): ParsedJsDoc {
  const parsed = parseComment(raw, { spacing: "preserve" })[0];
  if (!parsed) return { summary: "", markdown: "" };
  const desc = parsed.description.trim();
  const summary = (desc.split(/\n\s*\n/)[0] ?? "").replace(/\s+/g, " ").trim();
  return { summary, markdown: desc };
}

function extractJsDoc(tsMod: Ts, node: ts.Node, sf: ts.SourceFile): ParsedJsDoc {
  const text = sf.getFullText();
  const ranges = tsMod.getLeadingCommentRanges(text, node.getFullStart()) ?? [];
  for (let i = ranges.length - 1; i >= 0; i--) {
    const r = ranges[i]!;
    if (r.kind !== tsMod.SyntaxKind.MultiLineCommentTrivia) continue;
    const raw = text.slice(r.pos, r.end);
    if (raw.startsWith("/**")) return parseJsDocComment(raw);
  }
  return { summary: "", markdown: "" };
}

function extractFileTopJsDoc(tsMod: Ts, sf: ts.SourceFile): ParsedJsDoc {
  const text = sf.getFullText();
  for (const r of tsMod.getLeadingCommentRanges(text, 0) ?? []) {
    if (r.kind !== tsMod.SyntaxKind.MultiLineCommentTrivia) continue;
    const raw = text.slice(r.pos, r.end);
    if (raw.startsWith("/**")) return parseJsDocComment(raw);
  }
  return { summary: "", markdown: "" };
}

function lineOf(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

function resolveIdentDecl(
  tsMod: Ts,
  ident: ts.Identifier,
  checker: ts.TypeChecker,
): ts.Declaration | null {
  let sym = checker.getSymbolAtLocation(ident);
  if (!sym) return null;
  if (sym.flags & tsMod.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
  return sym.valueDeclaration ?? sym.declarations?.[0] ?? null;
}

function strLiteralOf(tsMod: Ts, expr: ts.Expression | undefined): string | null {
  if (!expr) return null;
  const u = unwrap(tsMod, expr);
  return tsMod.isStringLiteral(u) || tsMod.isNoSubstitutionTemplateLiteral(u) ? u.text : null;
}

function extractEndpoints(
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
      let wbPkg: Record<string, unknown> = {};
      try {
        wbPkg = JSON.parse(fs.readFileSync(path.join(absDir, "package.json"), "utf8")) as Record<
          string,
          unknown
        >;
      } catch {
        // optional or malformed workbench package.json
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

      const tabs: ExtractedWorkbench["tabs"] = [];
      const wbModules: ExtractedWorkbench["modules"] = [];
      for (const rm of Array.isArray(penguin.modules) ? penguin.modules : []) {
        if (!rm || typeof rm !== "object") continue;
        const m = rm as Record<string, unknown>;
        const requires =
          m.requires && typeof m.requires === "object"
            ? Object.entries(m.requires as Record<string, unknown>).map(([k, v]) => {
                const iface =
                  v && typeof v === "object" && typeof (v as { iface?: unknown }).iface === "string"
                    ? (v as { iface: string }).iface
                    : "";
                return iface ? `${k}: ${iface}` : k;
              })
            : [];
        const provides =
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
          name: typeof m.name === "string" ? m.name : "Workbench",
          requires,
          provides,
          contributes: Object.keys(contribObj),
        });
        for (const t of Array.isArray(contribObj["WebModule.sessionTabs"])
          ? (contribObj["WebModule.sessionTabs"] as Array<Record<string, unknown>>)
          : []) {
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

      let doc: ParsedJsDoc = { summary: "", markdown: "" };
      for (const entryRel of ["index.ts", "src/index.ts", "index.js"]) {
        const entryFile = path.join(absDir, ...entryRel.split("/"));
        if (!fs.existsSync(entryFile)) continue;
        try {
          const wbSf = tsMod.createSourceFile(
            entryFile,
            fs.readFileSync(entryFile, "utf8"),
            tsMod.ScriptTarget.Latest,
            true,
          );
          doc = extractFileTopJsDoc(tsMod, wbSf);
        } catch {
          // ignore parse failure on workbench entry
        }
        break;
      }

      out.push({
        name,
        slug: allocSlug(name),
        relDir,
        title:
          (typeof appCenterObj.title === "string" && appCenterObj.title.trim()) ||
          tabs[0]?.title ||
          name,
        version,
        appCenter: appCenterObj.show === true,
        onboarding: onboardingName === name,
        doc,
        tabs,
        modules: wbModules,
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
      const name = m.name.getText(sf);
      if (name.startsWith("_") || name === "setup") continue;
      const params = m.parameters.map((p) => p.getText(sf).replace(/\s+/g, " ").trim()).join(", ");
      const ret = m.type ? `: ${m.type.getText(sf).replace(/\s+/g, " ").trim()}` : "";
      out.push({
        name,
        kind: "method",
        sig: `${name}(${params})${ret}`,
        summary: extractJsDoc(tsMod, m, sf).summary,
      });
    } else if (tsMod.isPropertyDeclaration(m) && m.name) {
      const mods = tsMod.canHaveModifiers(m) ? (tsMod.getModifiers(m) ?? []) : [];
      if (mods.some((mod) => mod.kind === tsMod.SyntaxKind.PrivateKeyword)) continue;
      const name = m.name.getText(sf);
      const type = m.type ? `: ${m.type.getText(sf).replace(/\s+/g, " ").trim()}` : "";
      out.push({
        name,
        kind: "property",
        sig: `${name}${type}`,
        summary: extractJsDoc(tsMod, m, sf).summary,
      });
    }
  }
  return out;
}

function section(heading: string, body: string): string[] {
  return body ? [`## ${heading}`, "", body, ""] : [];
}

function renderNodeMd(node: ExtractedNode, pkg: string): string {
  const contribEntries = Object.entries(node.contributes);
  const lines = [
    `# \`${node.name}\``,
    "",
    `**Kind:** ${node.kind === "module" ? "Module" : "Component"} · **Package:** \`${pkg}\` · **Source:** \`${node.file}:${node.line}\``,
    "",
    ...(node.doc.markdown
      ? [node.doc.markdown, ""]
      : node.doc.summary
        ? [node.doc.summary, ""]
        : []),
    ...section(
      "Provides",
      mdTable(
        ["Field", "Interface"],
        node.provides.map((p) => [`\`${escCell(p.field)}\``, `\`${escCell(p.type)}\``]),
      ),
    ),
    ...section(
      "Uses",
      mdTable(
        ["Field", "Interface", "From"],
        node.uses.map((u) => [
          `\`${escCell(u.field)}\``,
          `\`${escCell(u.type)}\``,
          u.from ? `\`${escCell(u.from)}\`` : "—",
        ]),
      ),
    ),
    ...section(
      "Binds",
      mdTable(
        ["Field", "Contribution ID", "Type"],
        node.binds.map((b) => [
          `\`${escCell(b.field)}\``,
          `\`${escCell(b.id)}\``,
          `\`${escCell(b.type)}\``,
        ]),
      ),
    ),
    ...(node.exports.length > 0
      ? ["## Exports", "", node.exports.map((e) => `\`${e}\``).join(", "), ""]
      : []),
    ...(contribEntries.length > 0
      ? [
          "## Contributes",
          "",
          ...contribEntries.map(([slot, list]) => {
            const count = Array.isArray(list) ? list.length : 1;
            return `- [\`${slot}\`](../../../contributions.md#${slugOf(slot)}) (${count} ${count === 1 ? "entry" : "entries"})`;
          }),
          "",
        ]
      : []),
    ...section(
      "Methods",
      mdTable(
        ["Member", "Signature", "Summary"],
        node.methods.map((m) => [
          `\`${escCell(m.name)}\``,
          `\`${escCell(m.sig)}\``,
          escCell(m.summary),
        ]),
      ),
    ),
  ];
  return `${lines.join("\n").trimEnd()}\n`;
}

export function parseGenDocsArgs(argv: readonly string[]): GenDocsOptions {
  const projects: string[] = [];
  const sourceRoots: string[] = [];
  let outDir = "docs";
  let checkOnly = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--project" || a === "-p") {
      if (argv[i + 1]) projects.push(path.resolve(argv[++i]!));
    } else if (a === "--out" || a === "-o") {
      if (argv[i + 1]) outDir = argv[++i]!;
    } else if (a === "--sources") {
      if (argv[i + 1]) sourceRoots.push(path.resolve(argv[++i]!));
    } else if (a === "--check") {
      checkOnly = true;
    } else if (a === "--help" || a === "-h") {
      console.log(
        "Usage: penguin-gen-docs --project <tsconfig.json> [--project <more.json>] [--sources <dir>] [--out <docs-dir>] [--check]",
      );
      process.exit(0);
    }
  }
  if (projects.length === 0) projects.push(path.resolve("tsconfig.json"));
  return { projects, outDir: path.resolve(outDir), sourceRoots, checkOnly };
}

function findPackageRoot(startDir: string): string {
  for (let dir = startDir; ;) {
    if (fs.existsSync(path.join(dir, "package.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return startDir;
    dir = parent;
  }
}

/** Generate a self-contained plugin Markdown docs directory (`plugin-index.json` + `.md` pages). */
export function runGenDocs(argv: readonly string[]): {
  outDir: string;
  pkg: string;
  fileCount: number;
  changed: boolean;
} {
  const options = parseGenDocsArgs(argv);
  const pkgRoot = findPackageRoot(path.dirname(options.projects[0]!));
  const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgRoot, "package.json"), "utf8")) as {
    name?: string;
    description?: string;
  };
  const pkg = pkgJson.name ?? path.basename(pkgRoot);
  const pkgDesc = (pkgJson.description ?? "").trim();
  const pSlug = pluginSlugOf(pkg);
  const tsMod = loadTypeScript();
  const norm = (p: string) => path.resolve(p).replace(/\\/g, "/");
  const ownedRoots =
    options.sourceRoots.length > 0 ? options.sourceRoots.map(norm) : [norm(pkgRoot)];
  const isOwnedFile = (fileName: string): boolean => {
    const f = norm(fileName);
    if (f.includes("/node_modules/") || f.endsWith(".d.ts") || /\.test\.tsx?$/.test(f))
      return false;
    return ownedRoots.some((r) => f.startsWith(`${r}/`) || f === r);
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
    wb: new Set<string>(),
  };
  const allocSlug = (bucket: Set<string>, raw: string): string => {
    const base = slugOf(raw);
    let s = base;
    let i = 2;
    while (bucket.has(s)) s = `${base}-${i++}`;
    bucket.add(s);
    return s;
  };

  for (const proj of options.projects) {
    const parsed = readInterfaceProject(tsMod, [proj]);
    const program = tsMod.createProgram(parsed.rootNames, parsed.options);
    const checker = program.getTypeChecker();
    const readers = createLiteralReaders(tsMod, checker, []);

    for (const sf of program.getSourceFiles()) {
      if (sf.isDeclarationFile || !isOwnedFile(sf.fileName)) continue;
      const rel = path.relative(pkgRoot, sf.fileName).split(path.sep).join("/");
      const fileNodes: ExtractedNode[] = [];
      const fileIfaces: ExtractedIface[] = [];
      const classDecls = new Map<string, ts.ClassDeclaration>();

      for (const st of sf.statements) {
        if (!tsMod.isClassDeclaration(st) || !st.name) continue;
        const name = st.name.text;
        classDecls.set(name, st);
        const modCall = decoratorCall(tsMod, st, "Module");
        const compCall = decoratorCall(tsMod, st, "Component");
        const isIface = hasInterfaceDecorator(tsMod, st);

        if (modCall || compCall) {
          const isModule = Boolean(modCall);
          const key = `${rel}#${name}`;
          if (nodesByKey.has(key)) continue;
          const metaArg = (modCall ?? compCall)!.arguments[0];
          const meta = metaArg
            ? readers.metaLiteral(metaArg, rel, isModule ? "@Module" : "@Component", name)
            : {};

          const uses: ExtractedNode["uses"] = [];
          const provides: ExtractedNode["provides"] = [];
          const binds: ExtractedNode["binds"] = [];
          for (const m of st.members) {
            if (!tsMod.isPropertyDeclaration(m) || !m.name) continue;
            const field = m.name.getText(sf);
            const type = m.type ? m.type.getText(sf).replace(/\s+/g, " ").trim() : "unknown";
            const useCall = decoratorCall(tsMod, m, "Use");
            const provCall = decoratorCall(tsMod, m, "Provide");
            const bindCall = decoratorCall(tsMod, m, "Bind");
            if (useCall) {
              uses.push({ field, type, from: strLiteralOf(tsMod, useCall.arguments[0]) });
            } else if (provCall) {
              provides.push({ field, type });
            } else if (bindCall) {
              binds.push({ field, id: strLiteralOf(tsMod, bindCall.arguments[0]) ?? "", type });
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
          };
          ifacesByKey.set(key, rec);
          fileIfaces.push(rec);
        }
      }

      const topDoc = extractFileTopJsDoc(tsMod, sf);
      if (topDoc.markdown) {
        if (fileNodes.length === 1 && !fileNodes[0]!.doc.markdown) fileNodes[0]!.doc = topDoc;
        if (fileIfaces.length === 1 && !fileIfaces[0]!.doc.markdown) fileIfaces[0]!.doc = topDoc;
      }

      for (const node of fileNodes) {
        const clsDecl = classDecls.get(node.name);
        const rawRoutes = node.contributes["HttpModule.routes"];
        if (Array.isArray(rawRoutes) && rawRoutes.length > 0 && !httpByKey.has(node.name)) {
          const entries = rawRoutes.map((r) => {
            const o = (r ?? {}) as Record<string, unknown>;
            return {
              id: String(o.id ?? ""),
              prefix: String(o.prefix ?? ""),
              auth: String(o.auth ?? "default"),
              order: (o.order as string | number | undefined) ?? "—",
              origin: String(o.origin ?? "—"),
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
                extractEndpoints(tsMod, d, dSf, readers.contributionLiteral),
                firstPrefix,
                firstAuth,
                path.relative(pkgRoot, dSf.fileName).split(path.sep).join("/"),
              );
            }
            if (endpoints.length === 0) {
              pushEps(
                extractEndpoints(tsMod, clsDecl, sf, readers.contributionLiteral),
                firstPrefix,
                firstAuth,
              );
            }
            if (endpoints.length === 0 && fileNodes.length === 1) {
              pushEps(
                extractEndpoints(tsMod, sf, sf, readers.contributionLiteral),
                firstPrefix,
                firstAuth,
              );
            }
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

  const slotContribs: Record<string, MdSlotContributorSummary[]> = {};
  for (const n of allNodes) {
    const relPath =
      n.kind === "module"
        ? `plugins/${pSlug}/modules/${n.slug}.md`
        : `plugins/${pSlug}/components/${n.slug}.md`;
    for (const [sk, raw] of Object.entries(n.contributes)) {
      const count = Array.isArray(raw) ? raw.length : 1;
      (slotContribs[sk] ??= []).push({ name: n.name, pkg, relPath, count });
    }
  }

  const { systemApps, sessionWorkbenches } = extractWebAppSurfaces(
    allNodes.map((n) => ({
      name: n.name,
      pkg,
      summary: n.doc.summary,
      relPath:
        n.kind === "module"
          ? `plugins/${pSlug}/modules/${n.slug}.md`
          : `plugins/${pSlug}/components/${n.slug}.md`,
      contributes: n.contributes,
    })),
  );

  const emitted = new Map<string, string>();
  for (const m of modules) emitted.set(`modules/${m.slug}.md`, renderNodeMd(m, pkg));
  for (const c of components) emitted.set(`components/${c.slug}.md`, renderNodeMd(c, pkg));
  for (const it of ifaces) {
    const lines = [
      `# \`${it.name}\``,
      "",
      `**Kind:** Interface · **Package:** \`${pkg}\` · **Source:** \`${it.file}:${it.line}\``,
      "",
      ...(it.doc.markdown ? [it.doc.markdown, ""] : it.doc.summary ? [it.doc.summary, ""] : []),
      ...section(
        "Members",
        mdTable(
          ["Member", "Signature", "Summary"],
          it.members.map((m) => [
            `\`${escCell(m.name)}\``,
            `\`${escCell(m.sig)}\``,
            escCell(m.summary),
          ]),
        ),
      ),
    ];
    emitted.set(`interfaces/${it.slug}.md`, `${lines.join("\n").trimEnd()}\n`);
  }
  for (const g of http) {
    const lines = [
      `# HTTP Routes: \`${g.cls}\``,
      "",
      `**Package:** \`${pkg}\` · **Source:** \`${g.file}:${g.line}\``,
      "",
      ...(g.doc.markdown ? [g.doc.markdown, ""] : g.doc.summary ? [g.doc.summary, ""] : []),
      ...section(
        "Mount Entries",
        mdTable(
          ["ID", "Prefix", "Auth", "Order", "Origin"],
          g.entries.map((e) => [
            `\`${escCell(e.id)}\``,
            `\`${escCell(e.prefix || "/")}\``,
            `\`${escCell(e.auth)}\``,
            `\`${e.order}\``,
            `\`${escCell(e.origin)}\``,
          ]),
        ),
      ),
      ...section(
        `Endpoints (${g.endpoints.length})`,
        mdTable(
          ["Method", "Path", "Auth", "Source"],
          g.endpoints.map((ep) => [
            `\`${ep.method}\``,
            `\`${escCell(mergeHonoPath(ep.mountPrefix, ep.path))}\``,
            `\`${escCell(ep.auth ?? "default")}\``,
            `\`${escCell(ep.file ?? g.file)}:${ep.line}\``,
          ]),
        ),
      ),
    ];
    emitted.set(`apis/http/${g.slug}.md`, `${lines.join("\n").trimEnd()}\n`);
  }
  for (const c of cli) {
    const hasOptDesc = c.options.some((o) => o.desc.trim().length > 0);
    const lines = [
      `# \`penguin ${c.name.split(".").join(" ")}\``,
      "",
      `**Package:** \`${pkg}\` · **Slot:** \`${c.slot}\` · **Source:** \`${c.file}:${c.line}\``,
      "",
      ...(c.brief ? [c.brief, ""] : []),
      ...(c.subcommands.length > 0
        ? ["## Subcommands", "", ...c.subcommands.map((s) => `- \`penguin ${s}\``), ""]
        : []),
      ...section(
        "Options",
        mdTable(
          hasOptDesc ? ["Flag", "Required", "Description"] : ["Flag", "Required"],
          c.options.map((o) => [
            `\`${escCell(o.flag)}\``,
            o.required ? "yes" : "no",
            ...(hasOptDesc ? [escCell(o.desc)] : []),
          ]),
        ),
      ),
    ];
    emitted.set(`apis/cli/${c.slug}.md`, `${lines.join("\n").trimEnd()}\n`);
  }

  const cardComp = components.find((c) =>
    Array.isArray(c.contributes["PluginLibraryModule.cards"]),
  );
  const card = (
    (cardComp?.contributes["PluginLibraryModule.cards"] ?? []) as Array<Record<string, unknown>>
  )[0];
  const workbenches = extractWorkbenches(tsMod, pkgRoot, components, card, (raw) =>
    allocSlug(usedSlugs.wb, raw),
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
      ...section(
        "Session Tabs",
        mdTable(
          ["ID", "Key", "Title", "Renderer"],
          wb.tabs.map((t) => [
            `\`${escCell(t.id)}\``,
            `\`${escCell(t.key)}\``,
            escCell(t.title),
            `\`${escCell(t.renderer)}\``,
          ]),
        ),
      ),
      ...section(
        "Declared Modules",
        mdTable(
          ["Module", "Requires", "Provides", "Contributes"],
          wb.modules.map((m) => [
            `\`${escCell(m.name)}\``,
            m.requires.map((r) => `\`${escCell(r)}\``).join(", ") || "—",
            m.provides.map((p) => `\`${escCell(p)}\``).join(", ") || "—",
            m.contributes.map((s) => `\`${escCell(s)}\``).join(", ") || "—",
          ]),
        ),
      ),
    ];
    emitted.set(`workbenches/${wb.slug}.md`, `${lines.join("\n").trimEnd()}\n`);
  }

  const cardMeta = card
    ? [
        ...(typeof card.title === "string" ? [`**Title:** ${card.title}`] : []),
        ...(typeof card.category === "string" ? [`**Category:** \`${card.category}\``] : []),
      ]
    : [];
  const lead =
    pkgDesc || (typeof card?.shortDescription === "string" ? card.shortDescription.trim() : "");
  const slotKeys = Object.keys(slotContribs).sort();
  const overview = [
    `# Plugin: \`${pkg}\``,
    "",
    ...(cardMeta.length > 0 ? [cardMeta.join(" · "), ""] : []),
    ...(lead ? [lead, ""] : []),
    ...section(
      "Workbenches",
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
    ),
    ...section(
      "Modules",
      mdTable(
        ["Module", "Source", "Summary"],
        modules.map((m) => [
          `[\`${escCell(m.name)}\`](./modules/${m.slug}.md)`,
          `\`${escCell(m.file)}:${m.line}\``,
          shortSummary(m.doc.summary),
        ]),
      ),
    ),
    ...section(
      "Components",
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
    ),
    ...section(
      "Interfaces",
      mdTable(
        ["Interface", "Members", "Summary"],
        ifaces.map((it) => [
          `[\`${escCell(it.name)}\`](./interfaces/${it.slug}.md)`,
          String(it.members.length),
          shortSummary(it.doc.summary),
        ]),
      ),
    ),
    ...section(
      "HTTP APIs",
      mdTable(
        ["Route Group", "Prefixes", "Endpoints"],
        http.map((g) => [
          `[\`${escCell(g.cls)}\`](./apis/http/${g.slug}.md)`,
          g.entries.map((e) => `\`${e.prefix || "/"}\``).join(", ") || "—",
          String(g.endpoints.length),
        ]),
      ),
    ),
    ...section(
      "CLI Commands",
      mdTable(
        ["Command", "Summary"],
        cli.map((c) => [
          `[\`penguin ${escCell(c.name.split(".").join(" "))}\`](./apis/cli/${c.slug}.md)`,
          shortSummary(c.brief),
        ]),
      ),
    ),
    ...section(
      "System Apps",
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
    ),
    ...section(
      "Session Workbenches (Dock Panels)",
      mdTable(
        ["Kind", "Title", "App Center Directory", "Module"],
        sessionWorkbenches.map((d) => [
          `\`${escCell(d.kind)}\``,
          escCell(d.title),
          d.appCenterDirectory ? "yes" : "no",
          `[\`${escCell(d.moduleName)}\`](./${d.relPath.slice(`plugins/${pSlug}/`.length)})`,
        ]),
      ),
    ),
    ...(slotKeys.length > 0
      ? [
          "## Slot Contributions",
          "",
          ...slotKeys.map(
            (sk) =>
              `- [\`${sk}\`](../../contributions.md#${slugOf(sk)}): ${(slotContribs[sk] ?? [])
                .map((x) => `\`${x.name}\` (${x.count})`)
                .join(", ")}`,
          ),
          "",
        ]
      : []),
  ];
  emitted.set("index.md", `${overview.join("\n").trimEnd()}\n`);

  const pluginIndex: MdPluginIndex = {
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
