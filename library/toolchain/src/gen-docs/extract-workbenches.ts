import fs from "node:fs";
import path from "node:path";
import { parse as parseComment } from "comment-parser";
import type ts from "typescript";
import { parseWorkbenchPackageJson } from "../docs-schema.js";
import type { Ts } from "../gen-ifaces/types.js";
import type { ExtractedNode, ExtractedWorkbench, ParsedJsDoc } from "./types.js";

export function parseJsDocComment(raw: string): ParsedJsDoc {
  const parsed = parseComment(raw, { spacing: "preserve" })[0];
  if (!parsed) return { summary: "", markdown: "" };
  const desc = parsed.description.trim();
  const summary = (desc.split(/\n\s*\n/)[0] ?? "").replace(/\s+/g, " ").trim();
  return { summary, markdown: desc };
}

export function extractJsDoc(tsMod: Ts, node: ts.Node, sf: ts.SourceFile): ParsedJsDoc {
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

export function extractFileTopJsDoc(tsMod: Ts, sf: ts.SourceFile): ParsedJsDoc {
  const text = sf.getFullText();
  for (const r of tsMod.getLeadingCommentRanges(text, 0) ?? []) {
    if (r.kind !== tsMod.SyntaxKind.MultiLineCommentTrivia) continue;
    const raw = text.slice(r.pos, r.end);
    if (raw.startsWith("/**")) return parseJsDocComment(raw);
  }
  return { summary: "", markdown: "" };
}

export function extractWorkbenches(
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
      let wbPkg: unknown = {};
      try {
        wbPkg = JSON.parse(fs.readFileSync(path.join(absDir, "package.json"), "utf8"));
      } catch {
        // optional or malformed workbench package.json
      }
      const parsed = parseWorkbenchPackageJson(wbPkg, name);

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
        title: parsed.title,
        version: parsed.version,
        appCenter: parsed.appCenter,
        onboarding: onboardingName === name,
        doc,
        tabs: parsed.tabs,
        modules: parsed.modules,
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
