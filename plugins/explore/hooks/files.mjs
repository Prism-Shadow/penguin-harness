// File helpers shared by every script of this package. Plain Node, builtins only: these files run
// from where the harness puts them, never from a build.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** The whole of stdin as a JSON object (the hook input). */
export function readInput() {
  const raw = fs.readFileSync(0, "utf8");
  return raw.trim() ? JSON.parse(raw) : {};
}

/** Reads a file as text; null when it is not there. */
export function readText(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

/** Reads a JSON object or list; null when it is not there or is neither. */
export function readJson(file) {
  try {
    const value = JSON.parse(readText(file) ?? "null");
    return typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

/** Writes a file so that a reader, or a crash, sees the old content or the new one. */
export function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

export const writeJson = (file, value) => writeText(file, `${JSON.stringify(value, null, 2)}\n`);

/** The model-visible spelling of a path: forward slashes on Windows too. */
export const visiblePath = (p) => (process.platform === "win32" ? p.replaceAll("\\", "/") : p);
