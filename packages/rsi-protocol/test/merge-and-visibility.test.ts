/**
 * The receiver's revision arbiter and the 5-domain visibility filter.
 *
 * Revision arbitration (stored = what the receiver holds):
 * - Given a push older than stored, non-strict ignores it and reports stored_revision; strict
 *   refuses it; neither touches the stored copy.
 * - Given the same revision with the same digests, it is a duplicate (a lost ack, resent); a
 *   different content or metadata digest is a conflict that names which.
 * - Given a newer snapshot, it is accepted when its digests are the true ones for its records;
 *   a snapshot that contradicts its own digests, a bad revision or another source_id is invalid;
 *   a first snapshot needs nothing stored; a visibility change goes through as a snapshot.
 * - Given a newer delta, base_revision must be the stored revision (else a gap, also when nothing
 *   is stored), visibility must be unchanged (else invalid), and the stored records plus the
 *   appended ones must reproduce both digests (else a conflict); on success the records are merged.
 *
 * Visibility filter:
 * - Given every domain unavailable, only the five session_meta fields and the structured event_msg
 *   survive, nothing is padded with [] or "", and each domain has a gap.
 * - Given one domain hidden, exactly that domain's records and header fields go.
 * - Given partial, the records stay and a gap is added only when the source named none.
 * - A gap carried over for a domain that is now available is dropped, not merged into the output.
 * - Given a domain the map leaves out, it is treated as unknown.
 * - Given skill_usage: an empty active_skills survives only under available.
 * - The digests of the filtered snapshot cover the filtered content, and filtering again changes nothing.
 */
import { describe, expect, it } from "vitest";
import {
  arbitrateRevisionPush,
  computeSessionContentSha256,
  computeSessionMetadataSha256,
  filterSnapshotByVisibility,
  type DomainName,
  type SessionSnapshot,
  type StoredRevision,
  type TracesPushPayload,
} from "../src/index.js";
import { ALL_AVAILABLE, fullConversation, record, sealed } from "./helpers.js";

const SOURCE = "codex-dev-laptop";

function stored(snapshot: SessionSnapshot): StoredRevision {
  return {
    revision: snapshot.revision,
    content_sha256: snapshot.content_sha256,
    metadata_sha256: snapshot.metadata_sha256,
    visibility: snapshot.visibility,
    records: snapshot.records,
  };
}

const snapshotPush = (snapshot: SessionSnapshot, strict?: boolean): TracesPushPayload => ({
  mode: "snapshot",
  source_id: SOURCE,
  snapshot,
  ...(strict === undefined ? {} : { strict }),
});

/** A delta from `base` carrying `appended`, sealed with the digests of the merged session. */
function deltaPush(
  base: SessionSnapshot,
  appended: SessionSnapshot["records"],
  header: Partial<SessionSnapshot> = {},
  base_revision = base.revision,
): TracesPushPayload {
  const next = sealed({
    ...base,
    revision: base.revision + 1,
    records: [...base.records, ...appended],
    ...header,
  });
  const { records: _records, ...snapshotHeader } = next;
  return {
    mode: "delta",
    source_id: SOURCE,
    base_revision,
    header: snapshotHeader,
    append_records: appended,
  };
}

