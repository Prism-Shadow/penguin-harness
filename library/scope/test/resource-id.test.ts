import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openBareDatabase, runMigrationPacks, type Db } from "@prismshadow/penguin-library-db";
import {
  decodeScopeSuffix,
  encodeScopeSuffix,
  encodeServerId,
  formatServerPageId,
  generateServerId,
  isValidScopeSuffix,
  parsePageId,
  RESOURCE_SUFFIX_CHARS,
  SCOPE_MIGRATION_PACK,
  ScopeIdsRepo,
  ServerIdentityModule,
} from "../src/index.js";

describe("PRFC-0029 80-bit scope suffix codec", () => {
  it("round-trips edge values including all-zero and leading-zero serverId/entropy", () => {
    const cases: Array<{ serverId: bigint; entropy: number }> = [
      { serverId: 0n, entropy: 0 },
      { serverId: 0n, entropy: 1 },
      { serverId: 1n, entropy: 0 },
      { serverId: 0x0000_0001_0000n, entropy: 0x0000_000f },
      { serverId: 0x0001_0203_0405n, entropy: 0x00ab_cdef },
      { serverId: 0x8000_0000_0000n, entropy: 0x8000_0001 },
      { serverId: 0xffff_ffff_ffffn, entropy: 0xffff_ffff },
    ];
    for (const c of cases) {
      const serverText = encodeServerId(c.serverId);
      const suffix = encodeScopeSuffix(serverText, c.entropy);
      expect(suffix).toHaveLength(RESOURCE_SUFFIX_CHARS);
      expect(isValidScopeSuffix(suffix)).toBe(true);

      const decoded = decodeScopeSuffix(suffix);
      expect(decoded.serverId).toBe(serverText);
      expect(decoded.serverIdNum).toBe(Number(c.serverId));
      expect(decoded.entropy).toBe(c.entropy);
      expect(decoded.entropyHex).toBe(c.entropy.toString(16).padStart(8, "0"));

      const pageId = formatServerPageId("2026-12-14", suffix);
      expect(pageId).toBe(`page-2026-12-14-${suffix}`);
      expect(parsePageId(pageId)).toEqual({
        localDate: "2026-12-14",
        suffix,
        ...decoded,
      });
    }
    expect(encodeScopeSuffix(0, 0)).toBe("1".repeat(RESOURCE_SUFFIX_CHARS));
  });

  it("distinguishes multiple servers with identical entropy and decodes each serverId", () => {
    const serverA = encodeServerId(0x0102_0304_0506n);
    const serverB = encodeServerId(0x0a0b_0c0d_0e0fn);
    const sharedEntropy = 0x00de_ad01;
    const pageA = formatServerPageId("2026-12-14", encodeScopeSuffix(serverA, sharedEntropy));
    const pageB = formatServerPageId("2026-12-14", encodeScopeSuffix(serverB, sharedEntropy));
    expect(pageA).not.toBe(pageB);
    expect(parsePageId(pageA)?.serverId).toBe(serverA);
    expect(parsePageId(pageB)?.serverId).toBe(serverB);
    expect(parsePageId(pageA)?.entropyHex).toBe("00dead01");
    expect(parsePageId(pageB)?.entropyHex).toBe("00dead01");
  });

  it("rejects malformed suffixes, 80-bit overflows, non-Base58 server strings, and legacy page ids", () => {
    expect(isValidScopeSuffix("short")).toBe(false);
    expect(isValidScopeSuffix("1".repeat(13))).toBe(false);
    expect(isValidScopeSuffix("1".repeat(15))).toBe(false);
    expect(isValidScopeSuffix("0" + "1".repeat(13))).toBe(false);
    expect(isValidScopeSuffix("z".repeat(14))).toBe(false);
    expect(() => encodeScopeSuffix("not-a-server-id", 1)).toThrow(RangeError);
    expect(() => encodeScopeSuffix(0, -1)).toThrow(RangeError);
    expect(() => encodeScopeSuffix(0, 0x1_0000_0000)).toThrow(RangeError);
    expect(parsePageId("page-2026-12-14-09-05-07-abcdef12")).toBeNull();
    expect(parsePageId(`page-2026-12-14-${"z".repeat(14)}`)).toBeNull();
  });
});

