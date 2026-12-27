/**
 * Workbench platform interface slicing and compiler-verified `.harness/` check caching.
 *
 * - Given a platform table with unrelated interfaces and types, `sliceWorkbenchTable` reuses
 *   `renderDts` to keep only the requested roots, their transitive `iface` and single-key `$ref`
 *   closures, and the opened slot, preserving full host interfaces when referenced by `slot.code`
 *   and resolving bare manifest references via `extraManifestIfaceKeys`.
 * - Given `.harness/` installed from the slice, `checkWorkbenchIfaces` invokes `ts.createProgram`
 *   once on the first load, creates zero programs on subsequent matching loads (even after
 *   unrelated platform edits), and never caches invalid rendered types (such as `TS2457`).
 * - Given contract drift, in-place platform mutations, tampered `.harness/ifaces.json`, mixed or
 *   legacy `@prismshadow/penguin-server#` keys (`written !== normalizedWritten`), or hash drift,
 *   `checkWorkbenchIfaces` runs `checkIfaces`.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseManifest, type IfaceTable } from "@prismshadow/penguin-core/kernel";
import { renderDts, type IfaceQuestion } from "@prismshadow/penguin-library-http/iface-check";
import {
  checkWorkbenchIfaces,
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

const PEER = "penguin#WorkbenchPeer";
const ALLOWED = [HOST_IFACE, MAIN_IFACE] as const;
const SLOTS = { [WEB_IFACE]: [TABS_SLOT] } as const;
const NOW = new Date("2026-12-27T00:00:00.000Z");
const QUESTIONS: readonly IfaceQuestion[] = [
  { module: "Workbench", direction: "requires", alias: "host", key: HOST_IFACE },
  { module: "Workbench", direction: "provides", alias: "main", key: MAIN_IFACE },
];

function fixture(tag: string): IfaceTable & { hash: string } {
  return {
    hash: `full-${tag}`,
    ifaces: {
      [HOST_IFACE]: {
        name: "WorkbenchHost",
        methods: {
          log: { params: [{ data: "string" }], returns: { void: true } },
          peer: { params: [], returns: { iface: PEER } },
          node: { params: [], returns: { data: { $ref: "penguin#CyclicNode" } } },
        },
        slots: {},
      },
      [PEER]: {
        name: "WorkbenchPeer",
        methods: { ping: { params: [], returns: { data: "boolean" } } },
        slots: {},
      },
      [MAIN_IFACE]: {
        name: "WorkbenchMain",
        methods: {
          handle: {
            params: [{ data: JSON.stringify(tag) }],
            returns: { promise: { data: "number" } },
          },
        },
        slots: {},
      },
      [WEB_IFACE]: {
        name: "WebShell",
        methods: { shellOnly: { params: [], returns: { void: true } } },
        slots: {
          [TABS_SLOT]: {
            data: {
              key: "string",
              renderer: { $ref: "penguin#WorkbenchTabRenderer" },
              "provenance?": { $ref: "string", source: "string" },
            },
          },
          closed: { data: { secret: { $ref: "penguin#ClosedType" } } },
        },
      },
      "penguin#Log": { name: "Log", methods: {}, slots: {} },
      "penguin.server#Unrelated": {
        name: "Unrelated",
        methods: {
          list: { params: [], returns: { data: { $ref: "penguin.server#UnrelatedRow" } } },
        },
        slots: {},
      },
    },
    types: {
      "penguin#CyclicNode": { id: "string", "next?": { $ref: "penguin#CyclicNode" } },
      "penguin#WorkbenchTabRenderer": { iframe: { src: "string" } },
      "penguin#ClosedType": { token: "string" },
      "penguin.server#UnrelatedRow": { id: "string" },
    },
  };
}

function countingCompiler() {
  let count = 0;
  const compiler = {
    ...ts,
    createProgram: (...args: Parameters<typeof ts.createProgram>) => (
      count++,
      ts.createProgram(...args)
    ),
  } as typeof ts;
  return { compiler, programs: () => count };
}

function setupDir(root: string, name: string, sliced: IfaceTable & { hash: string }) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  installHarnessTypes(dir, sliced, ALLOWED, NOW);
  const written = readHarnessTable(dir);
  if (typeof written === "string") throw new Error(written);
  return { dir, written };
}

describe("workbench platform interface slicing and verified check caching", () => {
  let tmpRoot: string;
  beforeAll(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "wb-slice-"));
  });
  afterAll(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("slices roots, single-key $ref closures, and opened slots via renderDts and resolves bare extra keys", () => {
    const full = fixture("slice");
    const sliced = sliceWorkbenchTable(full, ALLOWED, SLOTS);
    expect(Object.keys(sliced.ifaces)).toEqual([HOST_IFACE, MAIN_IFACE, PEER, WEB_IFACE]);
    expect(sliced.ifaces[WEB_IFACE]?.methods).toEqual({});
    expect(Object.keys(sliced.types)).toEqual([
      "penguin#CyclicNode",
      "penguin#WorkbenchTabRenderer",
    ]);
    expect(renderDts(sliced, ALLOWED).text).toBe(renderDts(full, ALLOWED).text);

    const selfCode = structuredClone(full);
    selfCode.ifaces[WEB_IFACE]!.slots[TABS_SLOT]!.code = { iface: WEB_IFACE };
    expect(
      Object.keys(sliceWorkbenchTable(selfCode, ALLOWED, SLOTS).ifaces[WEB_IFACE]?.methods ?? {}),
    ).toEqual(["shellOnly"]);

    const extra = extraManifestIfaceKeys([
      parseManifest({ name: "Workbench", provides: { main: MAIN_IFACE }, children: ["penguin"] }),
      parseManifest({ name: "penguin", provides: { log: "Log" } }),
    ]);
    expect(extra).toEqual(["penguin#Log"]);
    expect(
      sliceWorkbenchTable(full, [...ALLOWED, ...extra], SLOTS).ifaces["penguin#Log"]?.name,
    ).toBe("Log");
  });

  it("runs ts.createProgram once, skips warm hits across unrelated edits, and never caches TS2457 failures", () => {
    const full = fixture("warm");
    const sliced = sliceWorkbenchTable(full, ALLOWED, SLOTS);
    const { dir, written } = setupDir(tmpRoot, "warm", sliced);
    const { compiler, programs } = countingCompiler();

    expect(
      checkWorkbenchIfaces(compiler, dir, sliced, written, written, ALLOWED, QUESTIONS),
    ).toEqual({
      problems: [],
      uncompared: [],
    });
    expect(programs()).toBe(1);

    const unrelated = structuredClone(full);
    unrelated.ifaces["penguin.server#Extra"] = { name: "Extra", methods: {}, slots: {} };
    const resliced = sliceWorkbenchTable(unrelated, ALLOWED, SLOTS);
    expect(resliced.hash).toBe(sliced.hash);
    expect(
      checkWorkbenchIfaces(compiler, dir, resliced, written, written, ALLOWED, QUESTIONS),
    ).toEqual({
      problems: [],
      uncompared: [],
    });
    expect(programs()).toBe(1);

    const badFull = structuredClone(full);
    badFull.ifaces[HOST_IFACE]!.methods["bad"] = {
      params: [{ data: { $ref: "penguin#_string_" } }],
      returns: { void: true },
    };
    badFull.types["penguin#_string_"] = { v: "string" };
    const badSlice = sliceWorkbenchTable(badFull, ALLOWED, SLOTS);
    const bad = setupDir(tmpRoot, "bad-ts2457", badSlice);
    expect(
      checkWorkbenchIfaces(
        compiler,
        bad.dir,
        badSlice,
        bad.written,
        bad.written,
        ALLOWED,
        QUESTIONS,
      ).problems.join("\n"),
    ).toContain("TS2457");
    expect(programs()).toBe(2);
    checkWorkbenchIfaces(compiler, bad.dir, badSlice, bad.written, bad.written, ALLOWED, QUESTIONS);
    expect(programs()).toBe(3);
  });

  it("falls back to checkIfaces on mixed legacy keys, in-place mutations, tampered files, or hash drift", () => {
    const full = fixture("fallback");
    full.ifaces[MAIN_IFACE]!.methods["hostRef"] = { params: [], returns: { iface: HOST_IFACE } };
    const sliced = sliceWorkbenchTable(full, ALLOWED, SLOTS);
    const { dir, written } = setupDir(tmpRoot, "fallback", sliced);
    const { compiler, programs } = countingCompiler();
    const mainOnly: readonly IfaceQuestion[] = [
      { module: "Workbench", direction: "provides", alias: "main", key: MAIN_IFACE },
    ];

    expect(
      checkWorkbenchIfaces(compiler, dir, sliced, written, written, ALLOWED, mainOnly),
    ).toEqual({
      problems: [],
      uncompared: [],
    });
    expect(programs()).toBe(1);

    const mixed: IfaceTable = {
      ifaces: {
        [MAIN_IFACE]: {
          ...written.ifaces[MAIN_IFACE]!,
          methods: {
            ...written.ifaces[MAIN_IFACE]!.methods,
            hostRef: {
              params: [],
              returns: { iface: "@prismshadow/penguin-server#WorkbenchHost" },
            },
          },
        },
        "@prismshadow/penguin-server#WorkbenchHost": written.ifaces[HOST_IFACE]!,
        [PEER]: written.ifaces[PEER]!,
      },
      types: written.types,
    };
    const normMixed = normalizeLegacyHarnessTable(mixed, HOST_IFACE, MAIN_IFACE);
    expect(
      checkWorkbenchIfaces(compiler, dir, sliced, mixed, normMixed, ALLOWED, mainOnly).uncompared,
    ).toHaveLength(1);

    expect(
      checkWorkbenchIfaces(compiler, dir, sliced, written, written, ALLOWED, QUESTIONS),
    ).toEqual({
      problems: [],
      uncompared: [],
    });
    const baseCount = programs();

    const mutated = structuredClone(sliced);
    mutated.ifaces[HOST_IFACE]!.methods["log"]!.params = [{ data: "number" }];
    expect(
      checkWorkbenchIfaces(compiler, dir, mutated, written, written, ALLOWED, QUESTIONS).problems
        .length,
    ).toBeGreaterThan(0);

    const tampered = structuredClone(written);
    tampered.ifaces[HOST_IFACE]!.methods["log"]!.params = [{ data: "number" }];
    expect(
      checkWorkbenchIfaces(compiler, dir, sliced, tampered, tampered, ALLOWED, QUESTIONS).problems
        .length,
    ).toBeGreaterThan(0);

    checkWorkbenchIfaces(
      compiler,
      dir,
      { ...sliced, hash: "other" },
      written,
      written,
      ALLOWED,
      QUESTIONS,
    );
    expect(programs()).toBe(baseCount + 3);
  });
});