describe("revision arbitration", () => {
  const v3 = sealed({
    revision: 3,
    records: [
      record("event_msg", { type: "task_begin" }),
      record("event_msg", { type: "task_end" }),
    ],
  });
  const held = stored(v3);

  describe("older than stored", () => {
    const old = sealed({ revision: 2 });

    it("non-strict ignores it and reports the stored revision", () => {
      expect(arbitrateRevisionPush(held, snapshotPush(old))).toEqual({
        kind: "stale_ignored",
        stored_revision: 3,
      });
    });

    it("strict refuses it with snapshot_stale", () => {
      expect(arbitrateRevisionPush(held, snapshotPush(old, true))).toEqual({
        kind: "stale_rejected",
        code: "snapshot_stale",
        stored_revision: 3,
      });
    });

    it("an old delta is stale too, without reading its records", () => {
      const delta = deltaPush(sealed({ revision: 1 }), []);
      expect(arbitrateRevisionPush(held, delta)).toMatchObject({
        kind: "stale_ignored",
        stored_revision: 3,
      });
    });
  });

  describe("the same revision", () => {
    it("with both digests equal is a duplicate and stores nothing", () => {
      expect(arbitrateRevisionPush(held, snapshotPush(v3))).toEqual({
        kind: "accepted_duplicate",
        stored_revision: 3,
      });
    });

    it("a delta resent after its ack was lost is a duplicate as well", () => {
      const delta = deltaPush(sealed({ revision: 2 }), [record("event_msg", { type: "task_end" })]);
      const after = stored(
        sealed({
          revision: 3,
          records: [
            record("event_msg", { type: "task_begin" }),
            record("event_msg", { type: "task_end" }),
          ],
        }),
      );
      expect(arbitrateRevisionPush(after, delta)).toEqual({
        kind: "accepted_duplicate",
        stored_revision: 3,
      });
    });

    it("different records under the same revision conflict on content", () => {
      const other = sealed({ revision: 3, records: [record("event_msg", { type: "abort" })] });
      expect(arbitrateRevisionPush(held, snapshotPush(other))).toEqual({
        kind: "conflict",
        code: "revision_conflict",
        stored_revision: 3,
        reason: "content_sha256_mismatch",
      });
    });

    it("the same records with different metadata conflict on metadata", () => {
      const other = sealed({ revision: 3, records: v3.records, status: "interrupted" });
      expect(arbitrateRevisionPush(held, snapshotPush(other))).toMatchObject({
        kind: "conflict",
        reason: "metadata_sha256_mismatch",
      });
    });

    it("a changed updated_at alone does not conflict: it is outside the metadata digest", () => {
      const retry = sealed({
        revision: 3,
        records: v3.records,
        updated_at: "2030-01-01T00:00:00.000Z",
      });
      expect(arbitrateRevisionPush(held, snapshotPush(retry)).kind).toBe("accepted_duplicate");
    });
  });

  describe("newer than stored: snapshot", () => {
    it("is accepted whole, with exactly the records it carried", () => {
      const v4 = sealed({ revision: 4, records: [record("event_msg", { type: "abort" })] });
      const decision = arbitrateRevisionPush(held, snapshotPush(v4));
      expect(decision).toMatchObject({ kind: "accepted_new", revision: 4 });
      if (decision.kind !== "accepted_new") return;
      expect(decision.records).toEqual(v4.records);
      expect(decision.header.content_sha256).toBe(v4.content_sha256);
      expect("records" in decision.header).toBe(false);
    });

    it("the first snapshot of a session needs nothing stored", () => {
      expect(arbitrateRevisionPush(null, snapshotPush(sealed())).kind).toBe("accepted_new");
    });

    it("a snapshot whose content digest is not its records' is invalid", () => {
      const forged = { ...sealed({ revision: 4 }), content_sha256: "0".repeat(64) };
      expect(arbitrateRevisionPush(held, snapshotPush(forged))).toEqual({
        kind: "invalid",
        code: "invalid_request",
        reason: "content_sha256_mismatch",
      });
    });

    it("a snapshot whose metadata digest is not its header's is invalid", () => {
      const forged = { ...sealed({ revision: 4 }), metadata_sha256: "0".repeat(64) };
      expect(arbitrateRevisionPush(held, snapshotPush(forged))).toMatchObject({
        kind: "invalid",
        reason: "metadata_sha256_mismatch",
      });
    });

    it.each([0, -1, 1.5, Number.NaN])("revision %s is invalid", (revision) => {
      expect(arbitrateRevisionPush(null, snapshotPush(sealed({ revision })))).toEqual({
        kind: "invalid",
        code: "invalid_request",
        reason: "revision_not_positive_integer",
      });
    });

    it("a payload source_id that is not the snapshot's is invalid", () => {
      const push = { ...snapshotPush(sealed()), source_id: "someone-else" };
      expect(arbitrateRevisionPush(null, push)).toMatchObject({
        kind: "invalid",
        reason: "source_id_mismatch",
      });
    });

    it("a visibility upgrade or downgrade is accepted as a snapshot", () => {
      const v4 = sealed({
        revision: 4,
        visibility: { ...ALL_AVAILABLE, tool_calls: "unavailable" },
        records: [],
      });
      expect(arbitrateRevisionPush(held, snapshotPush(v4)).kind).toBe("accepted_new");
    });
  });

  describe("newer than stored: delta", () => {
    const tail = [record("event_msg", { type: "abort" })];

    it("appends to the stored records and reproduces the digests", () => {
      const decision = arbitrateRevisionPush(held, deltaPush(v3, tail));
      expect(decision).toMatchObject({ kind: "accepted_new", revision: 4 });
      if (decision.kind !== "accepted_new") return;
      expect(decision.records).toEqual([...v3.records, ...tail]);
      expect(decision.header.content_sha256).toBe(computeSessionContentSha256(decision.records));
      expect(decision.header.metadata_sha256).toBe(computeSessionMetadataSha256(decision.header));
    });

    it("a delta on a revision the receiver does not hold is a gap", () => {
      expect(arbitrateRevisionPush(held, deltaPush(v3, tail, {}, 2))).toEqual({
        kind: "gap",
        code: "revision_gap",
        stored_revision: 3,
        base_revision: 2,
      });
    });

    it("a delta skipping ahead (revision 6 on base 4) is a gap", () => {
      expect(arbitrateRevisionPush(held, deltaPush(v3, tail, { revision: 6 }, 4))).toMatchObject({
        kind: "gap",
      });
    });

    it("a delta for a session nothing is stored for is a gap", () => {
      expect(arbitrateRevisionPush(null, deltaPush(sealed(), tail))).toMatchObject({
        kind: "gap",
        stored_revision: 0,
      });
    });

    it("a delta whose digests do not follow from stored plus appended conflicts", () => {
      const push = deltaPush(v3, tail);
      if (push.mode !== "delta") throw new Error("unreachable");
      push.append_records = [record("event_msg", { type: "task_begin" })];
      expect(arbitrateRevisionPush(held, push)).toMatchObject({
        kind: "conflict",
        code: "revision_conflict",
        reason: "content_sha256_mismatch",
      });
    });

    it("a delta whose metadata digest is wrong conflicts on metadata", () => {
      const push = deltaPush(v3, tail);
      if (push.mode !== "delta") throw new Error("unreachable");
      push.header = { ...push.header, metadata_sha256: "0".repeat(64) };
      expect(arbitrateRevisionPush(held, push)).toMatchObject({
        kind: "conflict",
        reason: "metadata_sha256_mismatch",
      });
    });

    it("a delta that changes visibility must be a snapshot instead", () => {
      const push = deltaPush(v3, tail, { visibility: { ...ALL_AVAILABLE, raw_log: "partial" } });
      expect(arbitrateRevisionPush(held, push)).toEqual({
        kind: "invalid",
        code: "invalid_request",
        reason: "visibility_change_requires_snapshot",
      });
    });

    it("a visibility map that only spells an unknown domain differently counts as unchanged", () => {
      const sparse = { ...v3, visibility: { ...ALL_AVAILABLE, subagents: "unknown" as const } };
      const push = deltaPush(sparse, tail);
      const { subagents: _omitted, ...rest } = sparse.visibility;
      const heldSparse = { ...stored(sparse), visibility: rest as StoredRevision["visibility"] };
      expect(arbitrateRevisionPush(heldSparse, push).kind).toBe("accepted_new");
    });

    it("a negative base_revision is invalid", () => {
      expect(arbitrateRevisionPush(held, deltaPush(v3, tail, {}, -1))).toEqual({
        kind: "invalid",
        code: "invalid_request",
        reason: "base_revision_not_non_negative_integer",
      });
    });
  });
});

