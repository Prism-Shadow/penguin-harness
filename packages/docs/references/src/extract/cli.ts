import {
  extractClassCliInfo,
  extractCommanderInfo as extractCommanderInfoAst,
} from "@prismshadow/penguin-library-toolchain/gen-docs";
import ts from "typescript";
import { EMPTY_DOC, extractFileTopJsDoc, slugOf } from "../jsdoc.js";
import type { CliCommandRecord, CliOption, ComponentRecord, ModuleRecord } from "../types.js";

const CLI_SLOT_KEYS = [
  "CliCommandsModule.commands",
  "ShippedCommandsModule.commands",
  "CompanyCommandsModule.commands",
  "PluginCliCommandsProvider.commands",
] as const;

export function extractCommanderInfo(
  root: ts.Node,
  checker: ts.TypeChecker,
  rootSegments: readonly string[] = [],
  visited = new Set<string>(),
  depth = 0,
  cmdParamIdx = 0,
): {
  commands: string[];
  options: CliOption[];
  descriptions: string[];
} {
  return extractCommanderInfoAst(ts, root, checker, rootSegments, visited, depth, cmdParamIdx);
}

export function extractCliCommands(params: {
  repo: string;
  allNodes: ReadonlyArray<ModuleRecord | ComponentRecord>;
  fileSfCache: ReadonlyMap<string, ts.SourceFile>;
  classNodeByKey: ReadonlyMap<string, ts.ClassDeclaration>;
  checker: ts.TypeChecker;
  nodeHref: (n: ModuleRecord | ComponentRecord) => string;
}): CliCommandRecord[] {
  const { allNodes, fileSfCache, classNodeByKey, checker, nodeHref } = params;

  const cliMap = new Map<string, CliCommandRecord>();
  const usedCliSlugs = new Set<string>();
  const allocCliSlug = (key: string): string => {
    const base = slugOf(key);
    let cand = base;
    let suffix = 2;
    while (usedCliSlugs.has(cand)) cand = `${base}-${suffix++}`;
    usedCliSlugs.add(cand);
    return cand;
  };

  const cliCountByFile = new Map<string, number>();
  for (const node of allNodes) {
    for (const sk of CLI_SLOT_KEYS) {
      const list = node.contributes[sk];
      if (Array.isArray(list) && list.length > 0) {
        cliCountByFile.set(node.file, (cliCountByFile.get(node.file) ?? 0) + list.length);
      }
    }
  }

  for (const node of allNodes) {
    const totalCliEntries = CLI_SLOT_KEYS.reduce((acc, s) => {
      const l = node.contributes[s];
      return acc + (Array.isArray(l) ? l.length : 0);
    }, 0);
    for (const sk of CLI_SLOT_KEYS) {
      const list = node.contributes[sk];
      if (!Array.isArray(list)) continue;
      const sf = fileSfCache.get(node.file);
      const clsNode = classNodeByKey.get(`${node.file}#${node.name}`);
      const topDoc = sf ? extractFileTopJsDoc(sf) : EMPTY_DOC;
      const isSoleInFile = (cliCountByFile.get(node.file) ?? 0) === 1;

      for (const rawEntry of list) {
        const entry = (rawEntry ?? {}) as Record<string, unknown>;
        const key = String(entry.key ?? node.name);
        const entryId = String(entry.id ?? "");
        const rootSegs = key.split(".").filter(Boolean);

        let cmdInfo =
          sf && clsNode
            ? extractClassCliInfo(
                ts,
                clsNode,
                sf,
                node.binds,
                entryId,
                rootSegs,
                totalCliEntries === 1,
                checker,
              )
            : {
                commands: [] as string[],
                options: [] as CliOption[],
                descriptions: [] as string[],
              };
        if (cmdInfo.commands.length === 0 && cmdInfo.options.length === 0 && sf && isSoleInFile) {
          cmdInfo = extractCommanderInfo(sf, checker, rootSegs);
        }

        const dedupedOpts: CliOption[] = [];
        const seenOpt = new Set<string>();
        for (const opt of cmdInfo.options) {
          const ok = `${opt.command ?? ""}|${opt.flag}`;
          if (seenOpt.has(ok)) continue;
          seenOpt.add(ok);
          dedupedOpts.push(opt);
        }

        const summary = entry.summary as { en?: string; zh?: string } | string | undefined;
        const summaryEn = typeof summary === "object" ? (summary?.en ?? "") : (summary ?? "");
        const summaryZh = typeof summary === "object" ? (summary?.zh ?? "") : "";
        const existingSlug = cliMap.get(key)?.slug ?? allocCliSlug(key);
        cliMap.set(key, {
          name: key,
          slug: existingSlug,
          id: entryId,
          slot: sk,
          cls: node.name,
          nodeHref: nodeHref(node),
          pkg: node.pkg,
          file: node.file,
          line: node.line,
          brief: summaryEn || summaryZh || cmdInfo.descriptions[0] || "",
          briefZh: summaryZh,
          doc: node.doc.markdown ? node.doc : topDoc,
          subcommands: [...new Set(cmdInfo.commands)],
          options: dedupedOpts,
        });
      }
    }
  }

  return [...cliMap.values()].sort((a, b) => a.name.localeCompare(b.name));
}
