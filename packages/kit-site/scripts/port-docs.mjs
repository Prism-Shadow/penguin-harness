#!/usr/bin/env node
/**
 * Ports shadcn/ui's Base UI component pages (MIT, see packages/kit/NOTICE) into the site.
 *
 *   node packages/kit-site/scripts/port-docs.mjs <path to a shadcn-ui/ui checkout> [name …]
 *
 * Each `apps/v4/content/docs/components/base/<name>.mdx` becomes
 * `src/content/components/<name>.mdx` with:
 * - the Installation section's CLI/manual tabs replaced by the kit's one-line install;
 * - every `@/components/ui/<x>` import pointing at `@prismshadow/penguin-kit`;
 * - the RTL section removed (the kit ships RTL through `DirectionProvider`, documented once).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [, , srcRoot, ...only] = process.argv;
if (!srcRoot) {
  console.error("usage: port-docs.mjs <shadcn checkout> [name …]");
  process.exit(1);
}
const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const from = path.join(srcRoot, "apps/v4/content/docs/components/base");
const to = path.join(siteRoot, "src/content/components");
fs.mkdirSync(to, { recursive: true });

const INSTALL = [
  "## Installation",
  "",
  "```bash",
  "pnpm add @prismshadow/penguin-kit",
  "```",
  "",
].join("\n");

function dropSection(source, heading) {
  const re = new RegExp(`^## ${heading}\\n[\\s\\S]*?(?=^## |(?![\\s\\S]))`, "m");
  return source.replace(re, "");
}

let count = 0;
for (const file of fs.readdirSync(from)) {
  if (!file.endsWith(".mdx")) continue;
  const name = file.replace(/\.mdx$/, "");
  if (only.length && !only.includes(name)) continue;
  let s = fs.readFileSync(path.join(from, file), "utf8");
  s = s.replace(/^## Installation\n[\s\S]*?(?=^## )/m, INSTALL + "\n");
  s = dropSection(s, "RTL");
  s = s.replace(/^import \{ IconInfoCircle \} from "@tabler\/icons-react"/m, 'import { InfoIcon as IconInfoCircle } from "lucide-react"');
  s = s
    .replace(/@\/components\/ui\/[\w-]+/g, "@prismshadow/penguin-kit")
    .replace(/@\/registry\/bases\/base\/ui\/[\w-]+/g, "@prismshadow/penguin-kit")
    .replace(/\s+styleName="[^"]*"/g, "")
    .replace(/\bcn-/g, "pk-");
  fs.writeFileSync(path.join(to, file), s);
  count++;
}
console.log(`ported ${count} component pages`);
