#!/usr/bin/env node
/**
 * Release preparation: refresh the plugin market's built-in copy from the community repository.
 *
 *   node scripts/sync-market-assets.mjs <penguin-harness-community checkout>
 *
 * Copies the market document, `assets/plugins/market.json`, over
 * plugins/webui/plugin/src/builtin-market.json, without any plugin's `cover`: every cover is drawn by
 * the page itself (2026-12-08) and the server ignores the field (see the backward-compatibility
 * note in plugins/webui/plugin/src/market.ts). No picture travels with the build: the server fetches
 * and keeps icons and screenshots.
 *
 * Afterwards: `pnpm exec prettier --write plugins/webui/plugin/src/builtin-market.json`, then
 * the server's plugin-market suite, which fails on a copy the server would refuse.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const community = process.argv[2];
if (community === undefined) {
  console.error("usage: node scripts/sync-market-assets.mjs <penguin-harness-community checkout>");
  process.exit(2);
}
const documentFile = path.resolve(community, "assets", "plugins", "market.json");
if (!fs.existsSync(documentFile)) {
  console.error(`sync-market-assets: no market document at ${documentFile}`);
  process.exit(2);
}
const doc = JSON.parse(fs.readFileSync(documentFile, "utf8"));
for (const entry of Object.values(doc.plugins ?? {})) delete entry.cover;
fs.writeFileSync(
  path.join(ROOT, "plugins", "webui", "plugin", "src", "builtin-market.json"),
  `${JSON.stringify(doc, null, 2)}\n`,
);
console.log(`sync-market-assets: market.json -> plugins/webui/plugin/src/builtin-market.json`);
