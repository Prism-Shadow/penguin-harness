import path from "node:path";
import type ts from "typescript";
import { extractWebAppSurfaces, pluginSlugOf, slugOf } from "../docs-schema.js";
import type { MdSlotContributorSummary } from "../docs-schema.js";
import {
  createLiteralReaders,
  decoratorCall,
  isInterfaceClassDecl,
} from "../gen-ifaces/literals.js";
import { readInterfaceProject } from "../gen-ifaces/project.js";
import type { Ts } from "../gen-ifaces/types.js";
import {
  extractCliDetails,
  extractEndpoints,
  lineOf,
  resolveIdentDecl,
  strLiteralOf,
} from "./extract-apis.js";
import { extractFileTopJsDoc, extractJsDoc, extractWorkbenches } from "./extract-workbenches.js";
import type {
  ExtractedCli,
  ExtractedHttp,
  ExtractedIface,
  ExtractedMember,
  ExtractedNode,
  ExtractedPackageDocs,
  GenDocsOptions,
} from "./types.js";

const CLI_SLOTS = [
  "CliCommandsModule.commands",
  "ShippedCommandsModule.commands",
  "PluginCliCommandsProvider.commands",
] as const;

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

export function extractPackageDocs(
  tsMod: Ts,
  options: GenDocsOptions,
  pkgRoot: string,
  pkg: string,
  pkgDesc: string,
): ExtractedPackageDocs {
  const pSlug = pluginSlugOf(pkg);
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
        const isIface = isInterfaceClassDecl(tsMod, st);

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
          if (clsDecl) {
            const bindIdByField = new Map(node.binds.map((b) => [b.field, b.id]));
            const entryById = new Map(entries.map((e) => [e.id, e]));
            const fallbackEntry = entries.length === 1 ? entries[0] : undefined;
            const visitedTargets: Array<{
              node: ts.Node;
              sf: ts.SourceFile;
              entry: (typeof entries)[number];
              relFile?: string;
            }> = [];
            const seenTargets = new Set<string>();
            const findTargets = (n: ts.Node) => {
              if (
                tsMod.isBinaryExpression(n) &&
                n.operatorToken.kind === tsMod.SyntaxKind.EqualsToken &&
                tsMod.isPropertyAccessExpression(n.left) &&
                n.left.expression.kind === tsMod.SyntaxKind.ThisKeyword
              ) {
                const bindId = bindIdByField.get(n.left.name.text);
                if (bindId !== undefined) {
                  const mountEntry = entryById.get(bindId) ?? fallbackEntry;
                  if (mountEntry) {
                    const rhs = tsMod.isCallExpression(n.right) ? n.right.expression : n.right;
                    const resolved = tsMod.isIdentifier(rhs)
                      ? resolveIdentDecl(tsMod, rhs, checker)
                      : null;
                    const targetNode: ts.Node = resolved ?? n.right;
                    const targetSf = targetNode.getSourceFile();
                    const tk = `${mountEntry.id}:${targetSf.fileName}:${targetNode.pos}`;
                    if (!seenTargets.has(tk)) {
                      seenTargets.add(tk);
                      visitedTargets.push({
                        node: targetNode,
                        sf: targetSf,
                        entry: mountEntry,
                        ...(resolved
                          ? {
                              relFile: path
                                .relative(pkgRoot, targetSf.fileName)
                                .split(path.sep)
                                .join("/"),
                            }
                          : {}),
                      });
                    }
                  }
                }
              }
              tsMod.forEachChild(n, findTargets);
            };
            findTargets(clsDecl);
            for (const { node: targetNode, sf: targetSf, entry, relFile } of visitedTargets) {
              pushEps(
                extractEndpoints(tsMod, targetNode, targetSf, readers.contributionLiteral),
                entry.prefix,
                entry.auth,
                relFile,
              );
            }
            if (endpoints.length === 0 && fallbackEntry) {
              pushEps(
                extractEndpoints(tsMod, clsDecl, sf, readers.contributionLiteral),
                fallbackEntry.prefix,
                fallbackEntry.auth,
              );
            }
            if (endpoints.length === 0 && fallbackEntry && fileNodes.length === 1) {
              pushEps(
                extractEndpoints(tsMod, sf, sf, readers.contributionLiteral),
                fallbackEntry.prefix,
                fallbackEntry.auth,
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

  const cardNode = allNodes.find(
    (n) =>
      Array.isArray(n.contributes["PluginLibraryModule.cards"]) &&
      n.contributes["PluginLibraryModule.cards"].length > 0,
  );
  const card = (
    (cardNode?.contributes["PluginLibraryModule.cards"] ?? []) as Array<Record<string, unknown>>
  )[0];
  const workbenches = extractWorkbenches(tsMod, pkgRoot, allNodes, card, (raw) =>
    allocSlug(usedSlugs.wb, raw),
  );

  return {
    pkg,
    pkgDesc,
    pSlug,
    card,
    modules,
    components,
    ifaces,
    http,
    cli,
    workbenches,
    systemApps,
    sessionWorkbenches,
    slotContribs,
  };
}
