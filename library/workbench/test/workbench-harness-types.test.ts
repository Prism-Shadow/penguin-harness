/**
 * Workbench platform interface slicing and compiler-verified `.harness/` check caching.
 *
 * - Given a platform table with unrelated interfaces and types, `sliceWorkbenchTable` and
 *   `createWorkbenchPlatformTable` keep only the requested roots, their transitive `iface` and
 *   single-key `$ref` closures (including cyclic `$ref`s in `slot.data` and slot `$ref`/`code`
 *   dependencies on retained full interfaces), and the opened slot, while falling back to the
 *   unhashed full table when an extra interface contains an expression `renderDts` cannot render.
 * - Given `.harness/` installed from the slice, `checkWorkbenchIfaces` invokes `ts.createProgram`
 *   once on the first load, creates zero programs on subsequent matching loads (even after
 *   unrelated platform edits), and never caches invalid rendered types (such as `TS2457`).
 * - Given legacy `@prismshadow/penguin-server#` keys (`written !== normalizedWritten`), changed
 *   ordered questions or empty `allowedKeys`, in-place platform mutations, tampered on-disk
 *   `.harness/ifaces.json`, or `.harness/harness.json` hash drift, `checkWorkbenchIfaces` runs
 *   `checkIfaces`.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkTree, parseManifest, type IfaceTable } from "@prismshadow/penguin-core/kernel";
import {
  IfaceRenderError,
  renderDts,
  type IfaceQuestion,
} from "@prismshadow/penguin-library-http/iface-check";
import {
  checkWorkbenchIfaces,
  createWorkbenchPlatformTable,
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
              "cycle?": { $ref: "penguin#SlotCycle" },
              "provenance?": { $ref: "string", source: "string" },
            },
          },
          closed: { data: { secret: { $ref: "penguin#ClosedType" } } },
        },
      },
      "penguin#AppSeeds": {
        name: "AppSeeds",
        methods: { seedProject: { params: [{ data: "string" }], returns: { void: true } } },
        slots: { appSeeds: { data: { app: { $ref: "penguin#AppSeedId" } } } },
      },
      "penguin#Epsilon": {
        name: "Epsilon",
        methods: { epsilon: { params: [], returns: { data: "1e-7" } } },
        slots: {},
      },
      "penguin#RefFieldSlot": {
        name: "RefFieldSlot",
        methods: { ping: { params: [], returns: { void: true } } },
        slots: { meta: { data: { ref: { $ref: "string" } } } },
      },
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
      "penguin#SlotCycle": { label: "string", "next?": { $ref: "penguin#SlotCycle" } },
      "penguin#WorkbenchTabRenderer": { iframe: { src: "string" } },
      "penguin#ClosedType": { token: "string" },
      "penguin#AppSeedId": "string",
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

  it("slices roots, slot-only $ref cycles, and retained full-interface slot closures, and falls back on unrenderable extra interfaces", () => {
    const full = fixture("slice");
    const sliced = sliceWorkbenchTable(full, ALLOWED, SLOTS);
    expect(Object.keys(sliced.ifaces)).toEqual([HOST_IFACE, MAIN_IFACE, PEER, WEB_IFACE]);
    expect(sliced.ifaces[WEB_IFACE]?.methods).toEqual({});
    expect(Object.keys(sliced.types)).toEqual([
      "penguin#CyclicNode",
      "penguin#SlotCycle",
      "penguin#WorkbenchTabRenderer",
    ]);
    expect(renderDts(sliced, ALLOWED).text).toBe(renderDts(full, ALLOWED).text);

    const selfCode = structuredClone(full);
    selfCode.ifaces[WEB_IFACE]!.slots[TABS_SLOT]!.code = { iface: WEB_IFACE };
    const selfSliced = sliceWorkbenchTable(selfCode, ALLOWED, SLOTS);
    expect(Object.keys(selfSliced.ifaces[WEB_IFACE]?.methods ?? {})).toEqual(["shellOnly"]);
    expect(selfSliced.types["penguin#ClosedType"]).toEqual({ token: "string" });

    const provider = createWorkbenchPlatformTable(full, ALLOWED, SLOTS);
    const base = provider.table();
    expect(Object.hasOwn(base, "hash")).toBe(true);

    const seedRoot = parseManifest({
      name: "Workbench",
      provides: { main: MAIN_IFACE },
      children: ["penguin", "Consumer"],
    });
    const seedHost = parseManifest({ name: "penguin", provides: { seeds: "AppSeeds" } });
    const seedOk = parseManifest({
      name: "Consumer",
      contributes: { "penguin.appSeeds": [{ id: "ok", app: "demo" }] },
    });
    const seedBad = parseManifest({
      name: "Consumer",
      contributes: { "penguin.appSeeds": [{ id: "bad", app: 42 }] },
    });
    const seedExtra = extraManifestIfaceKeys([seedRoot, seedHost, seedBad]);
    expect(seedExtra).toEqual(["penguin#AppSeeds"]);
    const expanded = provider.table(seedExtra);
    expect(expanded.types["penguin#AppSeedId"]).toBe("string");
    expect(
      checkTree(
        {
          manifest: seedRoot,
          children: [
            { manifest: seedHost, children: [] },
            { manifest: seedOk, children: [] },
          ],
        },
        expanded,
      ).problems,
    ).toEqual([]);
    expect(
      checkTree(
        {
          manifest: seedRoot,
          children: [
            { manifest: seedHost, children: [] },
            { manifest: seedBad, children: [] },
          ],
        },
        expanded,
      ).problems,
    ).toContainEqual(expect.objectContaining({ kind: "bad-contribution" }));

    expect(() => sliceWorkbenchTable(full, [...ALLOWED, "penguin#RefFieldSlot"], SLOTS)).toThrow(
      IfaceRenderError,
    );
    const refFieldFallback = provider.table(["penguin#RefFieldSlot"]);
    expect(Object.hasOwn(refFieldFallback, "hash")).toBe(false);
    expect(refFieldFallback.ifaces["penguin#RefFieldSlot"]?.name).toBe("RefFieldSlot");
    expect(provider.table()).toBe(base);

    const epsManifests = [
      parseManifest({ name: "Workbench", provides: { main: MAIN_IFACE }, children: ["penguin"] }),
      parseManifest({ name: "penguin", provides: { eps: "Epsilon" } }),
    ];
    const fallback = provider.table(extraManifestIfaceKeys(epsManifests));
    expect(Object.hasOwn(fallback, "hash")).toBe(false);
    expect(fallback.ifaces["penguin#Epsilon"]?.name).toBe("Epsilon");
    expect(provider.table()).toBe(base);
    expect(
      checkTree(
        {
          manifest: epsManifests[0]!,
          children: [{ manifest: epsManifests[1]!, children: [] }],
        },
        fallback,
      ).problems,
    ).toEqual([]);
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

  it("falls back to checkIfaces on legacy keys, question or allowedKeys changes, in-place mutations, disk tampering, or hash drift", () => {
    const full = fixture("fallback");
    full.ifaces[MAIN_IFACE]!.methods["hostRef"] = { params: [], returns: { iface: HOST_IFACE } };
    const sliced = sliceWorkbenchTable(full, ALLOWED, SLOTS);
    const { dir, written } = setupDir(tmpRoot, "fallback", sliced);
    const { compiler, programs } = countingCompiler();
    const mainOnly: readonly IfaceQuestion[] = [
      { module: "Workbench", direction: "provides", alias: "main", key: MAIN_IFACE },
    ];
    const mainThenHost: readonly IfaceQuestion[] = [mainOnly[0]!, QUESTIONS[0]!];
    expect(renderDts(sliced, [MAIN_IFACE]).text).toBe(
      renderDts(sliced, [MAIN_IFACE, HOST_IFACE]).text,
    );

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
    expect(programs()).toBe(1);

    expect(
      checkWorkbenchIfaces(compiler, dir, sliced, written, written, ALLOWED, mainThenHost),
    ).toEqual({ problems: [], uncompared: [] });
    expect(programs()).toBe(2);
    checkWorkbenchIfaces(compiler, dir, sliced, written, written, ALLOWED, mainThenHost);
    expect(programs()).toBe(2);

    checkWorkbenchIfaces(compiler, dir, sliced, written, written, [], mainThenHost);
    expect(programs()).toBe(3);

    expect(
      checkWorkbenchIfaces(compiler, dir, sliced, written, written, ALLOWED, QUESTIONS),
    ).toEqual({
      problems: [],
      uncompared: [],
    });
    expect(programs()).toBe(4);
    checkWorkbenchIfaces(compiler, dir, sliced, written, written, ALLOWED, QUESTIONS);
    expect(programs()).toBe(4);

    const prevParams = sliced.ifaces[HOST_IFACE]!.methods["log"]!.params;
    try {
      sliced.ifaces[HOST_IFACE]!.methods["log"]!.params = [{ data: "number" }];
      expect(
        checkWorkbenchIfaces(compiler, dir, sliced, written, written, ALLOWED, QUESTIONS).problems
          .length,
      ).toBeGreaterThan(0);
    } finally {
      sliced.ifaces[HOST_IFACE]!.methods["log"]!.params = prevParams;
    }
    expect(programs()).toBe(5);

    const tableFile = path.join(dir, ".harness", "ifaces.json");
    const origTableJson = fs.readFileSync(tableFile, "utf8");
    try {
      const diskTampered = JSON.parse(origTableJson) as IfaceTable;
      diskTampered.ifaces[HOST_IFACE]!.methods["log"]!.params = [{ data: "number" }];
      fs.writeFileSync(tableFile, JSON.stringify(diskTampered));
      const reread = readHarnessTable(dir);
      if (typeof reread === "string") throw new Error(reread);
      expect(
        checkWorkbenchIfaces(compiler, dir, sliced, reread, reread, ALLOWED, QUESTIONS).problems
          .length,
      ).toBeGreaterThan(0);
    } finally {
      fs.writeFileSync(tableFile, origTableJson);
    }
    expect(programs()).toBe(6);

    fs.writeFileSync(
      path.join(dir, ".harness", "harness.json"),
      JSON.stringify({ ifaces: "stale-hash", installedAt: NOW.toISOString() }),
    );
    checkWorkbenchIfaces(compiler, dir, sliced, written, written, ALLOWED, QUESTIONS);
    expect(programs()).toBe(7);
  });
});
