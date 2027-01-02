/**
 * Putting a call to a person (src/runtime/approvals.ts, makeApprove).
 *
 * - Given a call put again while its question is open, then all of them wait for the one answer,
 *   also when the approval mode has changed meanwhile.
 * - Given the run that asked stopped, then its question ends with "deny", and nothing is asked
 *   for it any more.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { toolCall } from "@prismshadow/penguin-core";
import { ApprovalRegistry, makeApprove } from "../src/runtime/approvals.js";
import type { PendingApproval } from "../src/runtime/approvals.js";
import type { ApprovalMode } from "../src/session.js";

const call = toolCall({ name: "write_file", arguments: '{"file_path":"a"}', toolCallId: "c" });
const childCall = { ...call, origin: ["child"] };

let mode: ApprovalMode;
let asked: PendingApproval[];
let registry: ApprovalRegistry;
let approve: ReturnType<typeof makeApprove>;
beforeEach(() => {
  mode = "always-ask";
  asked = [];
  registry = new ApprovalRegistry((type, question) => {
    if (type === "approval_request") asked.push(question);
  });
  approve = makeApprove({ getMode: () => mode, toolPermission: () => "rw", registry });
});

describe("a call put to a person", () => {
  it.each(["allow-all", "deny-all"] as const)(
    "is asked about once, and the answer stands for all, in %s too",
    async (later) => {
      const decisions = [approve(childCall), approve(childCall)];
      mode = later;
      decisions.push(approve(childCall));
      expect(asked).toHaveLength(1);
      const answer = later === "allow-all" ? "deny" : "allow";
      expect(registry.decide(asked[0]!.id, answer)).toBe(true);
      expect(await Promise.all(decisions)).toEqual([answer, answer, answer]);
      expect(registry.size).toBe(0);
    },
  );

  it("ends with the run that asked", async () => {
    const run = new AbortController();
    const open = approve(call, undefined, run.signal);
    run.abort();
    expect(await open).toBe("deny");
    expect(await approve(call, undefined, run.signal)).toBe("deny");
    expect(asked).toHaveLength(1);
    expect(registry.size).toBe(0);
  });
});
