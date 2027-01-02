import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
  collectFeatureExprRefs,
  createBuiltinPartitionEvaluator,
  currentHostTargetTriple,
  evaluateFeatureExpr,
  FEATURE_EXPR_MAX_DEPTH,
  FEATURE_EXPR_MAX_LENGTH,
  FeatureExprError,
  formatFeatureExpr,
  normalizeTargetValue,
  parseFeatureExpr,
  parsePluginIfaceTable,
} from "../src/index.js";
import { parse as parseToml } from "smol-toml";
import { parsePluginIndex } from "../src/plugin/index-document.js";
import {
  parsePluginTables,
  pluginTablesToToml,
  renderProjectConfigToml,
} from "../src/state/project-config.js";

const BIN = fileURLToPath(new URL("../bin/gen-ifaces.mjs", import.meta.url));

const tempDirs: string[] = [];
afterAll(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

function makeTempPlugin(files: Record<string, string>): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "penguin-features-")));
  tempDirs.push(dir);
  const all = {
    "package.json": JSON.stringify({
      name: "@example/demo-feat",
      version: "0.1.0",
      type: "module",
    }),
    "tsconfig.json": JSON.stringify({
      compilerOptions: { target: "es2022", module: "nodenext", noLib: true, types: [] },
      include: ["src"],
    }),
    ...files,
  };
  for (const [rel, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

describe("PRFC-0027 FeatureExpr (chevrotain LL(1) parser)", () => {
  it("parses precedence, parentheses, array shorthand, and canonical formatting", () => {
    const ast = parseFeatureExpr("cuda && (os:win32 && !env:cygwin || os:posix)");
    expect(formatFeatureExpr(ast)).toBe("cuda && (os:win32 && !env:cygwin || os:posix)");
    const refs = collectFeatureExprRefs(ast);
    expect([...refs.additives]).toEqual(["cuda"]);
    expect(refs.partitions).toEqual([
      { ns: "os", value: "win32" },
      { ns: "env", value: "cygwin" },
      { ns: "os", value: "posix" },
    ]);

    const arr = parseFeatureExpr(["ocr", "target:x86_64-unknown-linux-gnu"]);
    expect(formatFeatureExpr(arr)).toBe("ocr && target:x86_64-unknown-linux-gnu");

    // Round-trip: !(!cuda) keeps parens, never emits forbidden !!cuda
    const doubleNeg = parseFeatureExpr("!(!cuda)");
    expect(formatFeatureExpr(doubleNeg)).toBe("!(!cuda)");
    expect(parseFeatureExpr(formatFeatureExpr(doubleNeg))).toEqual(doubleNeg);

    // Round-trip of multi-term expressions and array shorthand
    const manyParts = Array.from({ length: 40 }, (_, i) => `f${i}`);
    const manyExpr = manyParts.join(" && ");
    expect(formatFeatureExpr(parseFeatureExpr(manyExpr))).toBe(manyExpr);
    expect(formatFeatureExpr(parseFeatureExpr(manyParts))).toBe(manyExpr);
    // Dangling EOF error reports a finite column
    try {
      parseFeatureExpr("a &&");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(FeatureExprError);
      expect((err as FeatureExprError).column).toBe(5);
    }
  });

  it("rejects pathological inputs and enforces resource caps", () => {
    const bad = [
      "",
      "   ",
      "()",
      "a & b",
      "a | b",
      "a &! b",
      "a |! b",
      "a !& b",
      "a !| b",
      "!!cuda",
      "!!!os:linux",
      "a:b:c",
      ":linux",
      "target:",
      "target: linux",
      "a &&",
      "&& a",
      "a || && b",
      "a!",
      "a b",
      "a and b",
      "not a",
      "true",
      "and:foo",
      "os>=linux",
      "os==linux",
      "target:*",
      "target:?",
      "a".repeat(FEATURE_EXPR_MAX_LENGTH + 1),
      `${"(".repeat(FEATURE_EXPR_MAX_DEPTH + 1)}a${")".repeat(FEATURE_EXPR_MAX_DEPTH + 1)}`,
    ];
    for (const input of bad) {
      expect(() => parseFeatureExpr(input), `should reject: ${JSON.stringify(input)}`).toThrow(
        FeatureExprError,
      );
    }
  });
});

describe("PRFC-0027 TargetFeature (standard target triples + aliases) and evaluator", () => {
  it("resolves standard target triples and convenience aliases", async () => {
    expect(normalizeTargetValue("linux-x64")).toBe("x86_64-unknown-linux-gnu");
    expect(normalizeTargetValue("darwin-arm64")).toBe("aarch64-apple-darwin");
    expect(normalizeTargetValue("win32-x64")).toBe("x86_64-pc-windows-msvc");
    expect(normalizeTargetValue("x86_64-unknown-linux-musl")).toBe("x86_64-unknown-linux-musl");
    expect(normalizeTargetValue("constructor")).toBe("constructor");

    expect(currentHostTargetTriple({ platform: "linux", arch: "x64", libc: "gnu" })).toBe(
      "x86_64-unknown-linux-gnu",
    );
    expect(currentHostTargetTriple({ platform: "linux", arch: "x64", libc: null })).toBeNull();
    expect(currentHostTargetTriple({ platform: "linux", arch: "arm", libc: "gnu" })).toBeNull();
    expect(
      currentHostTargetTriple({ platform: "linux", arch: "arm", libc: "gnu", armFloatAbi: "hard" }),
    ).toBeNull();
    expect(
      currentHostTargetTriple({
        platform: "linux",
        arch: "arm",
        libc: "gnu",
        armVersion: "6",
        armFloatAbi: "hard",
      }),
    ).toBeNull();
    expect(
      currentHostTargetTriple({
        platform: "linux",
        arch: "arm",
        libc: "gnu",
        armVersion: "7",
        armFloatAbi: "hard",
      }),
    ).toBe("armv7-unknown-linux-gnueabihf");
    expect(currentHostTargetTriple({ platform: "linux", arch: "ppc64", libc: "gnu" })).toBeNull();
    expect(
      currentHostTargetTriple({
        platform: "linux",
        arch: "ppc64",
        libc: "gnu",
        endianness: "LE",
      }),
    ).toBe("powerpc64le-unknown-linux-gnu");
    expect(
      currentHostTargetTriple({
        platform: "linux",
        arch: "ppc64",
        libc: "gnu",
        endianness: "BE",
      }),
    ).toBeNull();
    expect(currentHostTargetTriple({ platform: "linux", arch: "x64", libc: "musl" })).toBe(
      "x86_64-unknown-linux-musl",
    );
    expect(currentHostTargetTriple({ platform: "darwin", arch: "arm64", libc: null })).toBe(
      "aarch64-apple-darwin",
    );
    expect(currentHostTargetTriple({ platform: "win32", arch: "x64", libc: null })).toBe(
      "x86_64-pc-windows-msvc",
    );

    const gnuEval = createBuiltinPartitionEvaluator({
      platform: "linux",
      arch: "x64",
      libc: "gnu",
    });
    expect(
      await evaluateFeatureExpr(parseFeatureExpr("target:x86_64-unknown-linux-gnu"), {
        enabledFeatures: new Set(),
        checkPartition: (ns, v) => gnuEval.checkPartition(ns, v),
      }),
    ).toBe(true);
    expect(
      await evaluateFeatureExpr(parseFeatureExpr("target:linux-x64"), {
        enabledFeatures: new Set(),
        checkPartition: (ns, v) => gnuEval.checkPartition(ns, v),
      }),
    ).toBe(true);
    expect(
      await evaluateFeatureExpr(parseFeatureExpr("target:x86_64-unknown-linux-musl"), {
        enabledFeatures: new Set(),
        checkPartition: (ns, v) => gnuEval.checkPartition(ns, v),
      }),
    ).toBe(false);

    // On musl, `linux-x64` (alias for gnu) must be false while `alpine-x64` and musl triple are true
    const muslEval = createBuiltinPartitionEvaluator({
      platform: "linux",
      arch: "x64",
      libc: "musl",
    });
    expect(
      await evaluateFeatureExpr(parseFeatureExpr("target:linux-x64"), {
        enabledFeatures: new Set(),
        checkPartition: (ns, v) => muslEval.checkPartition(ns, v),
      }),
    ).toBe(false);
    expect(
      await evaluateFeatureExpr(parseFeatureExpr("target:alpine-x64"), {
        enabledFeatures: new Set(),
        checkPartition: (ns, v) => muslEval.checkPartition(ns, v),
      }),
    ).toBe(true);
    expect(
      await evaluateFeatureExpr(parseFeatureExpr("target:x86_64-unknown-linux-musl"), {
        enabledFeatures: new Set(),
        checkPartition: (ns, v) => muslEval.checkPartition(ns, v),
      }),
    ).toBe(true);
  });

  it("short-circuits evaluation and degrades unknown namespaces to false", async () => {
    const winEval = createBuiltinPartitionEvaluator({ platform: "win32", arch: "x64", libc: null });
    let calls = 0;
    const ok = await evaluateFeatureExpr(parseFeatureExpr("cuda && os:win32 && !env:cygwin"), {
      enabledFeatures: new Set(["cuda"]),
      checkPartition: async (ns, val) => {
        calls += 1;
        return winEval.checkPartition(ns, val);
      },
    });
    expect(ok).toBe(true);
    expect(calls).toBe(2);

    // Short-circuit: additive `cuda` is false, so checkPartition is never called
    calls = 0;
    const skipped = await evaluateFeatureExpr(parseFeatureExpr("cuda && os:win32"), {
      enabledFeatures: new Set(),
      checkPartition: async (ns, val) => {
        calls += 1;
        return winEval.checkPartition(ns, val);
      },
    });
    expect(skipped).toBe(false);
    expect(calls).toBe(0);
  });
});

describe("PRFC-0027 gen-ifaces projection, index document, and project config", () => {
  it("projects byFeature, features, and deps from booted modules only and ignores unbooted classes", () => {
    const dir = makeTempPlugin({
      "src/index.ts": `
import { Component, type Plugin } from "@prismshadow/penguin-core/plugin";

@Component({
  contributes: {
    "PluginLibraryModule.features": [
      { id: "demo.feature.cpu", name: "cpu", kind: "config", default: true, title: "CPU" },
      { id: "demo.feature.ocr", name: "ocr", kind: "additive", title: "OCR" },
    ],
    "PluginLibraryModule.deps": [
      {
        id: "demo.deps",
        byFeature: ["target"],
        deps: [
          { package: "@example/demo-linux", version: "=0.1.0", when: "cpu && target:x86_64-unknown-linux-gnu" },
          { package: "@example/demo-darwin", version: ">=0.1.0", when: ["ocr", "target:darwin-arm64"] },
          { package: "@example/demo-extra", version: ">0.2.0" },
        ],
      },
    ],
  },
})
export class DemoPlugin {}

@Component({
  contributes: {
    "PluginLibraryModule.deps": [
      {
        id: "unbooted.deps",
        deps: [{ package: "@example/should-not-appear", version: "=1.0.0" }],
      },
    ],
  },
})
export class UnbootedHelper {}

export default { modules: [DemoPlugin] } satisfies Plugin;
`,
    });

    const run = spawnSync(
      process.execPath,
      [BIN, "--project", "tsconfig.json", "--out", "ifaces.json"],
      {
        cwd: dir,
        encoding: "utf8",
      },
    );
    expect(run.status, run.stderr).toBe(0);
    const parsed = parsePluginIfaceTable(
      fs.readFileSync(path.join(dir, "ifaces.json"), "utf8"),
      "ifaces.json",
    );
    expect(parsed.byFeature).toEqual(["target"]);
    expect(parsed.features).toEqual({
      cpu: { kind: "config", default: true, title: "CPU" },
      ocr: { kind: "additive", title: "OCR" },
    });
    expect(parsed.deps).toEqual([
      {
        package: "@example/demo-linux",
        version: "=0.1.0",
        when: "cpu && target:x86_64-unknown-linux-gnu",
      },
      {
        package: "@example/demo-darwin",
        version: ">=0.1.0",
        when: "ocr && target:darwin-arm64",
      },
      {
        package: "@example/demo-extra",
        version: ">0.2.0",
      },
    ]);
  });

  it("refuses undeclared namespaces, invalid feature kinds, missing or non-=/>=/> version constraints, and inherited keys", () => {
    const dir = makeTempPlugin({
      "src/index.ts": `
import { Component, type Plugin } from "@prismshadow/penguin-core/plugin";

@Component({
  contributes: {
    "PluginLibraryModule.features": [
      { id: "bad.feature.cuda", name: "cuda", kind: "invalid" },
    ],
    "PluginLibraryModule.deps": [
      {
        id: "bad.deps",
        deps: [
          { package: "@example/x", version: "=1.0.0", when: "target:linux-x64" },
          { package: "@example/y", version: "^1.0.0" },
          { package: "@example/bare", version: "1.0.0" },
          { package: "@example/missing" },
          { package: "@example/at@1.0.0", version: "=1.0.0" },
          { package: "@example/z", version: ">=1.0.0", when: "constructor" },
        ],
      },
    ],
  },
})
export class BadPlugin {}

export default { modules: [BadPlugin] } satisfies Plugin;
`,
    });
    const run = spawnSync(
      process.execPath,
      [BIN, "--project", "tsconfig.json", "--out", "ifaces.json"],
      {
        cwd: dir,
        encoding: "utf8",
      },
    );
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('kind must be "additive" or "config"');
    expect(run.stderr).toContain("not listed in byFeature");
    expect(run.stderr).toContain("deps[1].version is required and must be '=v', '>=v', or '>v'");
    expect(run.stderr).toContain("deps[2].version is required and must be '=v', '>=v', or '>v'");
    expect(run.stderr).toContain("deps[3].version is required and must be '=v', '>=v', or '>v'");
    expect(run.stderr).toContain("deps[4].package must be a valid npm package name");
    expect(run.stderr).toContain("undeclared feature 'constructor'");

    // Reader enforces the same semantic rules and strict version constraints
    expect(() =>
      parsePluginIfaceTable(
        JSON.stringify({
          ifaces: {},
          types: {},
          modules: {},
          plugin: { modules: [], replaces: [] },
          deps: [{ package: "@example/x", version: "=1.0.0", when: "os:linux" }],
        }),
        "bad.json",
      ),
    ).toThrow(/not listed in byFeature/);

    for (const badVersion of [
      undefined,
      "1.0.0",
      "^1.0.0",
      "~1.0.0",
      "*",
      "<1.0.0",
      "<=1.0.0",
      "=1.2.3-01",
      ">=1.2.3-rc..1",
      "> 1.0.0",
    ]) {
      expect(() =>
        parsePluginIfaceTable(
          JSON.stringify({
            ifaces: {},
            types: {},
            modules: {},
            plugin: { modules: [], replaces: [] },
            deps: [
              {
                package: "@example/x",
                ...(badVersion !== undefined ? { version: badVersion } : {}),
              },
            ],
          }),
          "bad-semver.json",
        ),
      ).toThrow(/required and must be '=v', '>=v', or '>v'/);
    }

    expect(() =>
      parsePluginIfaceTable(
        JSON.stringify({
          ifaces: {},
          types: {},
          modules: {},
          plugin: { modules: [], replaces: [] },
          deps: [{ package: "@example/x@1.0.0", version: "=1.0.0" }],
        }),
        "bad-pkg.json",
      ),
    ).toThrow(/valid npm package name/);

    // Non-array contribution slot must fail gen-ifaces instead of emitting an invalid manifest
    const badSlotDir = makeTempPlugin({
      "src/index.ts": `
import { Component, type Plugin } from "@prismshadow/penguin-core/plugin";

@Component({
  contributes: {
    "PluginLibraryModule.features": { id: "not.array", name: "ocr", kind: "additive" },
  },
})
export class BadSlotPlugin {}

export default { modules: [BadSlotPlugin] } satisfies Plugin;
`,
    });
    const badSlotRun = spawnSync(
      process.execPath,
      [BIN, "--project", "tsconfig.json", "--out", "ifaces.json"],
      { cwd: badSlotDir, encoding: "utf8" },
    );
    expect(badSlotRun.status).toBe(1);
    expect(badSlotRun.stderr).toContain("must be an array");
  });

  it("validates canonical 64-byte sha512 asset pins while keeping legacy integrity and keywords", () => {
    const sha = `sha512-${"A".repeat(86)}==`;
    const ok = parsePluginIndex(
      [
        {
          name: "@example/demo",
          version: "1.0.0",
          description: "Demo",
          authors: ["Prism"],
          license: "Apache-2.0",
          integrity: "sha512-abc=",
          icon: "https://example.com/icon.svg",
          iconIntegrity: sha,
          readme: "https://example.com/README.md",
          readmeIntegrity: sha,
          ifaces: "https://example.com/ifaces.json",
          ifacesIntegrity: sha,
          keywords: ["R&D", "SDK:Windows", "internal", "target:x86_64-unknown-linux-gnu"],
        },
      ],
      "test",
    );
    expect(ok[0]!.integrity).toBe("sha512-abc=");
    expect(ok[0]!.ifacesIntegrity).toBe(sha);
    expect(ok[0]!.keywords).toEqual([
      "R&D",
      "SDK:Windows",
      "internal",
      "target:x86_64-unknown-linux-gnu",
    ]);

    for (const badSha of [
      "sha512-short",
      `sha512-${"A".repeat(85)}B==`,
      `sha512-${"A".repeat(85)}E==`,
    ]) {
      expect(() =>
        parsePluginIndex(
          [
            {
              name: "@example/bad-sha",
              version: "1.0.0",
              description: "Bad",
              authors: ["Prism"],
              license: "Apache-2.0",
              ifacesIntegrity: badSha,
            },
          ],
          "test",
        ),
      ).toThrow(/64-byte sha512/);
    }
  });

  it("round-trips features, entry order, legacy pins, and refuses machine/shared key collisions", () => {
    const parsed = parsePluginTables({
      sixteencharpkg16: { features: ["cuda", "bad_underscore", "target:linux-x64"] },
      abcdefghijklmnop: {
        version: "1.2.3",
        features: "legacy-string",
        legacyNote: { owner: "ops" },
      },
      " bcdefghijklmnopq ": { version: "2.0.0" },
      Xk3v9Qa_bT2mLp0z: {
        features: "*",
        "@example/reranker": { version: "1.2.0", features: ["cpu", "cuda"] },
        "@example/other": "*",
        version: "*",
      },
      " Xk3v9Qa_bT2mLp0z ": {
        "@example/shadowed": "9.9.9",
      },
      Ym4w0Rb_cU3nMq1a: {
        provider: "*",
        model_id: "*",
        "@example/third": { version: "1.0.0", features: ["ocr"] },
      },
      Zn5x1Sc_dV4oNr2b: {
        version: "*",
      },
    });
    expect(parsed).toEqual({
      all: {
        sixteencharpkg16: { features: ["cuda"] },
        abcdefghijklmnop: { version: "1.2.3" },
        bcdefghijklmnopq: { version: "2.0.0" },
      },
      machines: {
        Xk3v9Qa_bT2mLp0z: {
          features: {},
          "@example/reranker": { version: "1.2.0", features: ["cpu", "cuda"] },
          "@example/other": {},
          version: {},
        },
        Ym4w0Rb_cU3nMq1a: {
          provider: {},
          model_id: {},
          "@example/third": { version: "1.0.0", features: ["ocr"] },
        },
        Zn5x1Sc_dV4oNr2b: {
          version: {},
        },
      },
    });
    // Full TOML text round-trip preserves exact entry order AND does not strip provider/model_id neighbors
    const rendered = renderProjectConfigToml({ plugins: pluginTablesToToml(parsed!), models: [] });
    const reparsedToml = parseToml(rendered) as { plugins?: unknown };
    const reparsed = parsePluginTables(reparsedToml.plugins);
    expect(reparsed).toEqual(parsed);
    expect(Object.keys(reparsed!.machines.Xk3v9Qa_bT2mLp0z!)).toEqual([
      "features",
      "@example/reranker",
      "@example/other",
      "version",
    ]);

    // Machine table colliding with same-named shared pin is refused rather than silently overwriting
    expect(() =>
      pluginTablesToToml({
        all: { bcdefghijklmnopq: { version: "1.0.0" } },
        machines: { bcdefghijklmnopq: { "@example/only": {} } },
      }),
    ).toThrow(/key collision/);
  });
});
