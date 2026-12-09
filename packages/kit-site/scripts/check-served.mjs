#!/usr/bin/env node
/**
 * Fails when the machine-readable docs are not served as Markdown (F1-api-003): starts the site's
 * Vite dev server on a free port, follows every `.md` / `.txt` link in every generated file
 * (llms.txt, llms-full.txt, the .md pages, /skills.md, /skills/SKILL.md and the skill's references)
 * from the URL that file is served at, and checks that each one answers 200 with text/markdown or
 * text/plain, never the SPA's HTML. A `.md` path that is not a generated file must answer 404.
 *
 *   node packages/kit-site/scripts/check-served.mjs
 *
 * check-links.mjs checks the same links statically; this one checks what a server really sends.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createServer } from "vite";

import { agentFiles } from "./lib/agent-docs.mjs";

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const server = await createServer({ root: site, configFile: path.join(site, "vite.config.ts"), logLevel: "error", server: { port: 0, strictPort: false } });
await server.listen();
const { port } = server.httpServer.address();
const base = `http://localhost:${port}`;

const problems = [];
const files = await agentFiles();
const targets = new Map(); // URL path → first "file: link" that leads there
for (const f of files.keys()) targets.set(`/${f}`, `${f} (generated)`);
const external = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;
for (const [file, body] of files) {
  const prose = body.replace(/^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\1[`~]*[ \t]*$/gm, "").replace(/`[^`\n]*`/g, "");
  for (const m of prose.matchAll(/\]\(<?([^)\s>]+)>?\)/g)) {
    if (external.test(m[1])) continue;
    const p = new URL(m[1], `${base}/${file}`).pathname;
    if (/\.(md|txt)$/.test(p) && !targets.has(p)) targets.set(p, `${file}: ${m[1]}`);
  }
}

try {
  for (const [p, from] of targets) {
    const res = await fetch(base + p);
    const type = res.headers.get("content-type") ?? "";
    if (res.status !== 200 || !/^text\/(markdown|plain)/.test(type)) problems.push(`${p}: ${res.status} ${type} (from ${from})`);
  }
  for (const p of ["/references/chat.md", "/docs/components/no-such-page.md", "/patterns/no-such-pattern.md", "/nope.txt"]) {
    const res = await fetch(base + p);
    if (res.status !== 404) problems.push(`${p}: expected 404, got ${res.status} ${res.headers.get("content-type")}`);
  }
} finally {
  await server.close();
}

for (const p of problems) console.error(p);
console.log(`check-served: ${targets.size} Markdown URLs fetched, ${problems.length} problems`);
if (problems.length) process.exit(1);
