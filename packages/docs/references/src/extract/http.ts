import {
  extractClassHttpEndpoints,
  extractEndpoints,
} from "@prismshadow/penguin-library-toolchain/gen-docs";
import ts from "typescript";
import { extractFileTopJsDoc, extractJsDoc, slugOf } from "../jsdoc.js";
import type { ComponentRecord, HttpContribRecord, HttpEndpoint, ModuleRecord } from "../types.js";

export function extractEndpointsFromNode(
  root: ts.Node,
  sf: ts.SourceFile,
  checker: ts.TypeChecker,
): HttpEndpoint[] {
  return extractEndpoints(ts, root, sf, checker);
}

export function extractHttpContribs(params: {
  repo: string;
  allNodes: ReadonlyArray<ModuleRecord | ComponentRecord>;
  fileSfCache: ReadonlyMap<string, ts.SourceFile>;
  classNodeByKey: ReadonlyMap<string, ts.ClassDeclaration>;
  checker: ts.TypeChecker;
  nodeHref: (n: ModuleRecord | ComponentRecord) => string;
}): HttpContribRecord[] {
  const { repo, allNodes, fileSfCache, classNodeByKey, checker, nodeHref } = params;

  const httpCountByFile = new Map<string, number>();
  for (const node of allNodes) {
    const entries = node.contributes["HttpModule.routes"];
    if (Array.isArray(entries) && entries.length > 0) {
      httpCountByFile.set(node.file, (httpCountByFile.get(node.file) ?? 0) + 1);
    }
  }

  const httpContribs: HttpContribRecord[] = [];
  const usedHttpSlugs = new Set<string>();
  for (const node of allNodes) {
    const entries = node.contributes["HttpModule.routes"];
    if (!Array.isArray(entries) || entries.length === 0) continue;
    const sf = fileSfCache.get(node.file);
    const clsNode = classNodeByKey.get(`${node.file}#${node.name}`);
    const parsedEntries = entries.map((rawEntry) => {
      const e = (rawEntry ?? {}) as Record<string, unknown>;
      const ord = e.order;
      return {
        id: String(e.id ?? ""),
        prefix: String(e.prefix ?? ""),
        auth: String(e.auth ?? ""),
        order: typeof ord === "number" || typeof ord === "string" ? ord : "",
        origin: e.origin ? String(e.origin) : "",
      };
    });

    let doc = node.doc;
    const isSoleInFile = (httpCountByFile.get(node.file) ?? 0) === 1;
    const endpoints: HttpEndpoint[] = sf
      ? extractClassHttpEndpoints(
          ts,
          clsNode,
          sf,
          repo,
          node.binds,
          parsedEntries,
          isSoleInFile,
          checker,
          (decl, declSf) => {
            if (doc.summary.trim()) return;
            const declDoc = extractJsDoc(decl, declSf);
            if (declDoc.summary.trim()) {
              doc = declDoc;
            } else if (isSoleInFile) {
              const topDoc = extractFileTopJsDoc(declSf);
              if (topDoc.summary.trim()) doc = topDoc;
            }
          },
        )
      : [];

    let slug = slugOf(node.name);
    let suffix = 2;
    const baseSlug = slug;
    while (usedHttpSlugs.has(slug)) slug = `${baseSlug}-${suffix++}`;
    usedHttpSlugs.add(slug);

    httpContribs.push({
      cls: node.name,
      slug,
      kind: node.kind,
      nodeHref: nodeHref(node),
      pkg: node.pkg,
      file: node.file,
      line: node.line,
      doc,
      binds: node.binds,
      entries: parsedEntries,
      endpoints,
    });
  }
  httpContribs.sort((a, b) => a.cls.localeCompare(b.cls));
  return httpContribs;
}
