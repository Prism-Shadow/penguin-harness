import {
  extractClassHttpEndpoints,
  extractEndpoints,
} from "@prismshadow/penguin-library-toolchain/gen-docs";
import ts from "typescript";
import { extractFileTopJsDoc, extractJsDoc, slugOf } from "../jsdoc.js";
import type { ComponentRecord, HttpContribRecord, HttpEndpoint, ModuleRecord } from "../types.js";

/** The slots that carry HTTP route groups, and the order their entries render in. */
const HTTP_SLOTS = ["routes", "mounts"] as const;
type HttpSlot = (typeof HTTP_SLOTS)[number];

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
  const httpNodes: Array<{
    node: ModuleRecord | ComponentRecord;
    entries: Array<{ rawEntry: unknown; slot: HttpSlot }>;
  }> = [];
  for (const node of allNodes) {
    const entries = HTTP_SLOTS.flatMap((slot) => {
      const list = node.contributes[`HttpModule.${slot}`];
      return Array.isArray(list) ? (list as unknown[]).map((rawEntry) => ({ rawEntry, slot })) : [];
    });
    if (entries.length === 0) continue;
    httpCountByFile.set(node.file, (httpCountByFile.get(node.file) ?? 0) + 1);
    httpNodes.push({ node, entries });
  }

  const httpContribs: HttpContribRecord[] = [];
  const usedHttpSlugs = new Set<string>();
  for (const { node, entries } of httpNodes) {
    const sf = fileSfCache.get(node.file);
    const clsNode = classNodeByKey.get(`${node.file}#${node.name}`);
    const parsedEntries = entries.map(({ rawEntry, slot }) => {
      const e = (rawEntry ?? {}) as Record<string, unknown>;
      const ord = e.order;
      return {
        slot,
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
