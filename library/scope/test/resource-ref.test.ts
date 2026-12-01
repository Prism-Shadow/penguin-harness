import { describe, expect, it } from "vitest";
import {
  formatResourceRef,
  parseResourceRef,
  resourceRefKey,
  resourceRefOf,
  resourceRefsEqual,
  tryParseResourceRef,
} from "../src/resource-ref.js";
import { scopeOf, type Scope } from "../src/scope.js";
import { ScopeParseError } from "../src/errors.js";

const SERVER = "111111112";
const ROOT: Scope = scopeOf(SERVER);
const PROJECT: Scope = scopeOf(SERVER, [{ kind: "project", id: "penguin" }]);

describe("formatResourceRef", () => {
  it("appends one /<kind>/<id> pair to the scope's canonical text", () => {
    expect(formatResourceRef(resourceRefOf(ROOT, "agent", "coder"))).toBe(`@${SERVER}/agent/coder`);
    expect(formatResourceRef(resourceRefOf(PROJECT, "agent", "coder"))).toBe(
      `@${SERVER}/project/penguin/agent/coder`,
    );
  });

  it("rejects malformed kinds and ids", () => {
    expect(() => formatResourceRef(resourceRefOf(ROOT, "Agent", "coder"))).toThrow(ScopeParseError);
    expect(() => formatResourceRef(resourceRefOf(ROOT, "agent", "co der"))).toThrow(
      ScopeParseError,
    );
    expect(() => formatResourceRef(resourceRefOf(ROOT, "agent", ""))).toThrow(ScopeParseError);
  });
});

describe("parseResourceRef", () => {
  it("parses its own output back, nested scope included", () => {
    const ref = resourceRefOf(PROJECT, "ses", "42-fix-auth");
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

  it("answers null in the try form", () => {
    expect(tryParseResourceRef(`@${SERVER}/agent/coder`)).not.toBeNull();
    expect(tryParseResourceRef("agent/coder")).toBeNull();
    expect(tryParseResourceRef(`@${SERVER}/agent/coder@9`)).toBeNull();
  });
});

describe("resourceRefKey / resourceRefsEqual", () => {
  it("keys canonically", () => {
    expect(resourceRefKey(resourceRefOf(PROJECT, "ses", "42"))).toBe(
      `@${SERVER}/project/penguin/ses/42`,
    );
  });

  it("compares by the readable path — and a rename changes the ref while the Qid stays", () => {
    const before = resourceRefOf(PROJECT, "ses", "42");
    const afterRenamed = resourceRefOf(
      scopeOf(SERVER, [{ kind: "project", id: "penguin-2" }]),
      "ses",
      "42",
    );
    expect(resourceRefsEqual(before, resourceRefOf(PROJECT, "ses", "42"))).toBe(true);
    expect(resourceRefsEqual(before, afterRenamed)).toBe(false);
  });
});
