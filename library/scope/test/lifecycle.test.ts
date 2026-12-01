import { describe, expect, it } from "vitest";
import { DefaultScopeLifecycle, type RegisteredLifecycleParticipant } from "../src/lifecycle.js";
import { scopeOf, type Scope } from "../src/scope.js";
import type {
  ScopeLifecycleContext,
  ScopeLifecycleParticipant,
} from "../src/lifecycle.js";

const SCOPE: Scope = scopeOf(scopeOf(1).serverId, [{ kind: "project", id: "penguin" }]);
const CTX: ScopeLifecycleContext = { reason: "user_delete" };

function lifecycleWith(...participants: ScopeLifecycleParticipant[]): DefaultScopeLifecycle {
  return new DefaultScopeLifecycle(
    participants.map<RegisteredLifecycleParticipant>((participant, index) => ({
      id: `p${index}`,
      label: `p${index}`,
      participant,
    })),
  );
}

const recorder = () => {
  const calls: string[] = [];
  return {
    calls,
    note: (line: string) => () => {
      calls.push(line);
    },
  };
};

describe("the happy cascade", () => {
  it("runs deleting in contribution order, then deleted in reverse", async () => {
    const rec = recorder();
    const outcome = await lifecycleWith(
      {
        onScopeDeleting: async (scope, ctx) => {
          rec.note("a.deleting")();
          expect(scope).toBe(SCOPE);
          expect(ctx.reason).toBe("user_delete");
        },
        onScopeDeleted: rec.note("a.deleted"),
      },
      { onScopeDeleting: rec.note("b.deleting") },
      {
        onScopeDeleted: async () => {
          await Promise.resolve();
          rec.note("c.deleted")();
        },
      },
    ).deleteScope(SCOPE, CTX);
    rec.note("end")();
    expect(rec.calls).toEqual(["a.deleting", "b.deleting", "end", "c.deleted", "a.deleted"]);
    expect(outcome).toEqual({ deleted: true, cleanupErrors: [] });
  });

  it("runs with no participants at all", async () => {
    const outcome = await lifecycleWith().deleteScope(SCOPE, CTX);
    expect(outcome).toEqual({ deleted: true, cleanupErrors: [] });
  });

  it("lets a participant implement only one of the two hooks", async () => {
    const rec = recorder();
    const outcome = await lifecycleWith({ onScopeDeleted: rec.note("only.deleted") }).deleteScope(
      SCOPE,
      CTX,
    );
    expect(outcome.deleted).toBe(true);
    expect(rec.calls).toEqual(["only.deleted"]);
  });

  it("reports who registered under the outcome", () => {
    const lifecycle = lifecycleWith({}, {}, {});
    expect(lifecycle.participants()).toEqual([
      { id: "p0", label: "p0" },
      { id: "p1", label: "p1" },
      { id: "p2", label: "p2" },
    ]);
  });
});

describe("error handling", () => {
  it("aborts the cascade when a deleting hook throws, and never reaches the deleted phase", async () => {
    const rec = recorder();
    const outcome = await lifecycleWith(
      { onScopeDeleting: rec.note("a.deleting") },
      {
        onScopeDeleting: () => {
          throw new Error("agent purge failed");
        },
        onScopeDeleted: rec.note("b.deleted"),
      },
      { onScopeDeleting: rec.note("c.deleting"), onScopeDeleted: rec.note("c.deleted") },
    ).deleteScope(SCOPE, CTX);
    expect(rec.calls).toEqual(["a.deleting"]); // c.deleting and every deleted hook stayed off
    expect(outcome.deleted).toBe(false);
    expect(outcome.phase).toBe("deleting");
    expect(outcome.failed).toBe("p1");
    expect(outcome.error).toBe("agent purge failed");
    expect(outcome.cleanupErrors).toEqual([]);
  });

  it("collects deleted-phase failures and still answers deleted", async () => {
    const rec = recorder();
    const outcome = await lifecycleWith(
      {
        onScopeDeleted: () => {
          throw new Error("cache sweep failed");
        },
      },
      { onScopeDeleted: rec.note("b.deleted") },
      {
        onScopeDeleted: () => {
          throw new Error("index drop failed");
        },
      },
    ).deleteScope(SCOPE, CTX);
    expect(outcome.deleted).toBe(true);
    expect(outcome.phase).toBeUndefined();
    expect(outcome.cleanupErrors).toEqual(["p2: index drop failed", "p0: cache sweep failed"]);
    expect(rec.calls).toEqual(["b.deleted"]); // every participant still ran, in reverse order
  });

  it("reports non-Error throws as text", async () => {
    const outcome = await lifecycleWith({
      onScopeDeleting: () => {
        throw "just a string";
      },
    }).deleteScope(SCOPE, CTX);
    expect(outcome.deleted).toBe(false);
    expect(outcome.error).toBe("just a string");
  });

  it("never throws, whatever the participants do", async () => {
    const lifecycle = lifecycleWith({
      onScopeDeleting: () => {
        throw new Error("x");
      },
      onScopeDeleted: () => {
        throw new Error("y");
      },
    });
    await expect(lifecycle.deleteScope(SCOPE, CTX)).resolves.toBeDefined();
  });
});
