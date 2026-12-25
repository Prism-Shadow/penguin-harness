/**
 * Empties the `dist/` of the package it runs in, before a build whose tsup configs run side by
 * side and so cannot each clean it. What a JavaScript-only build leaves in place is
 * scripts/declarations.mjs's rule.
 */
import fs from "node:fs";
import path from "node:path";
import { JS_ONLY } from "./declarations.mjs";

const DIST = path.resolve("dist");

/** Removes what is below `dir`, less the declarations and the directories they are in. */
function removeAllButDeclarations(dir) {
  let empty = true;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const at = path.join(dir, entry.name);
    if (entry.isDirectory() ? !removeAllButDeclarations(at) : entry.name.endsWith(".d.ts")) {
      empty = false;
    } else if (!entry.isDirectory()) {
      fs.rmSync(at);
    }
  }
  if (empty) fs.rmdirSync(dir);
  return empty;
}

if (!JS_ONLY) fs.rmSync(DIST, { recursive: true, force: true });
else if (fs.existsSync(DIST)) removeAllButDeclarations(DIST);
