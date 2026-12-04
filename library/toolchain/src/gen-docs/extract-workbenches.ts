import fs from "node:fs";
import path from "node:path";
import { parse as parseComment } from "comment-parser";
import type ts from "typescript";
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
      let wbPkg: Record<string, unknown> = {};
      try {
        wbPkg = JSON.parse(fs.readFileSync(path.join(absDir, "package.json"), "utf8")) as Record<
          string,
          unknown
        >;
      } catch {
        // optional or malformed workbench package.json
      }
      const hasPenguin = Boolean(
        wbPkg.penguin && typeof wbPkg.penguin === "object" && !Array.isArray(wbPkg.penguin),
      );
      const penguin = hasPenguin ? (wbPkg.penguin as Record<string, unknown>) : {};
      const hasRawAppCenter = penguin.appCenter !== undefined;
      const appCenterValid =
        !hasRawAppCenter ||
        (Boolean(
          penguin.appCenter &&
          typeof penguin.appCenter === "object" &&
          !Array.isArray(penguin.appCenter),
        ) &&
          ((penguin.appCenter as Record<string, unknown>).show === undefined ||
            typeof (penguin.appCenter as Record<string, unknown>).show === "boolean"));
      const appCenterObj =
        hasRawAppCenter &&
        penguin.appCenter &&
        typeof penguin.appCenter === "object" &&
        !Array.isArray(penguin.appCenter)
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
        appCenter: hasPenguin && appCenterValid && appCenterObj.show !== false,
        onboarding: onboardingName === name,
        doc,
        tabs,
        modules: wbModules,
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
