import { describe, expect, it } from "vitest";
import {
  DefaultScopeLifecycle,
  type RegisteredLifecycleParticipant,
  type ScopeLifecycleContext,
  type ScopeLifecycleParticipant,
} from "../src/lifecycle.js";
import { scopeOf, type Scope } from "../src/scope.js";

const SCOPE: Scope = scopeOf(scopeOf(1).serverId, [{ kind: "project", id: "penguin" }]);
const CTX: ScopeLifecycleContext = { reason: "user_delete" };
/** The owner's no-op removal: every test that does not care what the owner did. */
const NO_DELETE = () => {};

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
  it("runs deleting in contribution order, the owner's removal, then deleted in reverse", async () => {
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
    ).deleteScope(SCOPE, CTX, rec.note("owner.remove"));
    rec.note("end")();
    expect(rec.calls).toEqual([
      "a.deleting",
      "b.deleting",
      "owner.remove",
      "c.deleted",
      "a.deleted",
      "end",
    ]);
    expect(outcome).toEqual({ deleted: true, cleanupErrors: [] });
  });

  it("runs with no participants at all, owner removal included", async () => {
    const outcome = await lifecycleWith().deleteScope(SCOPE, CTX, NO_DELETE);
    expect(outcome).toEqual({ deleted: true, cleanupErrors: [] });
  });

  it("lets a participant implement only one of the two hooks", async () => {
    const rec = recorder();
    const outcome = await lifecycleWith({ onScopeDeleted: rec.note("only.deleted") }).deleteScope(
      SCOPE,
      CTX,
      NO_DELETE,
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

  it("hands the owner's removal the scope and runs it exactly once", async () => {
    let ran = 0;
    const outcome = await lifecycleWith().deleteScope(SCOPE, CTX, () => {
      ran += 1;
    });
    expect(outcome.deleted).toBe(true);
    expect(ran).toBe(1);
  });
});

describe("the owner-supplied removal (MAJOR-2)", () => {
  it("runs performDelete between the two hook phases, after every deleting hook", async () => {
    const rec = recorder();
    await lifecycleWith(
      { onScopeDeleting: rec.note("pre") },
      { onScopeDeleted: rec.note("post") },
    ).deleteScope(SCOPE, CTX, rec.note("remove"));
    expect(rec.calls).toEqual(["pre", "remove", "post"]);
  });

  it("skips the deleted phase entirely when performDelete throws — no cleanup over unremoved data", async () => {
    const rec = recorder();
    const outcome = await lifecycleWith(
      { onScopeDeleted: rec.note("a.deleted") },
      { onScopeDeleted: rec.note("b.deleted") },
    ).deleteScope(SCOPE, CTX, () => {
      throw new Error("drop table failed");
    });
    expect(rec.calls).toEqual([]); // neither deleted hook ran
    expect(outcome.deleted).toBe(false);
    expect(outcome.phase).toBe("removing");
    expect(outcome.failed).toBe("owner");
    expect(outcome.error).toBe("drop table failed");
    expect(outcome.cleanupErrors).toEqual([]);
  });

  it("never runs performDelete when a deleting hook aborts first", async () => {
    const rec = recorder();
    const outcome = await lifecycleWith({
      onScopeDeleting: () => {
        throw new Error("agent purge failed");
      },
    }).deleteScope(SCOPE, CTX, rec.note("owner.remove"));
    expect(rec.calls).toEqual([]); // the owner never touched anything
    expect(outcome.deleted).toBe(false);
    expect(outcome.phase).toBe("deleting");
    expect(outcome.failed).toBe("p0");
    expect(outcome.error).toBe("agent purge failed");
  });

  it("reports a non-Error owner throw as text, still without running cleanup", async () => {
    const outcome = await lifecycleWith().deleteScope(SCOPE, CTX, () => {
      throw "just a string";
    });
    expect(outcome.deleted).toBe(false);
    expect(outcome.phase).toBe("removing");
    expect(outcome.failed).toBe("owner");
    expect(outcome.error).toBe("just a string");
  });

  it("accepts a synchronous owner removal and still answers deleted", async () => {
    const outcome = await lifecycleWith().deleteScope(SCOPE, CTX, () => {});
    expect(outcome).toEqual({ deleted: true, cleanupErrors: [] });
  });
});

describe("error handling around the hooks", () => {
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
    ).deleteScope(SCOPE, CTX, NO_DELETE);
    expect(rec.calls).toEqual(["a.deleting"]); // c.deleting, the owner and every deleted hook stayed off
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
    ).deleteScope(SCOPE, CTX, NO_DELETE);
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
    }).deleteScope(SCOPE, CTX, NO_DELETE);
    expect(outcome.deleted).toBe(false);
    expect(outcome.error).toBe("just a string");
  });

  it("handles null-prototype thrown errors without interrupting cleanup (R2 MINOR-2)", async () => {
    let secondRan = false;
    const nullProtoErr = Object.create(null);
    const outcome = await lifecycleWith(
      {
        onScopeDeleted: () => {
          secondRan = true;
        },
      },
      {
        onScopeDeleted: () => {
          throw nullProtoErr;
        },
      },
    ).deleteScope(SCOPE, CTX, NO_DELETE);
    expect(outcome.deleted).toBe(true);
    expect(secondRan).toBe(true);
    expect(outcome.cleanupErrors).toHaveLength(1);
    expect(outcome.cleanupErrors![0]).toContain("[unprintable error]");

    const throwingMessageErr = new Error("hidden");
    Object.defineProperty(throwingMessageErr, "message", {
      get() {
        throw new Error("getter exploded");
      },
    });
    let ranAfterGetterThrow = false;
    const outcome2 = await lifecycleWith(
      {
        onScopeDeleted: () => {
          ranAfterGetterThrow = true;
        },
      },
      {
        onScopeDeleted: () => {
          throw throwingMessageErr;
        },
      },
    ).deleteScope(SCOPE, CTX, NO_DELETE);
    expect(outcome2.deleted).toBe(true);
    expect(ranAfterGetterThrow).toBe(true);
    expect(outcome2.cleanupErrors![0]).toContain("[unprintable error]");
  });

  it("never throws, whatever the participants and the owner do", async () => {
    const lifecycle = lifecycleWith({
      onScopeDeleting: () => {
        throw new Error("x");
      },
      onScopeDeleted: () => {
        throw new Error("y");
      },
    });
    await expect(
      lifecycle.deleteScope(SCOPE, CTX, () => {
        throw new Error("z");
      }),
    ).resolves.toBeDefined();
  });
});
