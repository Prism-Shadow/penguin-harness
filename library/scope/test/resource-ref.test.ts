import { describe, expect, it } from "vitest";
import { formatResourceRef, parseResourceRef, resourceRefsEqual } from "../src/resource-ref.js";
import { scopeOf, type Scope } from "../src/scope.js";
import { ScopeParseError } from "../src/errors.js";

const SERVER = "111111112";
const ROOT: Scope = scopeOf(SERVER);
const PROJECT: Scope = scopeOf(SERVER, [{ kind: "project", id: "penguin" }]);

describe("formatResourceRef", () => {
  it("appends one /<kind>/<id> pair to the scope's canonical text", () => {
    expect(formatResourceRef({ scope: ROOT, kind: "agent", id: "coder" })).toBe(
      `@${SERVER}/agent/coder`,
    );
    expect(formatResourceRef({ scope: PROJECT, kind: "agent", id: "coder" })).toBe(
      `@${SERVER}/project/penguin/agent/coder`,
    );
  });

  it("rejects malformed kinds and ids", () => {
    expect(() => formatResourceRef({ scope: ROOT, kind: "Agent", id: "coder" })).toThrow(
      ScopeParseError,
    );
    expect(() => formatResourceRef({ scope: ROOT, kind: "agent", id: "co der" })).toThrow(
      ScopeParseError,
    );
    expect(() => formatResourceRef({ scope: ROOT, kind: "agent", id: "" })).toThrow(
      ScopeParseError,
    );
  });
});

describe("parseResourceRef", () => {
  it("parses its own output back, nested scope included", () => {
    const ref = { scope: PROJECT, kind: "ses", id: "42-fix-auth" };
    expect(parseResourceRef(formatResourceRef(ref))).toEqual(ref);
  });

  it("splits the last pair as the resource and the rest as the scope", () => {
    expect(parseResourceRef(`@${SERVER}/agent/coder`)).toEqual({
      scope: ROOT,
      kind: "agent",
      id: "coder",
    });
    expect(parseResourceRef(`@${SERVER}/project/penguin/agent/coder`)).toEqual({
      scope: PROJECT,
      kind: "agent",
      id: "coder",
    });
  });

  it("rejects anything without a resource pair and leaves no @<vers> reading", () => {
    expect(() => parseResourceRef(`@${SERVER}`)).toThrow(ScopeParseError);
    expect(() => parseResourceRef(`@${SERVER}/project`)).toThrow(ScopeParseError);
    expect(() => parseResourceRef(`@${SERVER}/project/penguin/agent`)).toThrow(ScopeParseError);
    expect(() => parseResourceRef(`@${SERVER}/agent/coder@9`)).toThrow(ScopeParseError); // `@` is not a ref character
    expect(() => parseResourceRef("agent/coder")).toThrow(ScopeParseError);
  });
});

describe("resourceRefsEqual", () => {
  it("compares by the readable path — and a rename changes the ref while the Qid stays", () => {
    const before = { scope: PROJECT, kind: "ses", id: "42" };
    const afterRenamed = {
      scope: scopeOf(SERVER, [{ kind: "project", id: "penguin-2" }]),
      kind: "ses",
      id: "42",
    };
    expect(resourceRefsEqual(before, { scope: PROJECT, kind: "ses", id: "42" })).toBe(true);
    expect(resourceRefsEqual(before, afterRenamed)).toBe(false);
  });
});
