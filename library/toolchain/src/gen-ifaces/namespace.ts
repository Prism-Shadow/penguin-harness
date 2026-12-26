/** Build-owned namespace mapping and `.d.ts` inline key stamp reader. */
import type ts from "typescript";
import type { Ts } from "./types.js";

export const FIRST_PARTY_LIBRARY_PREFIX = "@prismshadow/penguin-library-";
export const FIRST_PARTY_SERVER_PACKAGE = "@prismshadow/penguin-server";

/** First-party `library/*` -> `penguin`, server -> `penguin.server`, others -> declaring package name. */
export function namespaceForPackage(pkgName: string): string {
  if (pkgName.startsWith(FIRST_PARTY_LIBRARY_PREFIX)) return "penguin";
  if (pkgName === FIRST_PARTY_SERVER_PACKAGE) return "penguin.server";
  return pkgName;
}

export interface DtsKeyStamp {
  readonly namespace: string;
  readonly name: string;
  readonly key: string;
}

/**
 * Reads an inline `/** @penguin <namespace>#<Name> *\/` stamp from a `.d.ts` declaration only.
 * Scans leading comment ranges directly so scoped package names (`@acme/pkg#Name`) are never split
 * on `@` by TypeScript's JSDoc tag parser.
 */
export function dtsKeyStampOf(tsMod: Ts, decl: ts.Declaration): DtsKeyStamp | null {
  const sf = decl.getSourceFile();
  if (!sf.isDeclarationFile) return null;
  const ranges = tsMod.getLeadingCommentRanges(sf.text, decl.getFullStart());
  if (!ranges) return null;
  for (let i = ranges.length - 1; i >= 0; i -= 1) {
    const r = ranges[i]!;
    const m = /\/\*\*\s*@penguin\s+([^\s*]+)\s*\*\//.exec(sf.text.slice(r.pos, r.end));
    if (!m) continue;
    const raw = m[1]!;
    const hash = raw.indexOf("#");
    if (hash <= 0 || hash === raw.length - 1 || raw.indexOf("#", hash + 1) !== -1) return null;
    return { namespace: raw.slice(0, hash), name: raw.slice(hash + 1), key: raw };
  }
  return null;
}
