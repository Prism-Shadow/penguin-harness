/**
 * Plain text cut at its web addresses. An address ends at the first character no URL holds, Chinese
 * text included, and before a sentence's punctuation.
 */
export type LinkSegment = { kind: "text"; text: string } | { kind: "link"; href: string };

const ADDRESS = /https?:\/\/[A-Za-z0-9\-._~:/?#@!$&*+,;=%]+/g;
const TRAILING = /[.,;:!?]+$/;

export function linkSegments(text: string): LinkSegment[] {
  const out: LinkSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(ADDRESS)) {
    const start = match.index;
    const href = match[0].replace(TRAILING, "");
    if (start > last) out.push({ kind: "text", text: text.slice(last, start) });
    out.push({ kind: "link", href });
    last = start + href.length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}
