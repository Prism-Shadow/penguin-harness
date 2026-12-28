// File helpers shared by every script of this package. Plain Node, builtins only: these files are
// installed verbatim into an Agent's agent_state/hooks/evolve/.
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseLoose } from "./json.mjs";
export { parseLoose };

/** Reads a file as text; null when it is not there. Any other failure is thrown. */
export function readText(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (err) {
    if (err.code === "ENOENT" || err.code === "ENOTDIR") return null;
    throw err;
  }
}

/** Reads a JSON object: null when missing, undefined when it is not a JSON object. */
export function readJson(file) {
  const raw = readText(file);
  if (raw === null) return null;
  const value = parseLoose(raw);
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}

/** Writes a file so that a reader, or a crash, sees the old content or the new one. */
export function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.penguin-tmp-${randomId()}`;
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

/** Removes a folder; one that somebody still has open, as Windows sees it, stays for the next time. */
export function removeFolder(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    return true;
  } catch {
    return false;
  }
}

export const writeJson = (file, value) => writeText(file, `${JSON.stringify(value, null, 2)}\n`);

export const randomId = () => randomBytes(4).toString("hex");

export const sha256 = (value) => createHash("sha256").update(value).digest("hex");

/** Every file below `dir` as sorted POSIX-style relative paths; links are listed, never followed. */
/** How long a text is for its reader: its characters, blanks left out. */
export const lengthOf = (text) => (text ?? "").replace(/\s+/g, "").length;

export function listFiles(dir, prefix = "") {
  let entries;
  try {
    entries = fs.readdirSync(path.join(dir, prefix), { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...listFiles(dir, rel));
    else files.push(rel);
  }
  return files.sort();
}

/** One hash over the names and bytes of the files below `dir`, `skip` left out. */
export function hashTree(dir, skip = () => false) {
  const hash = createHash("sha256");
  for (const rel of listFiles(dir)) {
    if (skip(rel)) continue;
    const full = path.join(dir, rel);
    const stat = fs.lstatSync(full);
    hash.update(`${rel}\0`);
    hash.update(stat.isFile() ? fs.readFileSync(full) : "link");
    hash.update("\0");
  }
  return hash.digest("hex");
}

/** The model-visible spelling of a path: forward slashes on Windows too. */
export const visiblePath = (p) => (process.platform === "win32" ? p.replace(/\\/g, "/") : p);

/** The whole of stdin as a JSON object (the hook input). */
export function readInput() {
  const raw = fs.readFileSync(0, "utf8");
  return raw.trim() ? JSON.parse(raw) : {};
}

/**
 * Writes `<dir>/<name>`, a launcher for `evolve.mjs` with its first arguments baked in, and returns
 * how to call it. A launcher keeps the commands a model has to copy short, and runs the script on
 * the interpreter this hook runs on: in the desktop app that is Electron, and there may be no
 * `node` on PATH.
 */
export function writeLauncher(dir, name, args) {
  fs.mkdirSync(dir, { recursive: true });
  const script = path.join(import.meta.dirname, "evolve.mjs");
  const argv = [process.execPath, script, ...args];
  if (process.platform === "win32") {
    const file = path.join(dir, `${name}.cmd`);
    fs.writeFileSync(
      file,
      `@set ELECTRON_RUN_AS_NODE=1\r\n@${argv.map((a) => `"${a}"`).join(" ")} %*\r\n`,
    );
    return commandOf(file);
  }
  const file = path.join(dir, name);
  const quoted = argv.map((a) => `'${a.replaceAll("'", "'\\''")}'`).join(" ");
  fs.writeFileSync(file, `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${quoted} "$@"\n`);
  fs.chmodSync(file, 0o755);
  return commandOf(file);
}

/** A launcher's path as a shell word. */
function commandOf(file) {
  const shown = visiblePath(file);
  return /^[\w@%+=:,./-]+$/.test(shown) ? shown : `"${shown}"`;
}
