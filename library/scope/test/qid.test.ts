import { describe, expect, it } from "vitest";
import {
  formatQid,
  parseQid,
  qidFromRef,
  qidKey,
  qidOf,
  qidsEqual,
  tryParseQid,
} from "../src/qid.js";
import { formatResourceRef, resourceRefOf } from "../src/resource-ref.js";
import { scopeOf } from "../src/scope.js";
import { ScopeParseError } from "../src/errors.js";

const SERVER = "111111112";
const SCOPE_UID = "scope-penguin";

describe("formatQid", () => {
  it("spells the tuple out behind the qid: scheme", () => {
    expect(formatQid(qidOf(SERVER, SCOPE_UID, "agent", "coder"))).toBe(
      `qid:${SERVER}/${SCOPE_UID}/agent/coder`,
    );
    expect(formatQid(qidOf(SERVER, SCOPE_UID, "file", "archive.tar.gz"))).toBe(
      `qid:${SERVER}/${SCOPE_UID}/file/archive.tar.gz`,
    );
  });

  it("appends @<vers> when the version is set or asked for", () => {
    expect(formatQid(qidOf(SERVER, SCOPE_UID, "ses", "x"), { withVers: true })).toBe(
      `qid:${SERVER}/${SCOPE_UID}/ses/x`,
    );
    expect(formatQid(qidOf(SERVER, SCOPE_UID, "ses", "x", 0), { withVers: false })).toBe(
      `qid:${SERVER}/${SCOPE_UID}/ses/x`,
    );
    expect(formatQid(qidOf(SERVER, SCOPE_UID, "ses", "x", 42))).toBe(
      `qid:${SERVER}/${SCOPE_UID}/ses/x@42`,
    );
  });

  it("rejects malformed serverIds, uids, kinds and versions", () => {
    expect(() => formatQid(qidOf("deadbeef", SCOPE_UID, "agent", "coder"))).toThrow(
      ScopeParseError,
    );
    expect(() => formatQid(qidOf(SERVER, "scope penguin", "agent", "coder"))).toThrow(
      ScopeParseError,
    );
    expect(() => formatQid(qidOf(SERVER, SCOPE_UID, "Agent", "coder"))).toThrow(ScopeParseError);
    expect(() => formatQid(qidOf(SERVER, SCOPE_UID, "agent", "co der"))).toThrow(ScopeParseError);
    expect(() => formatQid(qidOf(SERVER, SCOPE_UID, "agent", "coder", -1))).toThrow(
      ScopeParseError,
    );
    expect(() => formatQid(qidOf(SERVER, SCOPE_UID, "agent", "coder", 1.5))).toThrow(
      ScopeParseError,
    );
  });

  it("rejects a Qid whose fields are not strings at all", () => {
    expect(() =>
      formatQid({ serverId: SERVER, scopeUid: SCOPE_UID, kind: "agent", resourceUid: 42 as never }),
    ).toThrow(ScopeParseError);
  });
});

describe("parseQid", () => {
  it("parses its own output back, version included", () => {
    const qid = qidOf(SERVER, SCOPE_UID, "ses", "42-fix-auth", 7);
    expect(parseQid(formatQid(qid))).toEqual(qid);
    expect(parseQid(`qid:${SERVER}/${SCOPE_UID}/ses/x@0`)!.vers).toBe(0);
  });

  it("rejects anything that is not the tuple", () => {
    expect(() => parseQid(`@${SERVER}/agent/coder`)).toThrow(ScopeParseError); // a ResourceRef, not a Qid
    expect(() => parseQid(`qid:${SERVER}/${SCOPE_UID}/agent`)).toThrow(ScopeParseError);
    expect(() => parseQid(`qid:${SERVER}/${SCOPE_UID}/agent/coder/extra`)).toThrow(ScopeParseError);
    expect(() => parseQid(`qid:${SERVER}/${SCOPE_UID}/agent/coder@x`)).toThrow(ScopeParseError);
    expect(() => parseQid("agent/coder")).toThrow(ScopeParseError);
    expect(() => parseQid("")).toThrow(ScopeParseError);
    expect(() => parseQid(42 as never)).toThrow(ScopeParseError);
  });

  it("answers null in the try form", () => {
    expect(tryParseQid(`qid:${SERVER}/${SCOPE_UID}/agent/coder`)).not.toBeNull();
    expect(tryParseQid(`@${SERVER}/agent/coder`)).toBeNull();
    expect(tryParseQid("agent/coder")).toBeNull();
  });
});

