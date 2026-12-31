/** What stands at an address whose page moved, on a host that serves files and cannot redirect. */

const escapeAttribute = (value) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * A page that forwards to `target` (a root-absolute path). The script goes first, because it keeps
 * the query and the fragment; the refresh serves a reader without scripts, and the canonical URL
 * (`absolute`) tells a crawler which address counts.
 */
export function movedPage(target, absolute) {
  const href = escapeAttribute(target);
  const literal = JSON.stringify(target).replace(/</g, "\\u003c");
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Harness Map</title>',
    `<link rel="canonical" href="${escapeAttribute(absolute)}">`,
    `<script>location.replace(${literal}+location.search+location.hash)</script>`,
    `<meta http-equiv="refresh" content="0; url=${href}"></head>`,
    `<body><a href="${href}">Harness Map</a></body></html>\n`,
  ].join("\n");
}
