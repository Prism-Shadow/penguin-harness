#!/usr/bin/env node
import fs from "node:fs";

const srcEntry = new URL("../src/gen-docs/cli.ts", import.meta.url);
const distEntry = new URL("../dist/gen-docs/cli.js", import.meta.url);

if (fs.existsSync(srcEntry)) {
  const { register } = await import("tsx/esm/api");
  register();
  await import(srcEntry.href);
} else {
  await import(distEntry.href);
}
