#!/usr/bin/env node
/**
 * Generates plugins-registry index entries for upstream npm `@types/node` and `undici-types`
 * releases (zero repacking — uses official npm tarball URLs and SHA-512 integrity digests).
 */
import fs from "node:fs";
import path from "node:path";
import { buildNpmTypesIndexEntries } from "../dist/types-compat.js";

function parseArgs(argv) {
  const out = {
    outFile: null,
    registry: "https://registry.npmjs.org",
    minNodeMajor: 24,
    minUndiciMajor: 7,
    allPatches: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out" && argv[i + 1]) out.outFile = path.resolve(argv[++i]);
    else if (a === "--registry" && argv[i + 1]) out.registry = argv[++i].replace(/\/+$/, "");
    else if (a === "--min-node-major" && argv[i + 1]) out.minNodeMajor = Number(argv[++i]);
    else if (a === "--min-undici-major" && argv[i + 1]) out.minUndiciMajor = Number(argv[++i]);
    else if (a === "--all-patches") out.allPatches = true;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const [typesNodePackument, undiciPackument] = await Promise.all([
  fetch(`${args.registry}/@types/node`).then((r) => {
    if (!r.ok) throw new Error(`Failed to fetch @types/node packument (${r.status})`);
    return r.json();
  }),
  fetch(`${args.registry}/undici-types`).then((r) => {
    if (!r.ok) throw new Error(`Failed to fetch undici-types packument (${r.status})`);
    return r.json();
  }),
]);

const typesNodeEntries = buildNpmTypesIndexEntries({
  packument: typesNodePackument,
  minMajor: args.minNodeMajor,
  latestPatchPerMinor: !args.allPatches,
});
const undiciEntries = buildNpmTypesIndexEntries({
  packument: undiciPackument,
  minMajor: args.minUndiciMajor,
  latestPatchPerMinor: false,
});

const doc = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  packages: {
    "@types/node": typesNodeEntries,
    "undici-types": undiciEntries,
  },
};
const json = `${JSON.stringify(doc, null, 2)}\n`;

if (args.outFile) {
  fs.mkdirSync(path.dirname(args.outFile), { recursive: true });
  fs.writeFileSync(args.outFile, json);
}
console.log(
  JSON.stringify(
    {
      typesNodeEntries: typesNodeEntries.length,
      undiciTypesEntries: undiciEntries.length,
      indexBytes: Buffer.byteLength(json, "utf8"),
      ...(args.outFile ? { outFile: args.outFile } : {}),
    },
    null,
    2,
  ),
);
