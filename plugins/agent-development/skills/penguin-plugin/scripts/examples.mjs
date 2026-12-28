#!/usr/bin/env node
// Writes the pictures of the finished pages in examples/ into a folder, wide and as on a phone, and
// prints their paths. A Skill holds text files only, so they are kept in examples/pictures.json.
//   node examples.mjs <folder>
//   node examples.mjs --pack <folder>   the other way: keeps the <example>-<wide|phone>.webp of a folder
import fs from "node:fs";
import path from "node:path";

const kept = path.join(import.meta.dirname, "../examples/pictures.json");
const [first, second] = process.argv.slice(2);
if (!first || (first === "--pack" && !second)) {
  console.error("Usage: node examples.mjs <folder>");
  process.exit(2);
}
if (first === "--pack") {
  const files = fs.readdirSync(second).filter((file) => /^\w+-(?:wide|phone)\.webp$/.test(file));
  const all = files
    .sort()
    .map((file) => [file, fs.readFileSync(path.join(second, file)).toString("base64")]);
  fs.writeFileSync(kept, `${JSON.stringify(Object.fromEntries(all), null, 2)}\n`);
  console.log(`${files.length} pictures kept.`);
} else {
  fs.mkdirSync(first, { recursive: true });
  for (const [file, data] of Object.entries(JSON.parse(fs.readFileSync(kept, "utf8")))) {
    const to = path.resolve(first, file);
    fs.writeFileSync(to, Buffer.from(data, "base64"));
    console.log(to);
  }
}
