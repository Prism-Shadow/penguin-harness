import { describe, expect, it } from "vitest";
import { toolCall } from "@prismshadow/penguin-core";
import type { AmspRecord, ToolCallPayload } from "@prismshadow/penguin-core";
import { ApprovalRegistry, makeApprove } from "../src/runtime/approvals.js";
import type { ApprovalMode, PendingApproval } from "../src/session.js";

const readCall = (): AmspRecord<ToolCallPayload> =>
  toolCall({ name: "read_file", arguments: '{"path":"a"}', toolCallId: "r1" });
const writeCall = (id = "w1"): AmspRecord<ToolCallPayload> =>
  toolCall({ name: "exec_command", arguments: '{"cmd":"echo hi"}', toolCallId: id });

const toolPermission = (name: string): "r" | "rw" | undefined =>
  name === "read_file" ? "r" : name === "exec_command" ? "rw" : undefined;

function createPublishTracker(): {
  published: PendingApproval[];
  publishRequest: (pending: PendingApproval) => void;
  nextPublished: () => Promise<PendingApproval>;
} {
  const published: PendingApproval[] = [];
  let waiter: ((pending: PendingApproval) => void) | null = null;
  return {
    published,
    publishRequest: (pending) => {
      published.push(pending);
      const resolve = waiter;
      waiter = null;
      resolve?.(pending);
    },
    nextPublished: () =>
      new Promise<PendingApproval>((resolve) => {
        waiter = resolve;
      }),
  };
}

describe("runtime makeApprove PermissionRequest handoff", () => {
  it("never calls permissionRequest on auto-decided modes or unattended sessions", async () => {
    let mode: ApprovalMode = "allow-all";
    let unattended = false;
    const { published, publishRequest } = createPublishTracker();
    const registry = new ApprovalRegistry();
    const approve = makeApprove({
      getMode: () => mode,
      toolPermission,
      registry,
      publishRequest,
      unattended: () => unattended,
    });
    let hookCalls = 0;
    const permissionRequest = async (): Promise<"allow" | "deny" | undefined> => {
      hookCalls += 1;
      return "allow";
    };

    expect(await approve(writeCall("a1"), { permissionRequest })).toBe("allow");
    mode = "deny-all";
    expect(await approve(writeCall("a2"), { permissionRequest })).toBe("deny");
    expect(
      await approve(writeCall("a3"), {
        reason: { kind: "policy", rule: "rm-recursive-force" },
        permissionRequest,
      }),
    ).toBe("deny");
    mode = "read-only";
    expect(await approve(readCall(), { permissionRequest })).toBe("allow");

    // Unattended sessions deny immediately without invoking PermissionRequest.
    mode = "always-ask";
    unattended = true;
    expect(await approve(writeCall("u1"), { permissionRequest })).toBe("deny");
    expect(
      await approve(writeCall("u2"), {
        reason: { kind: "policy", rule: "rm-recursive-force" },
        permissionRequest,
      }),
    ).toBe("deny");

    expect(hookCalls).toBe(0);
    expect(published).toHaveLength(0);
    expect(registry.size).toBe(0);
  });

  it("consults permissionRequest right before genuine manual approval and falls back to human on undefined or throw", async () => {
    let mode: ApprovalMode = "read-only";
    const { published, publishRequest, nextPublished } = createPublishTracker();
    const registry = new ApprovalRegistry();
    const approve = makeApprove({
      getMode: () => mode,
      toolPermission,
      registry,
      publishRequest,
    });

    // Hook allow skips manual queue.
    expect(await approve(writeCall("m1"), { permissionRequest: async () => "allow" })).toBe(
      "allow",
    );
    expect(published).toHaveLength(0);

    // Hook deny skips manual queue.
    mode = "always-ask";
    expect(await approve(readCall(), { permissionRequest: async () => "deny" })).toBe("deny");
    expect(published).toHaveLength(0);

    // Hook undefined falls through to human approval.
    const waitUndef = nextPublished();
    const pendingUndef = approve(writeCall("m2"), { permissionRequest: async () => undefined });
    await waitUndef;
    expect(published).toHaveLength(1);
    expect(registry.size).toBe(1);
    expect(registry.decide("m2", "allow")).toBe(true);
    expect(await pendingUndef).toBe("allow");

    // Throwing hook falls through to human approval.
    const waitErr = nextPublished();
    const pendingErr = approve(writeCall("m3"), {
      permissionRequest: async () => {
        throw new Error("hook crashed");
      },
    });
    await waitErr;
    expect(published).toHaveLength(2);
    expect(registry.decide("m3", "deny")).toBe(true);
    expect(await pendingErr).toBe("deny");

    // No-hook path still enqueues synchronously.
    const pendingPlain = approve(writeCall("m4"));
    expect(registry.size).toBe(1);
    expect(published).toHaveLength(3);
    expect(registry.decide("m4", "allow")).toBe(true);
    expect(await pendingPlain).toBe("allow");
  });

  it("never lets permissionRequest allow bypass a command-policy ask, while still honoring hook deny", async () => {
    const { published, publishRequest, nextPublished } = createPublishTracker();
    const registry = new ApprovalRegistry();
    const approve = makeApprove({
      getMode: () => "allow-all",
      toolPermission,
      registry,
      publishRequest,
    });
    const reason = { kind: "policy" as const, rule: "git-push-force" };

    // Hook allow cannot bypass command-policy ask: still surfaces to human with reason.
    let hookCalls = 0;
    const waitAsk = nextPublished();
    const pending = approve(writeCall("p1"), {
      reason,
      permissionRequest: async () => {
        hookCalls += 1;
        return "allow";
      },
    });
    const req = await waitAsk;
    expect(hookCalls).toBe(1);
    expect(published).toHaveLength(1);
    expect(req.reason).toEqual(reason);
    expect(registry.decide("p1", "deny")).toBe(true);
    expect(await pending).toBe("deny");

    // Hook deny on policy ask denies without prompting human.
    expect(
      await approve(writeCall("p2"), {
        reason,
        permissionRequest: async () => {
          hookCalls += 1;
          return "deny";
        },
      }),
    ).toBe("deny");
    expect(hookCalls).toBe(2);
    expect(published).toHaveLength(1);
  });

  it("forces manual on forceAsk under allow-all, keeps deny-all, blocks hook allow", async () => {
    let mode: ApprovalMode = "allow-all";
    const { published, publishRequest, nextPublished } = createPublishTracker();
    const registry = new ApprovalRegistry();
    const approve = makeApprove({ getMode: () => mode, toolPermission, registry, publishRequest });
    let hookCalls = 0;
    const allowHook = async (): Promise<"allow"> => {
      hookCalls += 1;
      return "allow";
    };

    const waitAsk = nextPublished();
    const pending = approve(writeCall("f1"), { forceAsk: true, permissionRequest: allowHook });
    await waitAsk;
    expect(hookCalls).toBe(1);
    expect(published).toHaveLength(1);
    expect(registry.decide("f1", "allow")).toBe(true);
    expect(await pending).toBe("allow");

    expect(
      await approve(writeCall("f2"), { forceAsk: true, permissionRequest: async () => "deny" }),
    ).toBe("deny");

    mode = "deny-all";
    expect(await approve(writeCall("f3"), { forceAsk: true, permissionRequest: allowHook })).toBe(
      "deny",
    );
    expect(hookCalls).toBe(1);
    expect(published).toHaveLength(1);
  });
});