describe("qidFromRef", () => {
  it("bridges the readable ref and the owner-minted uids", () => {
    const ref = resourceRefOf(
      scopeOf(SERVER, [{ kind: "project", id: "penguin" }]),
      "agent",
      "coder",
    );
    const qid = qidFromRef(ref, { scopeUid: SCOPE_UID, resourceUid: "agent-1234" });
    expect(qid).toEqual({
      serverId: SERVER,
      scopeUid: SCOPE_UID,
      kind: "agent",
      resourceUid: "agent-1234",
    });
    // the Qid's text carries the owner-minted uid — the ref's readable `coder` stays on the ref
    expect(formatQid(qid, { withVers: true })).toBe(`qid:${SERVER}/${SCOPE_UID}/agent/agent-1234`);
    expect(formatResourceRef(ref)).toBe(`@${SERVER}/project/penguin/agent/coder`);
  });

  it("carries the version through", () => {
    const ref = resourceRefOf(scopeOf(SERVER), "ses", "x");
    expect(qidFromRef(ref, { scopeUid: SCOPE_UID, resourceUid: "x", vers: 3 }).vers).toBe(3);
  });
});

describe("qidKey / qidsEqual", () => {
  it("keys canonically with the version when set", () => {
    expect(qidKey(qidOf(SERVER, SCOPE_UID, "ses", "42"))).toBe(`qid:${SERVER}/${SCOPE_UID}/ses/42`);
    expect(qidKey(qidOf(SERVER, SCOPE_UID, "ses", "42", 3))).toBe(
      `qid:${SERVER}/${SCOPE_UID}/ses/42@3`,
    );
  });

  it("compares serverId, scopeUid, kind, resourceUid and version", () => {
    const base = qidOf(SERVER, SCOPE_UID, "ses", "42", 3);
    expect(qidsEqual(base, qidOf(SERVER, SCOPE_UID, "ses", "42", 3))).toBe(true);
    expect(qidsEqual(base, qidOf(SERVER, SCOPE_UID, "ses", "42"))).toBe(false);
    expect(qidsEqual(base, qidOf(SERVER, SCOPE_UID, "ses", "43", 3))).toBe(false);
    expect(qidsEqual(base, qidOf(SERVER, "scope-other", "ses", "42", 3))).toBe(false);
    expect(qidsEqual(base, qidOf("222222223", SCOPE_UID, "ses", "42", 3))).toBe(false);
  });

  it("returns strictly frozen Qid objects from qidOf and parseQid (R2 MAJOR-3)", () => {
    const built = qidOf(SERVER, SCOPE_UID, "ses", "42");
    const builtVers = qidOf(SERVER, SCOPE_UID, "ses", "42", 2);
    const parsed = parseQid(formatQid(built));
    const parsedVers = parseQid(formatQid(builtVers));
    for (const q of [built, builtVers, parsed, parsedVers]) {
      expect(Object.isFrozen(q)).toBe(true);
      expect(() => {
        (q as { resourceUid: string }).resourceUid = "tampered";
      }).toThrow(TypeError);
    }
  });

  it("survives a slug rename: the Qid never carries the readable path", () => {
    // the readable path renamed from `penguin` to `penguin-renamed` — same owner-minted uids
    const before = qidOf(SERVER, SCOPE_UID, "ses", "42");
    const after = qidOf(SERVER, SCOPE_UID, "ses", "42");
    expect(qidsEqual(before, after)).toBe(true);
    expect(formatResourceRefText("penguin")).not.toBe(formatResourceRefText("penguin-renamed"));
  });
});

/** Formats two readable refs around a rename, to contrast them with the Qids above. */
function formatResourceRefText(slug: string): string {
  return formatResourceRef(
    resourceRefOf(scopeOf(SERVER, [{ kind: "project", id: slug }]), "ses", "42"),
  );
}
