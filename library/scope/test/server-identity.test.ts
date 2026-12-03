import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ensureServerId,
  readStoredServerId,
  serverIdPath,
} from "../src/server-identity.js";
import { decodeServerId, SERVER_ID_CHARS } from "../src/server-id.js";

function tempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "penguin-server-id-"));
}

describe("ensureServerId", () => {
  it("mints a 9-character Base58 id on the first use and persists it at <root>/server-id", () => {
    const root = tempRoot();
    try {
      const id = ensureServerId(root);
      expect(id).not.toBeNull();
      expect(id!).toHaveLength(SERVER_ID_CHARS);
      expect(fs.readFileSync(serverIdPath(root), "utf8")).toBe(`${id}\n`);
      // The stored text decodes back to a 48-bit value.
      expect(decodeServerId(id!)).toBeLessThan(2 ** 48);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("answers the same id on every later call: the first mint is the root's identity", () => {
    const root = tempRoot();
    try {
      const first = ensureServerId(root);
      for (let i = 0; i < 5; i++) expect(ensureServerId(root)).toBe(first);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("answers the same id across a restart-shaped re-read: the file is the record, not memory", () => {
    const root = tempRoot();
    try {
      const first = ensureServerId(root);
      // A fresh process reads the file; nothing is cached here.
      expect(readStoredServerId(root)).toBe(first);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("re-mints over junk: tmp+rename means torn files are external tampering, and the root stays usable", () => {
    const root = tempRoot();
    try {
      fs.writeFileSync(serverIdPath(root), "not-a-server-id\n");
      const id = ensureServerId(root);
      expect(id).not.toBeNull();
      expect(id).toHaveLength(SERVER_ID_CHARS);
      expect(readStoredServerId(root)).toBe(id);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("never mints over a root whose file cannot be read for a reason other than absence", () => {
    // A root whose server-id path is occupied by a DIRECTORY: reading it fails with EISDIR,
    // not ENOENT — minting would report a new identity for a root that still has its id.
    const root = tempRoot();
    try {
      fs.mkdirSync(serverIdPath(root));
      expect(ensureServerId(root)).toBeNull();
      expect(readStoredServerId(root)).toBeNull();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("mints into a root that does not exist yet", () => {
    const root = path.join(tempRoot(), "nested", "root");
    try {
      const id = ensureServerId(root);
      expect(id).not.toBeNull();
      expect(fs.existsSync(serverIdPath(root))).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("readStoredServerId", () => {
  it("answers null for an absent file without creating one", () => {
    const root = tempRoot();
    try {
      expect(readStoredServerId(root)).toBeNull();
      expect(fs.existsSync(serverIdPath(root))).toBe(false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("answers the first line only, trimmed", () => {
    const root = tempRoot();
    try {
      const id = ensureServerId(root);
      fs.writeFileSync(serverIdPath(root), `${id}\ntrailing junk\n`);
      expect(readStoredServerId(root)).toBe(id);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("answers null for a file holding a malformed id", () => {
    const root = tempRoot();
    try {
      fs.writeFileSync(serverIdPath(root), "011111111\n"); // '0' is off-alphabet
      expect(readStoredServerId(root)).toBeNull();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
