/**
 * Workbench platform interface slicing and compiler-verified `.harness/` check caching.
 *
 * - Given a platform interface table with unrelated interfaces and types, when sliced for the
 *   workbench roots (`WorkbenchHost`, `WorkbenchMain`, and `WebShell.slots.sessionTabs`), only
 *   those roots, their transitive `iface` and single-key `$ref` closures, and the opened slot
 *   remain; multi-key data objects carrying a literal `$ref` field stay plain data, a slot whose
 *   `code` references its own host interface preserves the full host declaration, and unqualified
 *   manifest interface names (e.g. module `penguin` providing `Log`) resolve to `penguin#Log` for
 *   on-demand slice expansion.
 * - Given a malformed table, a missing interface, a missing `$ref` type, a missing slot host or
 *   slot, or an `Object.prototype` key (`toString`), slicing refuses with a clear error.
 * - Given `.harness/` installed from the slice, `checkWorkbenchIfaces` invokes `ts.createProgram`
 *   once on the first load and creates zero compiler programs on subsequent matching loads — even
 *   after unrelated platform interfaces change — while rejecting invalid rendered declarations
 *   (such as `TS2457` reserved type alias names) on first install and every reload.
 * - Given any contract drift or unverified input — in-place mutation of the platform table, a
 *   changed host method or opened slot, an extra manifest key, a tampered `.harness/ifaces.json`
 *   (or non-object `ifaces` / `types`), legacy or mixed `@prismshadow/penguin-server#` keys in
 *   `.harness/ifaces.json` (`written !== normalizedWritten`), a pre-slice full-table hash or
 *   missing `harness.json`, a platform table without `hash`, empty questions, or an unrenderable
 *   type expression — caching does not short-circuit and loading runs `checkIfaces`.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseManifest, type IfaceTable } from "@prismshadow/penguin-core/kernel";
import { renderDts, type IfaceQuestion } from "@prismshadow/penguin-library-http/iface-check";
import {
  canSkipIfaceCheck,
  checkWorkbenchIfaces,
  HARNESS_DIR,
  installHarnessTypes,
  readHarnessTable,
  sliceWorkbenchTable,
} from "../src/harness-types.js";
import {
  extraManifestIfaceKeys,
  HOST_IFACE,
  MAIN_IFACE,
  TABS_SLOT,
  WEB_IFACE,
} from "../src/service.js";
import { normalizeLegacyHarnessTable } from "../src/workbench-compat.js";

const HELPER_IFACE = "penguin#WorkbenchPeer";

function makeFullFixture(tag = "default"): IfaceTable & { hash: string } {
  const sharedRef = { $ref: "penguin#CyclicNode" };
  return {
    hash: `full-table-sha256-${tag}`,
    ifaces: {
      [HOST_IFACE]: {
        name: "WorkbenchHost",
        methods: {
          log: { params: [{ data: "string" }], returns: { void: true } },
          peer: { params: [], returns: { iface: HELPER_IFACE } },
          readNode: { params: [{ data: sharedRef }], returns: { data: sharedRef } },
        },
        fields: { pageId: { data: "string" } },
        slots: {},
      },
      [HELPER_IFACE]: {
        name: "WorkbenchPeer",
        methods: { ping: { params: [], returns: { promise: { data: "boolean" } } } },
        slots: {},
      },
      [MAIN_IFACE]: {
        name: "WorkbenchMain",
        methods: {
          handle: {
            params: [
              {
                object: {
                  path: { data: "string" },
                  tag: { data: JSON.stringify(tag) },
                  body: { data: "unknown" },
                },
              },
            ],
            returns: {
              promise: {
                object: { status: { data: "number" }, body: { data: "unknown" } },
                optional: ["status", "body"],
              },
            },
          },
        },
        slots: {},
      },
      [WEB_IFACE]: {
        name: "WebShell",
        methods: { unusedMethod: { params: [], returns: { void: true } } },
        slots: {
          [TABS_SLOT]: {
            data: {
              key: "string",
              renderer: { $ref: "penguin#WorkbenchTabRenderer" },
              // Multi-key object with a literal `$ref` field is ordinary data, not a type reference.
              "provenance?": { $ref: "string", source: "string" },
            },
          },
          closedSlot: {
            data: { secret: { $ref: "penguin#ClosedSlotType" } },
          },
        },
      },
      "penguin#Log": {
        name: "Log",
        methods: { line: { params: [{ data: "string" }], returns: { void: true } } },
        slots: {},
      },
      "penguin.server#UnrelatedService": {
        name: "UnrelatedService",
        methods: {
          list: { params: [], returns: { data: { $ref: "penguin.server#UnrelatedRow" } } },
        },
        slots: {},
      },
    },
    types: {
      "penguin#CyclicNode": {
        id: "string",
        "next?": { $ref: "penguin#CyclicNode" },
      },
      "penguin#WorkbenchTabRenderer": {
        iframe: { src: "string" },
      },
      "penguin#ClosedSlotType": { token: "string" },
      "penguin.server#UnrelatedRow": { id: "string" },
    },
  };
}

function countingCompiler(): { compiler: typeof ts; programs: () => number } {
  let count = 0;
  const compiler = {
    ...ts,
    createProgram: (...args: Parameters<typeof ts.createProgram>) => {
      count++;
      return ts.createProgram(...args);
    },
  } as typeof ts;
  return { compiler, programs: () => count };
}

const BASE_QUESTIONS: readonly IfaceQuestion[] = [
  { module: "Workbench", direction: "requires", alias: "host", key: HOST_IFACE },
  { module: "Workbench", direction: "provides", alias: "main", key: MAIN_IFACE },
];

const ALLOWED_KEYS = [HOST_IFACE, MAIN_IFACE] as const;

describe("workbench platform interface slicing and verified check caching", () => {
  let tmpRoot: string;

  beforeAll(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "workbench-harness-types-"));
  });

  afterAll(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("extracts requested roots, single-key $ref closures, slot projections, and unqualified extra manifest keys", () => {
    const full = makeFullFixture("slice");
    const sliced = sliceWorkbenchTable(full, {
      ifaces: ALLOWED_KEYS,
      slots: { [WEB_IFACE]: [TABS_SLOT] },
    });

    expect(Object.keys(sliced.ifaces)).toEqual([HOST_IFACE, MAIN_IFACE, HELPER_IFACE, WEB_IFACE]);
    expect(sliced.ifaces[WEB_IFACE]?.methods).toEqual({});
    expect(Object.keys(sliced.ifaces[WEB_IFACE]?.slots ?? {})).toEqual([TABS_SLOT]);
    expect(Object.keys(sliced.types)).toEqual([
      "penguin#CyclicNode",
      "penguin#WorkbenchTabRenderer",
    ]);

    const fromFull = renderDts(full, ALLOWED_KEYS);
    const fromSlice = renderDts(sliced, ALLOWED_KEYS);
    expect(fromSlice.text).toBe(fromFull.text);
    expect(fromSlice.slice).toEqual(fromFull.slice);

    // If an opened slot's `code` references its own host interface, the full interface is kept.
    const selfSlotFull = structuredClone(full);
    selfSlotFull.ifaces[WEB_IFACE]!.slots[TABS_SLOT]!.code = { iface: WEB_IFACE };
    const selfSlotSliced = sliceWorkbenchTable(selfSlotFull, {
      ifaces: ALLOWED_KEYS,
      slots: { [WEB_IFACE]: [TABS_SLOT] },
    });
    expect(Object.keys(selfSlotSliced.ifaces[WEB_IFACE]?.methods ?? {})).toEqual(["unusedMethod"]);

    // A child module named `penguin` providing unqualified `Log` resolves to `penguin#Log` and expands the slice.
    const manifests = [
      parseManifest({
        name: "Workbench",
        requires: { host: { iface: HOST_IFACE, from: "Host" } },
        provides: { main: MAIN_IFACE },
        children: ["penguin"],
      }),
      parseManifest({
        name: "penguin",
        provides: { log: "Log" },
      }),
    ];
    const extra = extraManifestIfaceKeys(manifests);
    expect(extra).toEqual(["penguin#Log"]);
    const expanded = sliceWorkbenchTable(full, {
      ifaces: [...ALLOWED_KEYS, ...extra.filter((k) => Object.hasOwn(full.ifaces, k))],
      slots: { [WEB_IFACE]: [TABS_SLOT] },
    });
    expect(expanded.ifaces["penguin#Log"]?.name).toBe("Log");
  });

  it("refuses malformed tables, missing interfaces or types, missing slots, and prototype keys", () => {
    const full = makeFullFixture("errors");
    expect(() => sliceWorkbenchTable(null, { ifaces: ALLOWED_KEYS })).toThrow(
      /missing required ifaces or types/,
    );
    expect(() => sliceWorkbenchTable(full, { ifaces: ["penguin#Missing"] })).toThrow(
      /missing or has invalid interface 'penguin#Missing'/,
    );
    expect(() => sliceWorkbenchTable(full, { ifaces: ["toString"] })).toThrow(
      /missing or has invalid interface 'toString'/,
    );
    expect(() =>
      sliceWorkbenchTable(full, { ifaces: ALLOWED_KEYS, slots: { [WEB_IFACE]: ["noSuchSlot"] } }),
    ).toThrow(/missing or has invalid slot 'penguin\.server#WebShell\.noSuchSlot'/);

    const brokenRef = structuredClone(full);
    delete brokenRef.types["penguin#CyclicNode"];
    expect(() => sliceWorkbenchTable(brokenRef, { ifaces: ALLOWED_KEYS })).toThrow(
      /missing referenced type 'penguin#CyclicNode'/,
    );
  });

  it("runs ts.createProgram once, creates zero programs on warm hits, and never caches TS2457 invalid types", () => {
    const full = makeFullFixture("warm-hit");
    const sliced = sliceWorkbenchTable(full, {
      ifaces: ALLOWED_KEYS,
      slots: { [WEB_IFACE]: [TABS_SLOT] },
    });
    const dir = path.join(tmpRoot, "hit");
    fs.mkdirSync(dir, { recursive: true });
    installHarnessTypes(dir, sliced, ALLOWED_KEYS, new Date("2026-12-27T00:00:00.000Z"));
    const written = readHarnessTable(dir);
    if (typeof written === "string") throw new Error(written);

    const { compiler, programs } = countingCompiler();
    expect(canSkipIfaceCheck(compiler, dir, sliced, written, ALLOWED_KEYS, BASE_QUESTIONS)).toBe(
      false,
    );

    // Cold load #1 runs ts.createProgram once and records the verified declaration tuple.
    expect(
      checkWorkbenchIfaces(compiler, dir, sliced, written, written, ALLOWED_KEYS, BASE_QUESTIONS),
    ).toEqual({ problems: [], uncompared: [] });
    expect(programs()).toBe(1);

    // Warm load #2 skips ts.createProgram completely — even after unrelated platform changes.
    const editedPlatform = structuredClone(full);
    editedPlatform.hash = "another-full-hash";
    editedPlatform.ifaces["penguin.server#Another"] = {
      name: "Another",
      methods: {},
      slots: {},
    };
    const resliced = sliceWorkbenchTable(editedPlatform, {
      ifaces: ALLOWED_KEYS,
      slots: { [WEB_IFACE]: [TABS_SLOT] },
    });
    expect(resliced.hash).toBe(sliced.hash);
    expect(
      checkWorkbenchIfaces(compiler, dir, resliced, written, written, ALLOWED_KEYS, BASE_QUESTIONS),
    ).toEqual({ problems: [], uncompared: [] });
    expect(programs()).toBe(1);

    // Invalid rendered type alias (`_string_` -> `export type string = ...`, TS2457) fails on first install and never caches.
    const badAliasFull = structuredClone(full);
    badAliasFull.ifaces[HOST_IFACE]!.methods["badAlias"] = {
      params: [{ data: { $ref: "penguin#_string_" } }],
      returns: { void: true },
    };
    badAliasFull.types["penguin#_string_"] = { value: "string" };
    const badAliasSlice = sliceWorkbenchTable(badAliasFull, {
      ifaces: ALLOWED_KEYS,
      slots: { [WEB_IFACE]: [TABS_SLOT] },
    });
    const badAliasDir = path.join(tmpRoot, "bad-alias");
    fs.mkdirSync(badAliasDir, { recursive: true });
    installHarnessTypes(
      badAliasDir,
      badAliasSlice,
      ALLOWED_KEYS,
      new Date("2026-12-27T00:00:00.000Z"),
    );
    const badAliasWritten = readHarnessTable(badAliasDir);
    if (typeof badAliasWritten === "string") throw new Error(badAliasWritten);
    const badFit = checkWorkbenchIfaces(
      compiler,
      badAliasDir,
      badAliasSlice,
      badAliasWritten,
      badAliasWritten,
      ALLOWED_KEYS,
      BASE_QUESTIONS,
    );
    expect(badFit.problems.join("\n")).toContain("TS2457");
    expect(programs()).toBe(2);
    expect(
      canSkipIfaceCheck(
        compiler,
        badAliasDir,
        badAliasSlice,
        badAliasWritten,
        ALLOWED_KEYS,
        BASE_QUESTIONS,
      ),
    ).toBe(false);
  });

  it("misses cache on mixed legacy normalization, in-place mutations, contract drift, tampered files, or unrenderable types", () => {
    const full = makeFullFixture("adversarial");
    const sliced = sliceWorkbenchTable(full, {
      ifaces: ALLOWED_KEYS,
      slots: { [WEB_IFACE]: [TABS_SLOT] },
    });
    const dir = path.join(tmpRoot, "adversarial");
    fs.mkdirSync(dir, { recursive: true });
    installHarnessTypes(dir, sliced, ALLOWED_KEYS, new Date("2026-12-27T00:00:00.000Z"));
    const written = readHarnessTable(dir);
    if (typeof written === "string") throw new Error(written);
    checkWorkbenchIfaces(ts, dir, sliced, written, written, ALLOWED_KEYS, BASE_QUESTIONS);
    expect(canSkipIfaceCheck(ts, dir, sliced, written, ALLOWED_KEYS, BASE_QUESTIONS)).toBe(true);

    // 1. Warm-cache mixed-key legacy table (`written !== normalizedWritten`) must NOT bypass checkIfaces.
    const refPlatformFull = makeFullFixture("mixed-legacy");
    refPlatformFull.ifaces[MAIN_IFACE]!.methods["hostRef"] = {
      params: [],
      returns: { iface: HOST_IFACE },
    };
    const refSliced = sliceWorkbenchTable(refPlatformFull, {
      ifaces: ALLOWED_KEYS,
      slots: { [WEB_IFACE]: [TABS_SLOT] },
    });
    const refCleanDir = path.join(tmpRoot, "mixed-clean");
    fs.mkdirSync(refCleanDir, { recursive: true });
    installHarnessTypes(refCleanDir, refSliced, ALLOWED_KEYS, new Date("2026-12-27T00:00:00.000Z"));
    const refCleanWritten = readHarnessTable(refCleanDir);
    if (typeof refCleanWritten === "string") throw new Error(refCleanWritten);
    const mainOnlyQuestions: readonly IfaceQuestion[] = [
      { module: "Workbench", direction: "provides", alias: "main", key: MAIN_IFACE },
    ];
    // Warm the cache on main-only clean load.
    expect(
      checkWorkbenchIfaces(
        ts,
        refCleanDir,
        refSliced,
        refCleanWritten,
        refCleanWritten,
        ALLOWED_KEYS,
        mainOnlyQuestions,
      ),
    ).toEqual({ problems: [], uncompared: [] });

    // Mixed table: canonical WorkbenchMain referencing legacy `@prismshadow/penguin-server#WorkbenchHost` + legacy entry.
    const mixedWritten: IfaceTable = {
      ifaces: {
        [MAIN_IFACE]: {
          ...refCleanWritten.ifaces[MAIN_IFACE]!,
          methods: {
            ...refCleanWritten.ifaces[MAIN_IFACE]!.methods,
            hostRef: {
              params: [],
              returns: { iface: "@prismshadow/penguin-server#WorkbenchHost" },
            },
          },
        },
        "@prismshadow/penguin-server#WorkbenchHost": refCleanWritten.ifaces[HOST_IFACE]!,
        [HELPER_IFACE]: refCleanWritten.ifaces[HELPER_IFACE]!,
      },
      types: refCleanWritten.types,
    };
    const normalizedMixed = normalizeLegacyHarnessTable(mixedWritten, HOST_IFACE, MAIN_IFACE);
    expect(normalizedMixed).not.toBe(mixedWritten);
    expect(
      canSkipIfaceCheck(
        ts,
        refCleanDir,
        refSliced,
        mixedWritten,
        ALLOWED_KEYS,
        mainOnlyQuestions,
        normalizedMixed,
      ),
    ).toBe(false);
    expect(
      checkWorkbenchIfaces(
        ts,
        refCleanDir,
        refSliced,
        mixedWritten,
        normalizedMixed,
        ALLOWED_KEYS,
        mainOnlyQuestions,
      ).uncompared.length,
    ).toBe(1);

    // 2. In-place mutation of the same platform object without changing platform.hash.
    const mutablePlatform = structuredClone(sliced);
    expect(canSkipIfaceCheck(ts, dir, mutablePlatform, written, ALLOWED_KEYS, BASE_QUESTIONS)).toBe(
      true,
    );
    mutablePlatform.ifaces[HOST_IFACE]!.methods["log"]!.params = [{ data: "number" }];
    expect(canSkipIfaceCheck(ts, dir, mutablePlatform, written, ALLOWED_KEYS, BASE_QUESTIONS)).toBe(
      false,
    );
    expect(
      checkWorkbenchIfaces(ts, dir, mutablePlatform, written, written, ALLOWED_KEYS, BASE_QUESTIONS)
        .problems.length,
    ).toBeGreaterThan(0);

    // 3. Opened WebShell.sessionTabs slot schema changed.
    const slotChangedFull = structuredClone(full);
    (slotChangedFull.ifaces[WEB_IFACE]!.slots[TABS_SLOT]!.data as Record<string, unknown>)[
      "badge?"
    ] = "string";
    const slotChangedSlice = sliceWorkbenchTable(slotChangedFull, {
      ifaces: ALLOWED_KEYS,
      slots: { [WEB_IFACE]: [TABS_SLOT] },
    });
    expect(
      canSkipIfaceCheck(ts, dir, slotChangedSlice, written, ALLOWED_KEYS, BASE_QUESTIONS),
    ).toBe(false);

    // 4. Manifest asks for an extra key outside [HOST_IFACE, MAIN_IFACE].
    const extraQuestions: IfaceQuestion[] = [
      ...BASE_QUESTIONS,
      {
        module: "Workbench",
        direction: "requires",
        alias: "extra",
        key: "penguin.server#UnrelatedService",
      },
    ];
    expect(canSkipIfaceCheck(ts, dir, sliced, written, ALLOWED_KEYS, extraQuestions)).toBe(false);

    // 5. Tampered .harness/ifaces.json on disk while harness.json stays intact, plus bad JSON shapes.
    const tampered = structuredClone(written);
    tampered.ifaces[HOST_IFACE]!.methods["log"]!.params = [{ data: "number" }];
    expect(canSkipIfaceCheck(ts, dir, sliced, tampered, ALLOWED_KEYS, BASE_QUESTIONS)).toBe(false);

    const badIfacesDir = path.join(tmpRoot, "bad-ifaces");
    fs.mkdirSync(path.join(badIfacesDir, HARNESS_DIR), { recursive: true });
    fs.writeFileSync(path.join(badIfacesDir, HARNESS_DIR, "ifaces.json"), '{"ifaces":[]}\n');
    expect(typeof readHarnessTable(badIfacesDir)).toBe("string");

    const badTypesDir = path.join(tmpRoot, "bad-types");
    fs.mkdirSync(path.join(badTypesDir, HARNESS_DIR), { recursive: true });
    fs.writeFileSync(
      path.join(badTypesDir, HARNESS_DIR, "ifaces.json"),
      '{"ifaces":{},"types":[]}\n',
    );
    expect(typeof readHarnessTable(badTypesDir)).toBe("string");

    // 6. Legacy @prismshadow/penguin-server# keys in .harness/ifaces.json.
    const legacyWritten: IfaceTable = {
      ifaces: {
        "@prismshadow/penguin-server#WorkbenchHost": written.ifaces[HOST_IFACE]!,
        "@prismshadow/penguin-server#WorkbenchMain": written.ifaces[MAIN_IFACE]!,
      },
      types: written.types,
    };
    const normalizedLegacy = normalizeLegacyHarnessTable(legacyWritten, HOST_IFACE, MAIN_IFACE);
    expect(
      canSkipIfaceCheck(
        ts,
        dir,
        sliced,
        legacyWritten,
        ALLOWED_KEYS,
        BASE_QUESTIONS,
        normalizedLegacy,
      ),
    ).toBe(false);

    // 7. Pre-slice full-table hash in harness.json, or missing harness.json on an otherwise matching dir.
    const preSliceDir = path.join(tmpRoot, "pre-slice");
    fs.mkdirSync(preSliceDir, { recursive: true });
    installHarnessTypes(preSliceDir, full, ALLOWED_KEYS, new Date("2026-12-27T00:00:00.000Z"));
    const preSliceWritten = readHarnessTable(preSliceDir);
    if (typeof preSliceWritten === "string") throw new Error(preSliceWritten);
    expect(
      canSkipIfaceCheck(ts, preSliceDir, sliced, preSliceWritten, ALLOWED_KEYS, BASE_QUESTIONS),
    ).toBe(false);

    const missingMetaDir = path.join(tmpRoot, "missing-meta");
    fs.mkdirSync(missingMetaDir, { recursive: true });
    installHarnessTypes(missingMetaDir, sliced, ALLOWED_KEYS, new Date("2026-12-27T00:00:00.000Z"));
    expect(
      canSkipIfaceCheck(ts, missingMetaDir, sliced, written, ALLOWED_KEYS, BASE_QUESTIONS),
    ).toBe(true);
    fs.rmSync(path.join(missingMetaDir, HARNESS_DIR, "harness.json"));
    expect(
      canSkipIfaceCheck(ts, missingMetaDir, sliced, written, ALLOWED_KEYS, BASE_QUESTIONS),
    ).toBe(false);

    // 8. Platform table missing hash, or empty questions.
    expect(
      canSkipIfaceCheck(
        ts,
        dir,
        { ifaces: sliced.ifaces, types: sliced.types },
        written,
        ALLOWED_KEYS,
        BASE_QUESTIONS,
      ),
    ).toBe(false);
    expect(canSkipIfaceCheck(ts, dir, sliced, written, ALLOWED_KEYS, [])).toBe(false);

    // 9. Matching platform and written tables containing an unrenderable expression fail renderDts and fall back.
    const unrenderable: IfaceTable & { hash: string } = {
      hash: "unrenderable-hash",
      ifaces: {
        ...sliced.ifaces,
        [HOST_IFACE]: {
          name: "WorkbenchHost",
          methods: { bad: { params: [{ data: "string >= 1" }], returns: { void: true } } },
          slots: {},
        },
      },
      types: sliced.types,
    };
    const unrenderableDir = path.join(tmpRoot, "unrenderable");
    fs.mkdirSync(path.join(unrenderableDir, HARNESS_DIR), { recursive: true });
    fs.writeFileSync(
      path.join(unrenderableDir, HARNESS_DIR, "harness.json"),
      JSON.stringify({ ifaces: unrenderable.hash }),
    );
    expect(
      canSkipIfaceCheck(
        ts,
        unrenderableDir,
        unrenderable,
        unrenderable,
        ALLOWED_KEYS,
        BASE_QUESTIONS,
      ),
    ).toBe(false);
  });
});
