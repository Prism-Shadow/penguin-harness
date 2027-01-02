/**
 * The interface comparison plugins and workbenches share: a package's OWN table against this
 * platform's, decided by the TypeScript compiler, both for what it requires and for what
 * it provides.
 *
 * The cases here carry their own interface tables. The cases against the platform's generated
 * table (`packages/server/src/ifaces.json`) — the whole-table renderability guarantees — stay
 * with the server suite (packages/server/test/iface-check.test.ts), which builds that file.
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import { checkIfaces, ifaceQuestions, renderDts, sameDeclarations } from "../src/iface-check.js";

const LOG = "@prismshadow/penguin-server#Log";
const MAIN = "@prismshadow/penguin-server#WorkbenchMain";

const manifest = parseManifest({
  name: "Demo",
  requires: { log: { iface: LOG }, local: { iface: "Sibling" } },
  provides: { main: MAIN },
});

describe("interface check", () => {
  it("compiles what fits once for a caller that keeps note, and everything else every time", () => {
    let programs = 0;
    const counting = {
      ...ts,
      createProgram: (...args: Parameters<typeof ts.createProgram>) => {
        programs++;
        return ts.createProgram(...args);
      },
    } as unknown as typeof ts;
    const key = "@example/contracts#Counter";
    const table = (returns: string): IfaceTable => ({
      ifaces: {
        [key]: {
          name: "Counter",
          slots: {},
          methods: { next: { params: [], returns: { data: returns } } },
        },
      },
      types: {},
    });
    const fitting = new Set<string>();
    const ask = (ours: string, noted?: Set<string>) =>
      checkIfaces(
        counting,
        table(ours),
        table("number"),
        [{ module: "Example", alias: "counter", direction: "requires", key }],
        noted,
      ).problems.length;
    expect([ask("number", fitting), ask("number", fitting)]).toEqual([0, 0]);
    expect(programs).toBe(1);
    // A misfit is compiled every time, and noting a fit never hides one.
    expect([ask("string", fitting), ask("string", fitting)]).toEqual([1, 1]);
    expect(programs).toBe(3);
    // Without a set, nothing is remembered.
    expect([ask("number"), ask("number")]).toEqual([0, 0]);
    expect(programs).toBe(5);
  });

  it("compares declarations whose names collide with the renderer's library types", () => {
    const key = "@example/contracts#Service";
    const names = [
      "Opaque",
      "Date",
      "Promise",
      "Array",
      "Map",
      "Set",
      "AsyncIterable",
      "AsyncGenerator",
      "Uint8Array",
    ];
    const table: IfaceTable = {
      ifaces: {
        [key]: {
          name: "Service",
          slots: {},
          methods: Object.fromEntries(
            names.map((name) => [
              name.toLowerCase(),
              { params: [], returns: { data: { $ref: `@example/contracts#${name}` } } },
            ]),
          ),
        },
      },
      types: Object.fromEntries(names.map((name) => [`@example/contracts#${name}`, "Date"])),
    };
    const questions = [
      { module: "Example", alias: "service", direction: "requires" as const, key },
    ];
    expect(checkIfaces(ts, table, table, questions)).toEqual({ problems: [], uncompared: [] });
    const changed = structuredClone(table);
    changed.types!["@example/contracts#Date"] = "string";
    const result = checkIfaces(ts, changed, table, questions);
    expect(result.uncompared).toEqual([]);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toContain("TS2322");
  });

  it("asks about the interfaces a manifest names with a package part, in both directions", () => {
    expect(ifaceQuestions([manifest])).toEqual([
      { module: "Demo", alias: "log", direction: "requires", key: LOG },
      { module: "Demo", alias: "main", direction: "provides", key: MAIN },
    ]);
  });

  it("names a required interface that no longer fits, and a provided one", () => {
    const table: IfaceTable = {
      ifaces: {
        [LOG]: {
          name: "Log",
          slots: {},
          methods: { line: { params: [{ data: "string" }], returns: { data: "boolean" } } },
        },
        [MAIN]: {
          name: "WorkbenchMain",
          slots: {},
          methods: { handle: { params: [], returns: { promise: { data: "string" } } } },
        },
      },
      types: {},
    };
    const own = structuredClone(table);
    own.ifaces[LOG]!.methods["line"]!.params = [{ data: "number" }];
    own.ifaces[MAIN]!.methods["handle"]!.returns = { data: "number" };
    const { problems } = checkIfaces(ts, table, own, ifaceQuestions([manifest]));
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain(`Demo: requires.log '${LOG}'`);
    expect(problems[0]).toContain("TS2322");
    expect(problems[1]).toContain(`Demo: provides.main '${MAIN}'`);
  });

  it("lets the platform grow: a member the package never knew breaks nothing", () => {
    const table: IfaceTable = {
      ifaces: {
        [LOG]: {
          name: "Log",
          slots: {},
          methods: { line: { params: [], returns: { data: "boolean" } } },
        },
        [MAIN]: {
          name: "WorkbenchMain",
          slots: {},
          methods: { handle: { params: [], returns: { void: true } } },
        },
      },
      types: {},
    };
    const own = structuredClone(table);
    own.ifaces[LOG]!.methods = { line: table.ifaces[LOG]!.methods["line"]! };
    expect(checkIfaces(ts, table, own, ifaceQuestions([manifest])).problems).toEqual([]);
  });

  it("never answers from the platform's entry when the package's table lacks one", () => {
    const table: IfaceTable = {
      ifaces: {
        [LOG]: {
          name: "Log",
          slots: {},
          methods: { line: { params: [], returns: { data: "boolean" } } },
        },
        [MAIN]: {
          name: "WorkbenchMain",
          slots: {},
          methods: { handle: { params: [], returns: { void: true } } },
        },
      },
      types: {},
    };
    const own = structuredClone(table);
    delete own.ifaces[LOG];
    // It is reported as uncompared; whether that fails the load is the caller's rule (a
    // workbench's does, a plugin's — whose table the generator does not fill yet — does not).
    expect(checkIfaces(ts, table, own, ifaceQuestions([manifest]))).toEqual({
      problems: [],
      uncompared: [`Demo: requires.log '${LOG}'`],
    });
  });

  it("compares an opaque by its name: the same table on both sides is not a mismatch", () => {
    // Each side is rendered into its own file, so a brand keyed by `unique symbol` would be
    // two different symbols and the platform would stop fitting ITSELF.
    const withOpaque = (opaque: string): IfaceTable => ({
      ifaces: {
        [LOG]: {
          name: "Log",
          slots: {},
          methods: { line: { params: [{ opaque }], returns: { data: "boolean" } } },
        },
        [MAIN]: {
          name: "WorkbenchMain",
          slots: {},
          methods: { handle: { params: [], returns: { void: true } } },
        },
      },
      types: {},
    });
    const same = withOpaque("@prismshadow/penguin-server#TerminalSession");
    expect(checkIfaces(ts, same, same, ifaceQuestions([manifest]))).toEqual({
      problems: [],
      uncompared: [],
    });
    // …and a DIFFERENT opaque is still a mismatch: the name is the identity.
    const renamed = withOpaque("@prismshadow/penguin-server#Other");
    const { problems } = checkIfaces(ts, same, renamed, ifaceQuestions([manifest]));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`Demo: requires.log '${LOG}'`);
  });

  it("carries a stream's return type, so a change to it is not invisible", () => {
    const streamed = (data: string): IfaceTable => ({
      ifaces: {
        [LOG]: {
          name: "Log",
          slots: {},
          methods: {
            line: {
              params: [],
              returns: { stream: { data: "string" }, returns: { data } },
            },
          },
        },
        [MAIN]: {
          name: "WorkbenchMain",
          slots: {},
          methods: { handle: { params: [], returns: { void: true } } },
        },
      },
      types: {},
    });
    expect(renderDts(streamed("string"), [LOG]).text).toContain("AsyncGenerator<");
    expect(
      checkIfaces(ts, streamed("string"), streamed("number"), ifaceQuestions([manifest])).problems,
    ).toHaveLength(1);
  });

  it("records a provided interface this platform does not know, rather than dropping it", () => {
    const withMain = (): IfaceTable => ({
      ifaces: {
        [LOG]: {
          name: "Log",
          slots: {},
          methods: { line: { params: [], returns: { data: "boolean" } } },
        },
        [MAIN]: {
          name: "WorkbenchMain",
          slots: {},
          methods: { handle: { params: [], returns: { void: true } } },
        },
      },
      types: {},
    });
    const own = withMain();
    const gone = withMain();
    delete gone.ifaces[MAIN];
    // Both halves are counted, so the caller's tally is the number of questions unanswered.
    expect(checkIfaces(ts, gone, own, ifaceQuestions([manifest]))).toEqual({
      problems: [],
      uncompared: [`Demo: provides.main '${MAIN}'`],
    });
  });

  it("does not refuse a package whose own table this renderer cannot read", () => {
    const hostTable: IfaceTable = {
      ifaces: {
        [LOG]: {
          name: "Log",
          slots: {},
          methods: { line: { params: [{ data: "string" }], returns: { void: true } } },
        },
        [MAIN]: {
          name: "WorkbenchMain",
          slots: {},
          methods: { handle: { params: [], returns: { void: true } } },
        },
      },
      types: {},
    };
    const pkgTable: IfaceTable = {
      ifaces: {
        [LOG]: {
          name: "Log",
          slots: {},
          methods: { line: { params: [{ data: "number.integer" }], returns: { data: "boolean" } } },
        },
        [MAIN]: {
          name: "WorkbenchMain",
          slots: {},
          methods: { handle: { params: [], returns: { void: true } } },
        },
      },
      types: {},
    };
    const { problems, uncompared } = checkIfaces(
      ts,
      hostTable,
      pkgTable,
      ifaceQuestions([manifest]),
    );
    expect(problems).toEqual([]);
    expect(uncompared.join(" ")).toContain("number.integer");
  });

  it("renders every interface it is given, refusing nothing it carries", () => {
    const keys = [LOG, MAIN];
    const { text, names } = renderDts(
      {
        ifaces: {
          [LOG]: {
            name: "Log",
            slots: {},
            methods: { line: { params: [], returns: { data: "boolean" } } },
          },
          [MAIN]: {
            name: "WorkbenchMain",
            slots: {},
            methods: { handle: { params: [], returns: { void: true } } },
          },
        },
        types: {},
      },
      keys,
    );
    expect(names.size).toBe(keys.length);
    expect(text).not.toContain("never");
    // A construct with no TypeScript rendering is refused by name, not widened.
    const odd = structuredClone({
      ifaces: {
        [LOG]: {
          name: "Log",
          slots: {},
          methods: { line: { params: [{ data: "number.integer" }], returns: { data: "boolean" } } },
        },
        [MAIN]: {
          name: "WorkbenchMain",
          slots: {},
          methods: { handle: { params: [], returns: { void: true } } },
        },
      },
      types: {},
    }) as IfaceTable;
    expect(() => renderDts(odd, [LOG])).toThrow(/number\.integer/);
  });
});

describe("what the two tables answer without the compiler", () => {
  /** `Log.line` takes a named type, so a difference can sit below the interface asked about. */
  const table = (level: string): IfaceTable => ({
    ifaces: {
      [LOG]: {
        name: "Log",
        slots: {},
        methods: {
          line: {
            params: [{ data: { $ref: "@prismshadow/penguin-server#Level" } }],
            returns: { data: "boolean" },
          },
        },
      },
      [MAIN]: {
        name: "WorkbenchMain",
        slots: {},
        methods: { handle: { params: [], returns: { void: true } } },
      },
      "@prismshadow/penguin-server#Unasked": { name: "Unasked", slots: {}, methods: {} },
    },
    types: { "@prismshadow/penguin-server#Level": level },
  });
  const questions = ifaceQuestions([manifest]);

  it("declared in the same words on both sides, the interfaces fit", () => {
    const own = table("string");
    delete own.ifaces["@prismshadow/penguin-server#Unasked"];
    expect(sameDeclarations(table("string"), own, questions)).toEqual({
      problems: [],
      uncompared: [],
    });
  });

  it("a difference in a type an interface reaches is left to the compiler", () => {
    expect(sameDeclarations(table("string"), table("number"), questions)).toBeNull();
    expect(checkIfaces(ts, table("string"), table("number"), questions).problems).toHaveLength(1);
  });

  it("an interface one side carries no copy of is reported, not answered", () => {
    const own = table("string");
    delete own.ifaces[LOG];
    expect(sameDeclarations(table("string"), own, questions)).toEqual({
      problems: [],
      uncompared: [`Demo: requires.log '${LOG}'`],
    });
  });

  it("an expression with no rendering is left to the check that names it", () => {
    const odd = table("number.integer");
    expect(sameDeclarations(odd, odd, questions)).toBeNull();
  });

  it("reordered union arms and object properties still match without the compiler", () => {
    const a = table("'info'|'warn'|'error'");
    const b = table("'error'|'info'|'warn'");
    expect(sameDeclarations(a, b, questions)).toEqual({ problems: [], uncompared: [] });

    const objA: IfaceTable = {
      ...table("string"),
      types: { "@prismshadow/penguin-server#Level": { a: "string", b: "number" } },
    };
    const objB: IfaceTable = {
      ...table("string"),
      types: { "@prismshadow/penguin-server#Level": { b: "number", a: "string" } },
    };
    expect(sameDeclarations(objA, objB, questions)).toEqual({ problems: [], uncompared: [] });

    // A genuine difference still falls back to the compiler.
    expect(sameDeclarations(a, table("'info'|'warn'|'error'|'debug'"), questions)).toBeNull();
  });
});
