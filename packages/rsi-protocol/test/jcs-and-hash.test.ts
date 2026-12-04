/**
 * RFC 8785 canonical JSON and the six domain-separated digests.
 *
 * - Given the RFC's own example and number table, canonicalize writes the RFC's bytes.
 * - Given keys outside the BMP, the order is UTF-16 code units, not code points.
 * - Given -0, it is written as 0; given a value JSON cannot hold (NaN, Infinity, undefined at the
 *   root or in an array, bigint, function, symbol, a lone surrogate, a Date, a cycle), it throws
 *   instead of producing a digest of something else; an undefined object member is omitted.
 * - Given PRFC-0028's official proof, both evaluation_ids and the proof_sha256 are reproduced
 *   digit for digit; a measured number, or a member this version does not know, moves the digest.
 * - Given a session's records, the content digest follows record order and ignores key order.
 * - Given a snapshot header, the metadata digest ignores revision, the digests, updated_at, sync,
 *   summary, integrity, skills and records, tracks every field in the fixed subset, and does not
 *   depend on the order children and gaps were listed in.
 * - Given Skill files, the digest sorts by UTF-8 bytes (not UTF-16), frames each file by length
 *   so a content change cannot masquerade as a path change, and refuses a duplicate path.
 * - Given Benchmark files, only benchmark_config.toml and CASE-* contents count: scoreboard.yaml,
 *   .jobs and dotfiles never move the digest, and the digest is not a Skill digest of the same bytes.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  canonicalize,
  computeBenchmarkContentSha256,
  computeEvaluationId,
  computeProofSha256,
  computeSessionContentSha256,
  computeSessionMetadataSha256,
  computeSkillBundleSha256,
  type VerificationProof,
} from "../src/index.js";
import { PRFC_VECTORS, prfcProof, record, sealed } from "./helpers.js";

const sha256 = (...parts: (string | Uint8Array)[]): string => {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(typeof part === "string" ? Buffer.from(part) : part);
  return hash.digest("hex");
};

describe("RFC 8785 canonical JSON", () => {
  it("the RFC's own example canonicalizes to the RFC's bytes", () => {
    const input = JSON.parse(
      String.raw`{"numbers":[333333333.33333329,1E30,4.50,2e-3,0.000000000000000000000000001],"string":"\u20ac$\u000F\u000aA'\u0042\u0022\u005c\\\"\/","literals":[null,true,false]}`,
    );
    expect(canonicalize(input)).toBe(
      String.raw`{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],"string":"€$\u000f\nA'B\"\\\\\"/"}`,
    );
  });

  it.each([
    [0, "0"],
    [-0, "0"],
    [1e21, "1e+21"],
    [1e-7, "1e-7"],
    [0.000001, "0.000001"],
    [9007199254740993, "9007199254740992"],
    [-1.5e300, "-1.5e+300"],
  ])("the number %s is written as %s", (value, expected) => {
    expect(canonicalize(value)).toBe(expected);
  });

  it("keys sort by UTF-16 code units, so an astral key sorts before U+FB33", () => {
    const keys = ["\u20ac", "\r", "\ufb33", "1", "\ud83d\ude00", "\u0080", "\u00f6"];
    const out = canonicalize(Object.fromEntries(keys.map((key) => [key, null])));
    expect(out).toBe(
      '{"\\r":null,"1":null,"\u0080":null,"\u00f6":null,"\u20ac":null,"\ud83d\ude00":null,"\ufb33":null}',
    );
  });

  it("a nested object and an array keep array order and sort inner keys", () => {
    expect(canonicalize({ b: [{ z: 1, a: 2 }, 3], a: { y: true, x: null } })).toBe(
      '{"a":{"x":null,"y":true},"b":[{"a":2,"z":1},3]}',
    );
  });

  it("an undefined object member is omitted, as if it were never there", () => {
    expect(canonicalize({ a: 1, b: undefined })).toBe(canonicalize({ a: 1 }));
  });

  it.each([
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
    ["undefined at the root", undefined],
    ["a bigint", 10n],
    ["a function", () => 1],
    ["a symbol", Symbol("x")],
    ["undefined in an array", [1, undefined]],
    ["a nested NaN", { a: [Number.NaN] }],
    ["a lone high surrogate", "\ud83d"],
    ["a lone low surrogate in a key", { "\ude00": 1 }],
    ["a Date", new Date(0)],
    ["a Map", new Map()],
  ])("%s throws instead of producing a different document", (_label, value) => {
    expect(() => canonicalize(value)).toThrow();
  });

  it("a circular structure throws", () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(() => canonicalize(loop)).toThrow(/circular/);
  });

  it("the same object met twice (not circular) is written twice", () => {
    const shared = { a: 1 };
    expect(canonicalize([shared, shared])).toBe('[{"a":1},{"a":1}]');
  });
});

describe("PRFC-0028 test vectors", () => {
  it("both evaluation_ids of the official proof are reproduced", () => {
    const proof = prfcProof();
    expect(computeEvaluationId(proof.baseline)).toBe(PRFC_VECTORS.baseline_evaluation_id);
    expect(computeEvaluationId(proof.candidate)).toBe(PRFC_VECTORS.candidate_evaluation_id);
  });

  it("the proof_sha256 of the official proof is reproduced from the proof without it", () => {
    const { proof_sha256, ...unsigned } = prfcProof();
    expect(proof_sha256).toBe(PRFC_VECTORS.proof_sha256);
    expect(computeProofSha256(unsigned)).toBe(PRFC_VECTORS.proof_sha256);
  });

  it("changing any measured number changes the evaluation_id", () => {
    const side = prfcProof().baseline;
    const bumped = {
      ...side,
      metrics: { ...side.metrics, tokens: { input: 18001, output: 4200 } },
    };
    expect(computeEvaluationId(bumped)).not.toBe(computeEvaluationId(side));
  });

  it("a Skill that is absent hashes as the word absent, whether null, undefined or missing", () => {
    const side = prfcProof().baseline;
    const absent = computeEvaluationId({ ...side, bundle_sha256: null });
    expect(computeEvaluationId({ ...side, bundle_sha256: undefined })).toBe(absent);
    expect(absent).not.toBe(computeEvaluationId(side));
  });
});

describe("session content digest", () => {
  const a = record("event_msg", { type: "task_begin" });
  const b = record("model_msg", { type: "text", role: "user", text: "hi" });

  it("is the domain-tagged SHA-256 of the records' canonical JSON", () => {
    expect(computeSessionContentSha256([a])).toBe(
      sha256(
        "rsi-session-v1\0",
        '[{"payload":{"type":"task_begin"},"timestamp":"2026-11-26T10:00:00.000Z","type":"event_msg"}]',
      ),
    );
  });

  it("follows record order: the same records reordered are a different session", () => {
    expect(computeSessionContentSha256([a, b])).not.toBe(computeSessionContentSha256([b, a]));
  });

  it("ignores the key order inside a record", () => {
    const shuffled = { type: "event_msg", payload: { type: "task_begin" }, timestamp: a.timestamp };
    expect(computeSessionContentSha256([shuffled as typeof a])).toBe(
      computeSessionContentSha256([a]),
    );
  });
});

describe("session metadata digest", () => {
  const base = sealed({
    workspace: "/repo",
    child_sessions: [
      { session_id: "c2", relation: "subagent", readable: true },
      { session_id: "c1", relation: "subagent", readable: true },
    ],
    gaps: [
      { domain: "subagents", reason: "unsupported" },
      { domain: "messages", reason: "truncated" },
    ],
  });
  const digest = computeSessionMetadataSha256(base);

  it.each([
    ["revision", { revision: 9 }],
    ["content_sha256", { content_sha256: "x" }],
    ["metadata_sha256", { metadata_sha256: "x" }],
    ["updated_at", { updated_at: "2027-01-01T00:00:00.000Z" }],
    ["sync", { sync: { state: "stale" as const } }],
    ["summary", { summary: { text: "changed" } }],
    ["integrity", { integrity: { dropped_lines: 3, torn_tail: true } }],
    ["active_skills", { active_skills: ["review-helper"] }],
    ["skill_evidence", { skill_evidence: [] }],
    ["contexts", { contexts: [{ id: 1 }] }],
    ["tasks", { tasks: [{ id: 1 }] }],
    ["records", { records: [] }],
  ])("a retry that changes only %s keeps the same digest", (_field, change) => {
    expect(computeSessionMetadataSha256({ ...base, ...change })).toBe(digest);
  });

  it.each([
    ["status", { status: "running" as const }],
    ["workspace", { workspace: "/other" }],
    ["ended_at", { ended_at: "2026-11-26T11:00:00.000Z" }],
    ["parent_session_id", { parent_session_id: "p" }],
    ["forked_from_id", { forked_from_id: "f" }],
    ["harness_version", { harness_version: "0.172.0" }],
    ["normalization", { normalization: "native" as const }],
    ["raw_path", { raw_path: ["/log"] }],
    ["visibility", { visibility: { ...base.visibility, raw_log: "partial" as const } }],
    ["gaps", { gaps: [{ domain: "messages" as const, reason: "policy" as const }] }],
  ])("a change to %s is a different digest", (_field, change) => {
    expect(computeSessionMetadataSha256({ ...base, ...change })).not.toBe(digest);
  });

  it("does not depend on the order children and gaps were listed in", () => {
    const reordered = {
      ...base,
      child_sessions: [...base.child_sessions!].reverse(),
      gaps: [...base.gaps!].reverse(),
    };
    expect(computeSessionMetadataSha256(reordered)).toBe(digest);
  });
});

describe("Skill and Benchmark directory digests", () => {
  const file = (rel_path: string, text: string) => ({ rel_path, bytes: Buffer.from(text) });

  it("sorts files by UTF-8 bytes: U+FF5E (EF BD 9E) before U+1F600 (F0 9F 98 80)", () => {
    const fullwidth = file("\uff5e.md", "A");
    const emoji = file("\u{1f600}.md", "B");
    const frame = (f: { rel_path: string; bytes: Buffer }) => [
      f.rel_path,
      "\0",
      String(f.bytes.length),
      "\0",
      f.bytes,
      "\0",
    ];
    const expected = sha256("rsi-skill-v1\0", ...frame(fullwidth), ...frame(emoji));
    expect(computeSkillBundleSha256([emoji, fullwidth])).toBe(expected);
    expect(computeSkillBundleSha256([fullwidth, emoji])).toBe(expected);
  });

  it("frames each file by length, so moving bytes between a path and a body changes the digest", () => {
    const one = computeSkillBundleSha256([file("a", "b\0")]);
    const other = computeSkillBundleSha256([file("a\0", "b")]);
    expect(one).not.toBe(other);
  });

  it("two files with the same path cannot be hashed", () => {
    expect(() => computeSkillBundleSha256([file("a.md", "1"), file("a.md", "2")])).toThrow(
      /duplicate/,
    );
  });

  it("raw bytes count, not a text decoding of them", () => {
    const x = computeSkillBundleSha256([{ rel_path: "b.bin", bytes: Uint8Array.of(0xff) }]);
    const y = computeSkillBundleSha256([{ rel_path: "b.bin", bytes: Uint8Array.of(0xfe) }]);
    expect(x).not.toBe(y);
  });

  describe("Benchmark", () => {
    const covered = [
      file("benchmark_config.toml", "runs_per_case = 2\n"),
      file("CASE-1/prompt.md", "fix it"),
      file("CASE-1/workspace/src/a.ts", "export {}"),
      file("CASE-2/prompt.md", "write it"),
    ];
    const digest = computeBenchmarkContentSha256(covered);

    it.each([
      ["scoreboard.yaml", file("scoreboard.yaml", "v0: 1")],
      ["a .jobs file", file(".jobs/run-1/result.json", "{}")],
      ["a dotfile at the root", file(".gitignore", "x")],
      ["a dotfile inside a case", file("CASE-1/.DS_Store", "x")],
      ["a dot directory inside a case", file("CASE-1/.cache/x", "x")],
      ["another root file", file("README.md", "x")],
      ["a directory that is not a case", file("notes/CASE-9.md", "x")],
    ])("%s is not part of the Benchmark's identity", (_what, extra) => {
      expect(computeBenchmarkContentSha256([...covered, extra])).toBe(digest);
    });

    it("a changed case file is a different Benchmark", () => {
      const edited = covered.map((f) =>
        f.rel_path === "CASE-2/prompt.md" ? file(f.rel_path, "write it well") : f,
      );
      expect(computeBenchmarkContentSha256(edited)).not.toBe(digest);
    });

    it("the listing order does not matter", () => {
      expect(computeBenchmarkContentSha256([...covered].reverse())).toBe(digest);
    });

    it("is not the Skill digest of the same bytes: the domain tag separates them", () => {
      expect(computeBenchmarkContentSha256(covered)).not.toBe(computeSkillBundleSha256(covered));
    });
  });
});

describe("proof digest", () => {
  it("covers every member, including ones this version does not know", () => {
    const { proof_sha256: _sig, ...unsigned } = prfcProof();
    const extended = { ...unsigned, future_field: 1 } as Omit<VerificationProof, "proof_sha256">;
    expect(computeProofSha256(extended)).not.toBe(PRFC_VECTORS.proof_sha256);
  });
});
