import { describe, expect, it } from "vitest";
import {
  formatScope,
  isValidScope,
  parseScope,
  scopeKey,
  scopeOf,
  scopesEqual,
  tryParseScope,
  type Scope,
  type ScopeContainer,
} from "../src/scope.js";
import { encodeServerId } from "../src/server-id.js";
import { ScopeParseError } from "../src/errors.js";

const SERVER = encodeServerId(0xa11ce);

describe("formatScope / scopeOf", () => {
  it("writes the bare server root as @<serverId9>", () => {
    expect(formatScope(scopeOf(SERVER))).toBe(`@${SERVER}`);
    expect(formatScope(scopeOf(0xa11ce))).toBe(`@${SERVER}`);
  });

  it("writes one /<kind>/<id> pair per container, outermost first", () => {
    const scope = scopeOf(SERVER, [
      { kind: "project", id: "penguin" },
      { kind: "org", id: "acme" },
    ]);
    expect(formatScope(scope)).toBe(`@${SERVER}/project/penguin/org/acme`);
  });

  it("normalizes a numeric serverId and passes a canonical text through", () => {
    expect(scopeOf(0).serverId).toBe("111111111");
    expect(scopeOf(SERVER).serverId).toBe(SERVER);
    expect(() => scopeOf("deadbeef")).toThrow(ScopeParseError);
    expect(() => scopeOf(-1)).toThrow(RangeError);
  });

  it("rejects malformed containers", () => {
    expect(() => scopeOf(SERVER, [{ kind: "Project", id: "penguin" }])).toThrow(ScopeParseError);
    expect(() => scopeOf(SERVER, [{ kind: "project", id: "" }])).toThrow(ScopeParseError);
    expect(() => scopeOf(SERVER, [{ kind: "project", id: "pe/nguin" }])).toThrow(ScopeParseError);
    expect(() => scopeOf(SERVER, [{ kind: "", id: "penguin" }])).toThrow(ScopeParseError);
  });
});

describe("parseScope", () => {
  it("parses its own output back", () => {
    const scope = scopeOf(SERVER, [{ kind: "project", id: "penguin" }]);
    expect(parseScope(formatScope(scope))).toEqual(scope);
    expect(parseScope(`@${SERVER}`)).toEqual({ serverId: SERVER, containers: [] });
  });

  it("rejects a missing or malformed serverId", () => {
    expect(() => parseScope("project/penguin")).toThrow(ScopeParseError);
    expect(() => parseScope(`@${SERVER.slice(1)}`)).toThrow(ScopeParseError);
    expect(() => parseScope("@deadbeef/project/penguin")).toThrow(ScopeParseError);
    expect(() => parseScope(`@zzzzzzzzz`)).toThrow(ScopeParseError);
  });

  it("rejects odd segment counts and bad pairs", () => {
    expect(() => parseScope(`@${SERVER}/project`)).toThrow(ScopeParseError);
    expect(() => parseScope(`@${SERVER}/project/penguin/org`)).toThrow(ScopeParseError);
    expect(() => parseScope(`@${SERVER}/project/penguin//org/acme`)).toThrow(ScopeParseError);
    expect(() => parseScope(`@${SERVER}/Project/penguin`)).toThrow(ScopeParseError);
  });

  it("answers null in the try form", () => {
    expect(tryParseScope(`@${SERVER}/project/penguin`)).not.toBeNull();
    expect(tryParseScope("project/penguin")).toBeNull();
  });
});

describe("isValidScope", () => {
  it("accepts well-formed scopes only", () => {
    expect(isValidScope(scopeOf(SERVER, [{ kind: "project", id: "penguin" }]))).toBe(true);
    expect(isValidScope({ serverId: SERVER, containers: [] })).toBe(true);
    expect(isValidScope({ serverId: "deadbeef", containers: [] })).toBe(false);
    expect(isValidScope({ serverId: SERVER, containers: [{ kind: "project" }] })).toBe(false);
    expect(isValidScope(null)).toBe(false);
    expect(isValidScope("@111111111")).toBe(false);
  });

  it("treats a missing or sparse containers array as malformed, not empty (Minors)", () => {
    expect(isValidScope({ serverId: SERVER })).toBe(false); // containers must be present
    const sparse: { serverId: string; containers: ScopeContainer[] } = {
      serverId: SERVER,
      containers: [],
    };
    sparse.containers[2] = { kind: "project", id: "penguin" } as ScopeContainer; // holes at 0 and 1
    expect(isValidScope(sparse)).toBe(false);
  });

  it("rejects two containers of one kind in a single scope (MAJOR-3)", () => {
    expect(
      isValidScope(
        scopeOf(SERVER, [
          { kind: "project", id: "penguin" },
          { kind: "project", id: "acme" },
        ]),
      ),
    ).toBe(false);
    expect(
      isValidScope(
        scopeOf(SERVER, [
          { kind: "project", id: "penguin" },
          { kind: "org", id: "acme" },
          { kind: "org", id: "globex" },
        ]),
      ),
    ).toBe(false);
    // different kinds stay fine, however deep
    expect(
      isValidScope(
        scopeOf(SERVER, [
          { kind: "project", id: "penguin" },
          { kind: "org", id: "acme" },
          { kind: "agent", id: "coder" },
        ]),
      ),
    ).toBe(true);
    // a malformed container among the duplicates still fails validation
    expect(
      isValidScope({
        serverId: SERVER,
        containers: [
          { kind: "Project", id: "x" },
          { kind: "project", id: "y" },
        ],
      }),
    ).toBe(false);
  });
});

describe("scopeKey / scopesEqual", () => {
  it("keys by canonical text and compares structurally", () => {
    const built = scopeOf(0xa11ce, [{ kind: "project", id: "penguin" }]);
    const parsed: Scope = parseScope(`@${SERVER}/project/penguin`);
    expect(scopeKey(built)).toBe(`@${SERVER}/project/penguin`);
    expect(scopesEqual(built, parsed)).toBe(true);
    expect(scopesEqual(built, scopeOf(0xa11ce))).toBe(false);
    expect(scopesEqual(built, scopeOf(0xa11ce, [{ kind: "org", id: "acme" }]))).toBe(false);
  });
});
