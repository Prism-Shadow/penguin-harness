import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isValidServerIdText } from "../src/server-id.js";
import { ensureServerId, readStoredServerId, serverIdPath } from "../src/server-identity.js";

const dirs: string[] = [];
const tmpDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-scope-id-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("server-identity", () => {
  it("mints once, persists to <root>/server-id, and reloads across reads", () => {
    const root = path.join(tmpDir(), "nested");
    expect(readStoredServerId(root)).toBeNull();
    const id = ensureServerId(root)!;
    expect(isValidServerIdText(id)).toBe(true);
    expect(fs.readFileSync(serverIdPath(root), "utf8")).toBe(`${id}\n`);
    expect(ensureServerId(root)).toBe(id);
    expect(readStoredServerId(root)).toBe(id);
  });

  it("re-mints over corrupt content and returns null when unreadable", () => {
    const root = tmpDir();
    fs.writeFileSync(serverIdPath(root), "not-valid\n");
    expect(readStoredServerId(root)).toBeNull();
    const fixed = ensureServerId(root)!;
    expect(isValidServerIdText(fixed)).toBe(true);
    expect(readStoredServerId(root)).toBe(fixed);

    const broken = tmpDir();
    fs.mkdirSync(serverIdPath(broken));
    expect(ensureServerId(broken)).toBeNull();
  });
});