describe("visibility filter", () => {
  const META_KEYS = ["model_context_window", "model_id", "provider", "session_id", "source"];

  function snapshotWith(
    visibility: Partial<Record<DomainName, SessionSnapshot["visibility"][DomainName]>>,
    extra: Partial<SessionSnapshot> = {},
  ): SessionSnapshot {
    return sealed({
      records: fullConversation(),
      workspace: "/home/dev/repo",
      raw_path: ["/home/dev/.codex/sessions/s1.jsonl"],
      child_sessions: [{ session_id: "child-1", relation: "subagent", readable: true }],
      active_skills: ["review-helper"],
      skill_evidence: [
        {
          name: "review-helper",
          layer: "used",
          method: "explicit_invocation",
          confidence: "deterministic",
        },
      ],
      visibility: { ...ALL_AVAILABLE, ...visibility },
      ...extra,
    });
  }

  const payloadTypes = (s: SessionSnapshot) =>
    s.records.map((r) => (r.payload as { type?: string }).type ?? r.type);

  it("everything available passes through unchanged and adds no gap", () => {
    const input = snapshotWith({});
    const out = filterSnapshotByVisibility(input);
    expect(out.records).toEqual(input.records);
    expect(out.gaps).toBeUndefined();
    expect(out.active_skills).toEqual(["review-helper"]);
    expect(out.content_sha256).toBe(input.content_sha256);
  });

  describe("every domain unavailable", () => {
    const out = filterSnapshotByVisibility(
      snapshotWith({
        messages: "unavailable",
        tool_calls: "unavailable",
        skill_usage: "unavailable",
        subagents: "unavailable",
        raw_log: "unavailable",
      }),
    );

    it("keeps session_meta's five fields and no others", () => {
      const meta = out.records.find((r) => r.type === "session_meta")!;
      expect(Object.keys(meta.payload).sort()).toEqual(META_KEYS);
    });

    it("keeps the structured event_msg and nothing else", () => {
      expect(payloadTypes(out)).toEqual([
        "session_meta",
        "task_begin",
        "request_begin",
        "request_end",
        "compaction_begin",
        "session_update",
        "abort",
        "task_end",
      ]);
    });

    it("omits the fields instead of padding them", () => {
      for (const field of [
        "workspace",
        "raw_path",
        "child_sessions",
        "active_skills",
        "skill_evidence",
      ]) {
        expect(field in out).toBe(false);
      }
    });

    it("explains each missing domain with a gap, sorted by domain", () => {
      expect(out.gaps).toEqual([
        { domain: "messages", reason: "unsupported" },
        { domain: "raw_log", reason: "unsupported" },
        { domain: "skill_usage", reason: "unsupported" },
        { domain: "subagents", reason: "unsupported" },
        { domain: "tool_calls", reason: "unsupported" },
      ]);
    });
  });

  it("hiding messages removes conversation, token_usage, hooks and the system prompt, and only those", () => {
    const out = filterSnapshotByVisibility(snapshotWith({ messages: "unavailable" }));
    expect(payloadTypes(out)).not.toContain("text");
    expect(payloadTypes(out)).not.toContain("token_usage");
    expect(payloadTypes(out)).not.toContain("hook");
    expect(payloadTypes(out)).toEqual(
      expect.arrayContaining(["tool_call", "tool_call_output", "subagent"]),
    );
    const meta = out.records[0]!.payload as unknown as Record<string, unknown>;
    expect("system_prompt" in meta).toBe(false);
    expect(meta.workspace).toBe("/home/dev/repo");
  });

  it("hiding tool_calls removes calls, outputs, the tool list, approvals and MCP events", () => {
    const visible = filterSnapshotByVisibility(snapshotWith({}));
    expect(payloadTypes(visible)).toEqual(
      expect.arrayContaining(["mcp_connect_begin", "mcp_connect_end"]),
    );
    const out = filterSnapshotByVisibility(snapshotWith({ tool_calls: "unknown" }));
    for (const type of [
      "tool_call",
      "tool_call_output",
      "tool_list_ready",
      "approval_decision",
      "mcp_connect_begin",
      "mcp_connect_end",
    ]) {
      expect(payloadTypes(out)).not.toContain(type);
    }
    expect(payloadTypes(out)).toContain("text");
    expect(out.gaps).toEqual([{ domain: "tool_calls", reason: "unreported" }]);
  });

  it("hiding subagents removes subagent pointers and child_sessions", () => {
    const out = filterSnapshotByVisibility(snapshotWith({ subagents: "unavailable" }));
    expect(payloadTypes(out)).not.toContain("subagent");
    expect("child_sessions" in out).toBe(false);
    expect(out.workspace).toBe("/home/dev/repo");
  });

  it("hiding raw_log removes raw_path, workspace and the meta's agent_state and workspace", () => {
    const out = filterSnapshotByVisibility(snapshotWith({ raw_log: "unavailable" }));
    const meta = out.records[0]!.payload as unknown as Record<string, unknown>;
    expect(meta).not.toHaveProperty("agent_state");
    expect(meta).not.toHaveProperty("workspace");
    expect(meta.system_prompt).toBe("You are a coding agent.");
    expect(out).not.toHaveProperty("raw_path");
    expect(out).not.toHaveProperty("workspace");
  });

  it("hiding skill_usage removes the skill fields", () => {
    const out = filterSnapshotByVisibility(snapshotWith({ skill_usage: "unavailable" }));
    expect(out).not.toHaveProperty("active_skills");
    expect(out).not.toHaveProperty("skill_evidence");
    expect(out.records).toEqual(snapshotWith({}).records);
  });

  describe("partial", () => {
    it("keeps what was read and adds a truncated gap when the source named none", () => {
      const out = filterSnapshotByVisibility(snapshotWith({ messages: "partial" }));
      expect(payloadTypes(out)).toContain("text");
      expect(out.gaps).toEqual([{ domain: "messages", reason: "truncated" }]);
    });

    it("keeps the source's own gap and does not add a second", () => {
      const gap = {
        domain: "messages" as const,
        reason: "not_captured" as const,
        detail: { lost_from: "a", lost_to: "b" },
      };
      const out = filterSnapshotByVisibility(
        snapshotWith({ messages: "partial" }, { gaps: [gap] }),
      );
      expect(out.gaps).toEqual([gap]);
    });
  });

  describe("unknown and missing", () => {
    it("a domain the map does not name is treated as unknown: removed, with an unreported gap", () => {
      const input = snapshotWith({});
      const { subagents: _gone, ...partialMap } = input.visibility;
      const out = filterSnapshotByVisibility({
        ...input,
        visibility: partialMap as SessionSnapshot["visibility"],
      });
      expect(out.visibility.subagents).toBe("unknown");
      expect(payloadTypes(out)).not.toContain("subagent");
      expect(out.gaps).toEqual([{ domain: "subagents", reason: "unreported" }]);
    });
  });

  it("drops a stale gap for a domain the effective visibility marks available", () => {
    const out = filterSnapshotByVisibility(
      snapshotWith({}, { gaps: [{ domain: "messages", reason: "not_captured" }] }),
    );
    expect(out).not.toHaveProperty("gaps");
  });

  describe("an empty skill list", () => {
    it("under available means checked and none: it stays", () => {
      const out = filterSnapshotByVisibility(
        snapshotWith({}, { active_skills: [], skill_evidence: [] }),
      );
      expect(out.active_skills).toEqual([]);
    });

    it("under partial claims nothing: it is omitted", () => {
      const out = filterSnapshotByVisibility(
        snapshotWith({ skill_usage: "partial" }, { active_skills: [], skill_evidence: [] }),
      );
      expect(out).not.toHaveProperty("active_skills");
      expect(out).not.toHaveProperty("skill_evidence");
    });

    it("under partial with real evidence keeps it", () => {
      const out = filterSnapshotByVisibility(snapshotWith({ skill_usage: "partial" }));
      expect(out.active_skills).toEqual(["review-helper"]);
    });
  });

  it("the digests describe the filtered snapshot, and a second pass is a no-op", () => {
    const once = filterSnapshotByVisibility(
      snapshotWith({ messages: "unavailable", raw_log: "partial" }),
    );
    expect(once.content_sha256).toBe(computeSessionContentSha256(once.records));
    expect(once.metadata_sha256).toBe(computeSessionMetadataSha256(once));
    expect(filterSnapshotByVisibility(once)).toEqual(once);
  });

  it("a filtered snapshot is accepted by the arbiter as a first snapshot", () => {
    const out = filterSnapshotByVisibility(snapshotWith({ messages: "unavailable" }));
    expect(arbitrateRevisionPush(null, snapshotPush(out)).kind).toBe("accepted_new");
  });

  it("does not modify the snapshot it was given", () => {
    const input = snapshotWith({ messages: "unavailable" });
    const before = structuredClone(input);
    filterSnapshotByVisibility(input);
    expect(input).toEqual(before);
  });

  it("an event type this version does not know is held back with raw_log, not leaked", () => {
    const input = snapshotWith({ raw_log: "unavailable" });
    input.records = [...input.records, record("event_msg", { type: "future_event" })];
    expect(payloadTypes(filterSnapshotByVisibility(input))).not.toContain("future_event");
    const kept = filterSnapshotByVisibility({ ...input, visibility: { ...ALL_AVAILABLE } });
    expect(payloadTypes(kept)).toContain("future_event");
  });
});
