/**
 * The two looks at a call's paths around the question (src/runtime/approvals.ts, makeApprove),
 * with the looks themselves held here: they wait for the disk, and other things happen meanwhile.
 *
 * - Given a look that is under way, then no question is open; it comes with what the look found.
 * - Given a call put twice before its question is there, then the person is asked once, and an
 *   allowed call is measured against what that question said, whichever look it came from.
 * - Given the run that asked stopped during the first look, then nothing is asked; during the
 *   second, then the call is not allowed.
 * - Given an allowed call whose path can no longer be checked, then it is asked again, once.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toolCall } from "@prismshadow/penguin-core";
import type { OutsidePath } from "@prismshadow/penguin-core/interfaces";
import { ApprovalRegistry, makeApprove } from "../src/runtime/approvals.js";
import type { PendingApproval } from "../src/runtime/approvals.js";

/** The looks under way, oldest first: each ends when the test says what it found. */
const looks: ((found: OutsidePath | undefined) => void)[] = [];
vi.mock("../src/runtime/outside-workspace.js", () => ({
  outsideWorkspace: () => new Promise<OutsidePath | undefined>((found) => looks.push(found)),
}));

const call = toolCall({ name: "write_file", arguments: '{"file_path":"a"}', toolCallId: "c" });
const childCall = { ...call, origin: ["child"] };
const to = (path: string): OutsidePath => ({ path });
const turn = () => new Promise((resolve) => setImmediate(resolve));

let asked: PendingApproval[];
let registry: ApprovalRegistry;
let run: AbortController;
let approve: ReturnType<typeof makeApprove>;
beforeEach(() => {
  looks.length = 0;
  asked = [];
  registry = new ApprovalRegistry((type, question) => {
    if (type === "approval_request") asked.push(question);
  });
  run = new AbortController();
  approve = makeApprove({
    getMode: () => "always-ask",
    toolPermission: () => "rw",
    registry,
    workspace: () => "/ws",
  });
});
/** Answers the question asked last. */
const allow = () => expect(registry.decide(asked.at(-1)!.id, "allow")).toBe(true);
/** Ends the oldest look with `found`, and lets what waits for it go on. */
const found = async (place?: OutsidePath) => {
  await vi.waitFor(() => expect(looks).not.toHaveLength(0));
  looks.shift()!(place);
  await turn();
};

describe("the looks around a question", () => {
  it("asks once the first look is over, with what it found", async () => {
    const decision = approve(call);
    await turn();
    expect(registry.size).toBe(0);
    await found(to("/out"));
    expect(asked.map((question) => question.outside)).toEqual([to("/out")]);
    allow();
    await found(to("/out"));
    expect(await decision).toBe("allow");
    expect(asked).toHaveLength(1);
  });

  it("asks once about a call put twice, and goes by what that question said", async () => {
    const decisions = Promise.all([approve(childCall), approve(childCall)]);
    await found(to("/first"));
    await found(to("/second"));
    expect(asked.map((question) => question.outside)).toEqual([to("/first")]);
    allow();
    // Where the second put looked before, nobody was told.
    await found(to("/second"));
    await found(to("/second"));
    expect(asked.map((question) => question.outside)).toEqual([
      to("/first"),
      { ...to("/second"), moved: true },
    ]);
    allow();
    await found(to("/second"));
    await found(to("/second"));
    expect(await decisions).toEqual(["allow", "allow"]);
  });

  it("ends with the run that asked: nothing is asked, or allowed, after it", async () => {
    const before = approve(call, undefined, run.signal);
    await turn();
    run.abort();
    await found();
    expect(await before).toBe("deny");
    expect(asked).toEqual([]);

    run = new AbortController();
    const after = approve(call, undefined, run.signal);
    await found();
    allow();
    await turn();
    run.abort();
    await found();
    expect(await after).toBe("deny");
    expect(registry.size).toBe(0);
  });

  it("asks again when the path can no longer be checked, and then lets the person decide", async () => {
    const unchecked: OutsidePath = { ...to("/out"), unchecked: true };
    const decision = approve(call);
    await found(to("/out"));
    allow();
    await found(unchecked);
    expect(asked.at(-1)!.outside).toEqual({ ...unchecked, moved: true });
    allow();
    await found(unchecked);
    expect(await decision).toBe("allow");
    expect(asked).toHaveLength(2);
  });
});
