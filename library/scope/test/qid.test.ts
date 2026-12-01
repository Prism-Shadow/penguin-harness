import { describe, expect, it } from "vitest";
import { formatQid, parseQid, qidKey, qidOf, qidsEqual, tryParseQid } from "../src/qid.js";
import { scopeOf, type Scope } from "../src/scope.js";
import { ScopeParseError } from "../src/errors.js";

const SERVER = "111111112";
const ROOT: Scope = scopeOf(SERVER);
const PROJECT: Scope = scopeOf(SERVER, [{ kind: "project", id: "penguin" }]);

describe("formatQid", () => {
  it("appends one /<kind>/<id> pair to the scope's canonical text", () => {
    expect(formatQid(qidOf(ROOT, "agent", "coder"))).toBe(`@${SERVER}/agent/coder`);
    expect(formatQid(qidOf(PROJECT, "agent", "coder"))).toBe(
      `@${SERVER}/project/penguin/agent/coder`,
    );
  });

  it("appends @<vers> when the version is set or asked for", () => {
    expect(formatQid(qidOf(ROOT, "file", "archive.tar.gz"))).toBe(`@${SERVER}/file/archive.tar.gz`);
    expect(formatQid(qidOf(ROOT, "ses", "x"), { withVers: true })).toBe(`@${SERVER}/ses/x`);
    expect(formatQid(qidOf(ROOT, "ses", "x", 0), { withVers: false })).toBe(`@${SERVER}/ses/x`);
    expect(formatQid(qidOf(ROOT, "ses", "x", 42))).toBe(`@${SERVER}/ses/x@42`);
  });

  it("rejects malformed kinds, ids and versions", () => {
    expect(() => formatQid(qidOf(ROOT, "Agent", "coder"))).toThrow(ScopeParseError);
    expect(() => formatQid(qidOf(ROOT, "agent", "co der"))).toThrow(ScopeParseError);
    expect(() => formatQid(qidOf(ROOT, "agent", "coder", -1))).toThrow(ScopeParseError);
    expect(() => formatQid(qidOf(ROOT, "agent", "coder", 1.5))).toThrow(ScopeParseError);
  });
});

describe("parseQid", () => {
  it("parses its own output back, nested scope included", () => {
    const qid = qidOf(PROJECT, "ses", "42-fix-auth", 7);
    expect(parseQid(formatQid(qid))).toEqual(qid);
  });

  it("splits the last pair as the resource and the rest as the scope", () => {
    expect(parseQid(`@${SERVER}/agent/coder`)).toEqual({ scope: ROOT, kind: "agent", id: "coder" });
    expect(parseQid(`@${SERVER}/project/penguin/agent/coder@9`)).toEqual({
      scope: PROJECT,
      kind: "agent",
      id: "coder",
      vers: 9,
    });
    expect(parseQid(`@${SERVER}/ses/x@0`)!.vers).toBe(0);
  });

  it("rejects anything without a resource pair", () => {
    expect(() => parseQid(`@${SERVER}`)).toThrow(ScopeParseError);
    expect(() => parseQid(`@${SERVER}/project`)).toThrow(ScopeParseError);
    expect(() => parseQid(`@${SERVER}/project/penguin/agent`)).toThrow(ScopeParseError);
    expect(() => parseQid(`@${SERVER}/agent/coder@x`)).toThrow(ScopeParseError);
    expect(() => parseQid("agent/coder")).toThrow(ScopeParseError);
  });

  it("answers null in the try form", () => {
    expect(tryParseQid(`@${SERVER}/agent/coder`)).not.toBeNull();
    expect(tryParseQid("agent/coder")).toBeNull();
  });
});

describe("qidKey / qidsEqual", () => {
  it("keys canonically with the version when set", () => {
    expect(qidKey(qidOf(PROJECT, "ses", "42"))).toBe(`@${SERVER}/project/penguin/ses/42`);
    expect(qidKey(qidOf(PROJECT, "ses", "42", 3))).toBe(`@${SERVER}/project/penguin/ses/42@3`);
  });

  it("compares scope, kind, id and version", () => {
    const base = qidOf(PROJECT, "ses", "42", 3);
    expect(qidsEqual(base, qidOf(PROJECT, "ses", "42", 3))).toBe(true);
    expect(qidsEqual(base, qidOf(PROJECT, "ses", "42"))).toBe(false);
    expect(qidsEqual(base, qidOf(PROJECT, "ses", "43", 3))).toBe(false);
    expect(qidsEqual(base, qidOf(ROOT, "ses", "42", 3))).toBe(false);
  });
});
