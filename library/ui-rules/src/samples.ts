/**
 * The screens written inside another file: the code of a guide or a documentation page, which
 * people and Agents copy, and a whole HTML page kept in a script's string. Each comes out as a
 * file of its own that a scan can read, its lines numbered as in the file it was taken from.
 */
import type { ScanFile } from "./types.js";

const FENCES: Readonly<Record<string, string>> = {
  tsx: "tsx",
  jsx: "jsx",
  html: "html",
  css: "css",
  ts: "ts",
  typescript: "ts",
  js: "js",
  javascript: "js",
};

/** The lines stay, nothing on them does. */
const blank = (text: string) => text.replace(/[^\n]+/g, "");
/** `text` with everything but `from` to `to` blanked. */
const only = (text: string, from: number, to: number) =>
  blank(text.slice(0, from)) + text.slice(from, to) + blank(text.slice(to));

/** The file a sample was taken from; any other path as it is. */
export const sampleOf = (path: string): string => path.replace(/#\d+\.\w+$/, "");

/** The screens inside this file, not the file itself. */
export function samples({ path, text }: ScanFile): ScanFile[] {
  const found: ScanFile[] = [];
  const add = (kind: string, body: string) =>
    found.push({ path: `${path}#${found.length + 1}.${kind}`, text: body });

  if (/\.mdx?$/.test(path)) {
    const fence = /^[ \t]*(?:>[ \t]*)?(`{3,}|~{3,})(\w*)[^\n]*\n([\s\S]*?)^[ \t]*(?:>[ \t]*)?\1/gm;
    let page = text.replace(fence, (whole: string, _, name: string, code: string, at: number) => {
      const from = at + whole.indexOf("\n") + 1;
      const kind = FENCES[name.toLowerCase()];
      if (kind !== undefined) add(kind, only(text, from, from + code.length));
      return blank(whole);
    });
    // An MDX page is drawn too: its own tags, apart from its front matter, imports and `code`.
    if (path.endsWith(".mdx")) {
      const imports: string[] = [];
      page = page
        .replace(/^---\n[\s\S]*?\n---/, blank)
        .replace(/^import\s[\s\S]*?from\s*["'][^"']+["'];?/gm, (m) => {
          imports.push(m.replace(/\s+/g, " "));
          return blank(m);
        })
        .replace(/`[^`\n]*`/g, blank);
      if (/<[A-Za-z]/.test(page))
        add("tsx", `${imports.join(" ")} const Page = () => <>${page}</>;`);
    }
  } else if (/\.[cm]?[jt]sx?$/.test(path)) {
    const whole = /<!doctype\s+html[\s\S]*?<\/html\s*>|<html[\s>][\s\S]*?<\/html\s*>/gi;
    for (const m of text.matchAll(whole)) add("html", only(text, m.index, m.index + m[0].length));
  }
  return found;
}