describe("ScopeIdsRepo durable per-day reservation on web.db", () => {
  function bootIds(root: string, dbPath: string, nextEntropy?: () => number) {
    const raw = openBareDatabase(dbPath);
    runMigrationPacks(raw, [SCOPE_MIGRATION_PACK]);
    const db: Db = { prepare: raw.prepare.bind(raw), exec: raw.exec.bind(raw) };
    const idMod = new ServerIdentityModule();
    Object.assign(idMod, { db, dataRoot: { root } });
    idMod.setup();
    const ids = new ScopeIdsRepo(nextEntropy);
    Object.assign(ids, { db, identity: idMod.identity });
    return {
      ids,
      serverId: idMod.identity.serverId,
      raw,
      dispose: () => {
        try {
          raw.close();
        } catch {}
      },
    };
  }

  it("retries on collision, preserves reservations across DB reopen and overlapping writers, and allows same entropy on a new date", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-scope-ids-"));
    const dbPath = path.join(root, "web.db");
    try {
      // 1. Collision retry within one process.
      const seq1 = [0x11223344, 0x11223344, 0x55667788];
      let i1 = 0;
      const first = bootIds(root, dbPath, () => seq1[i1++]!);
      const s1 = first.ids.allocateSuffix("page", "2026-12-14");
      const s2 = first.ids.allocateSuffix("page", "2026-12-14");
      expect(s1).not.toBe(s2);
      expect(decodeScopeSuffix(s1)).toMatchObject({
        serverId: first.serverId,
        entropy: 0x11223344,
        entropyHex: "11223344",
      });
      expect(decodeScopeSuffix(s2)).toMatchObject({
        serverId: first.serverId,
        entropy: 0x55667788,
        entropyHex: "55667788",
      });
      expect(i1).toBe(3);

      // 2. Overlapping second writer on the same web.db sees committed reservations and retries.
      const seqOverlap = [0x55667788, 0x778899aa];
      let iOverlap = 0;
      const overlap = bootIds(root, dbPath, () => seqOverlap[iOverlap++]!);
      try {
        const s3 = overlap.ids.allocateSuffix("page", "2026-12-14");
        expect(decodeScopeSuffix(s3)).toMatchObject({
          serverId: first.serverId,
          entropy: 0x778899aa,
        });
        expect(iOverlap).toBe(2);
      } finally {
        overlap.dispose();
      }
      first.dispose();

      // 3. Reopen preserves all prior reservations and retries past them; a new local calendar date
      //    can allocate independently while old reservations remain in web.db.
      const seqReopen = [0x11223344, 0x55667788, 0x778899aa, 0x99aabbcc, 0x11223344];
      let iReopen = 0;
      const reopened = bootIds(root, dbPath, () => seqReopen[iReopen++]!);
      try {
        expect(reopened.serverId).toBe(first.serverId);
        const s4 = reopened.ids.allocateSuffix("page", "2026-12-14");
        expect(decodeScopeSuffix(s4).entropy).toBe(0x99aabbcc);
        const nextDay = reopened.ids.allocateSuffix("page", "2026-12-15");
        expect(decodeScopeSuffix(nextDay).entropy).toBe(0x11223344);
        const count = reopened.raw
          .prepare("SELECT COUNT(*) AS n FROM scope_id_reservations")
          .get() as { n: number };
        expect(Number(count.n)).toBe(5);
      } finally {
        reopened.dispose();
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("never falls back on missing identity and never swallows real SQLite errors", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-scope-ids-err-"));
    const dbPath = path.join(root, "web.db");
    try {
      const booted = bootIds(root, dbPath, () => 0x01020304);
      // Exhaustion throws cleanly rather than looping forever.
      booted.ids.allocateSuffix("page", "2026-12-14");
      expect(() => booted.ids.allocateSuffix("page", "2026-12-14")).toThrow(
        /failed to allocate unique suffix/,
      );

      // Closed database error propagates immediately (not treated as a conflict).
      booted.raw.close();
      expect(() => booted.ids.allocateSuffix("page", "2026-12-14")).toThrow();

      // Missing identity refuses instead of inventing a fallback.
      const raw2 = openBareDatabase(":memory:");
      try {
        runMigrationPacks(raw2, [SCOPE_MIGRATION_PACK]);
        const missingIdentity = new ScopeIdsRepo();
        Object.assign(missingIdentity, {
          db: { prepare: raw2.prepare.bind(raw2), exec: raw2.exec.bind(raw2) },
          identity: undefined,
        });
        expect(() => missingIdentity.allocateSuffix("page", "2026-12-14")).toThrow(
          /ServerIdentity is required/,
        );
      } finally {
        raw2.close();
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("allocates unique random suffixes with default crypto entropy", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-scope-ids-rand-"));
    const dbPath = path.join(root, "web.db");
    const booted = bootIds(root, dbPath);
    try {
      const seen = new Set<string>();
      for (let i = 0; i < 16; i++) {
        const suffix = booted.ids.allocateSuffix("page", "2026-12-14");
        expect(decodeScopeSuffix(suffix).serverId).toBe(booted.serverId);
        seen.add(suffix);
      }
      expect(seen.size).toBe(16);
      // Sanity check unrelated serverId helper remains valid.
      expect(encodeServerId(generateServerId())).toHaveLength(9);
    } finally {
      booted.dispose();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
