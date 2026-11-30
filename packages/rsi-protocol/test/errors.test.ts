/**
 * The RsiError envelope.
 *
 * - Given an RsiError, the envelope carries its code, phase, message and details, with the
 *   retryability and repair hint of the code unless the call site overrides them, and the HTTP
 *   status follows the code.
 * - Given no details, the envelope has no details member.
 * - Given any other thrown value, the envelope is a fixed internal-phase error that does not
 *   repeat the value's text.
 */
import { describe, expect, it } from "vitest";
import { RsiError, toRsiErrorEnvelope } from "../src/index.js";

describe("RsiError envelope", () => {
  it("carries the code's table status, retryability and a repair hint", () => {
    const error = new RsiError("revision_gap", "delta base 2 but stored 3", {
      phase: "push_traces",
      details: { stored_revision: 3 },
    });
    expect(error.status).toBe(409);
    expect(toRsiErrorEnvelope(error)).toEqual({
      error: {
        code: "revision_gap",
        message: "delta base 2 but stored 3",
        phase: "push_traces",
        retryable: true,
        repair_hint: expect.stringContaining("snapshot"),
        details: { stored_revision: 3 },
      },
    });
  });

  it("the same code can be raised in different phases", () => {
    const a = toRsiErrorEnvelope(new RsiError("unauthorized", "no token", { phase: "discovery" }));
    const b = toRsiErrorEnvelope(new RsiError("unauthorized", "no token", { phase: "skills" }));
    expect([a.error.phase, b.error.phase]).toEqual(["discovery", "skills"]);
  });

  it("a call site may override retryability and the hint", () => {
    const { error } = toRsiErrorEnvelope(
      new RsiError("rollback_failed", "x", {
        phase: "rollback",
        retryable: false,
        repair_hint: "call support",
      }),
    );
    expect(error).toMatchObject({ retryable: false, repair_hint: "call support" });
  });

  it("has no details member when none were given", () => {
    const { error } = toRsiErrorEnvelope(
      new RsiError("session_not_found", "gone", { phase: "pull_traces" }),
    );
    expect("details" in error).toBe(false);
  });

  it("a foreign exception becomes a fixed internal error that does not echo its text", () => {
    const { error } = toRsiErrorEnvelope(new Error("ENOENT /home/dev/secret-rubric.yaml"));
    expect(error.phase).toBe("internal");
    expect(JSON.stringify(error)).not.toMatch(/secret|ENOENT/);
  });

  it("a thrown string is handled the same", () => {
    expect(toRsiErrorEnvelope("boom").error.phase).toBe("internal");
  });
});
