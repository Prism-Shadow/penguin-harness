import { describe, expect, it } from "vitest";
import { DefaultScopeLifecycle } from "../src/lifecycle.js";
import type { Scope } from "../src/scope.js";

const SCOPE: Scope = { serverId: "111111111", containers: [{ kind: "project", id: "p1" }] };

describe("DefaultScopeLifecycle", () => {
  it("runs deleting in order, owner performDelete once, then deleted in reverse", async () => {
    const trace: string[] = [];
    const lc = new DefaultScopeLifecycle([
      {
        id: "a",
        label: "A",
        participant: {
          onScopeDeleting: () => {
            trace.push("del:a");
          },
          onScopeDeleted: () => {
            trace.push("done:a");
          },
        },
      },
      {
        id: "b",
        label: "B",
        participant: {
          onScopeDeleting: () => {
            trace.push("del:b");
          },
          onScopeDeleted: () => {
            trace.push("done:b");
          },
        },
      },
    ]);
    expect(lc.participants()).toEqual([
      { id: "a", label: "A" },
      { id: "b", label: "B" },
    ]);
    const out = await lc.deleteScope(SCOPE, { reason: "user_delete" }, () => {
      trace.push("owner");
    });
    expect(out).toEqual({ deleted: true, cleanupErrors: [] });
    expect(trace).toEqual(["del:a", "del:b", "owner", "done:b", "done:a"]);
  });

  it("aborts before performDelete when onScopeDeleting throws", async () => {
    let owned = false;
    const lc = new DefaultScopeLifecycle([
      {
        id: "a",
        label: "A",
        participant: {
          onScopeDeleting: () => {
            throw new Error("busy");
          },
        },
      },
    ]);
    const out = await lc.deleteScope(SCOPE, { reason: "user_delete" }, () => {
      owned = true;
    });
    expect(owned).toBe(false);
    expect(out).toEqual({
      deleted: false,
      phase: "deleting",
      failed: "a",
      error: "busy",
      cleanupErrors: [],
    });
  });

  it("skips onScopeDeleted when performDelete fails", async () => {
    let cleaned = false;
    const lc = new DefaultScopeLifecycle([
      {
        id: "a",
        label: "A",
        participant: {
          onScopeDeleted: () => {
            cleaned = true;
          },
        },
      },
    ]);
    const out = await lc.deleteScope(SCOPE, { reason: "admin_destroy" }, () => {
      throw new Error("db");
    });
    expect(cleaned).toBe(false);
    expect(out).toEqual({
      deleted: false,
      phase: "removing",
      failed: "owner",
      error: "db",
      cleanupErrors: [],
    });
  });

  it("collects onScopeDeleted failures (including non-Error / null-proto throws) without aborting", async () => {
    const weird = Object.create(null);
    const lc = new DefaultScopeLifecycle([
      {
        id: "a",
        label: "A",
        participant: {
          onScopeDeleted: () => {
            throw weird;
          },
        },
      },
      {
        id: "b",
        label: "B",
        participant: {
          onScopeDeleted: () => {
            throw "boom";
          },
        },
      },
    ]);
    const out = await lc.deleteScope(SCOPE, { reason: "cascade" }, () => {});
    expect(out).toEqual({ deleted: true, cleanupErrors: ["b: boom", "a: [unprintable error]"] });
  });
});
