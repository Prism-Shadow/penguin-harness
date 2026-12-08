#!/usr/bin/env node
/**
 * Release preparation: refresh the plugin market's built-in copy from the community repository.
 *
 *   node scripts/sync-market-assets.mjs <penguin-harness-community checkout>
 *
 * Copies the market document, `assets/plugins/market.json`, over
 * library/plugin/src/builtin-market.json. No picture travels with the build: every cover is
 * drawn by the page itself (2026-12-08), and the server fetches and keeps icons and screenshots.
 *
 * Afterwards: `pnpm exec prettier --write library/plugin/src/builtin-market.json`, then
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
fs.copyFileSync(documentFile, path.join(ROOT, "library", "plugin", "src", "builtin-market.json"));
console.log(`sync-market-assets: market.json -> library/plugin/src/builtin-market.json`);
