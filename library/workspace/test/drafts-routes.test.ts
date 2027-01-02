/**
 * GET|PATCH /api/me/drafts: a user's unsent drafts, kept on the server so they follow the account.
 *
 * Mounted standalone over the real UserDraftsRepo and WORKSPACE_SCHEMA, without the server or
 * auth domain. The deletion-cascade case (drafts dropped when the Session or Project that owns
 * them is deleted) stays with the server suite's me-drafts.test.ts.
 */
import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import { CreateTable, openDatabase } from "@prismshadow/penguin-library-db";
import { Amr, type AppEnv } from "@prismshadow/penguin-library-auth/app-env";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import {
  DRAFT_VALUE_MAX_CHARS,
  DRAFTS_PATCH_MAX_ENTRIES,
  type DraftsResponse,
} from "../src/drafts.js";
import { draftsRoutes } from "../src/drafts-routes.js";
import { UserDraftsRepo } from "../src/repos/user-drafts.js";
import { WORKSPACE_SCHEMA } from "../src/schema.js";
import { DRAFTS_MAX_COUNT } from "../src/user-drafts.js";

const USERS_STUB_SCHEMA = [
  new CreateTable(`CREATE TABLE IF NOT EXISTS users (user_id TEXT PRIMARY KEY);`),
];

interface Client {
  get(path: string): Promise<Response>;
  patch(path: string, body: unknown): Promise<Response>;
}

function clientFor(app: Hono<AppEnv>, userId: string): Client {
  const headers = { "x-test-user": userId };
  return {
    get: (p) => Promise.resolve(app.request(p, { headers })),
    patch: (p, body) =>
      Promise.resolve(
        app.request(p, {
          method: "PATCH",
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      ),
  };
}

async function draftsOf(api: Client): Promise<Record<string, unknown>> {
  const res = await api.get("/api/me/drafts");
  expect(res.status).toBe(200);
  return ((await res.json()) as DraftsResponse).drafts;
}

describe("/api/me/drafts", () => {
  let db: DatabaseSync;
  let draftsRepo: UserDraftsRepo;
  let ann: Client;
  let ben: Client;

  beforeEach(() => {
    db = openDatabase(":memory:", [USERS_STUB_SCHEMA, WORKSPACE_SCHEMA]);
    db.prepare("INSERT INTO users (user_id) VALUES (?), (?)").run("ann", "ben");
    draftsRepo = wire(UserDraftsRepo, { db });

    const app = new Hono<AppEnv>();
    app.onError(handleError);
    app.use("/api/me/*", async (c, next) => {
      const userId = c.req.header("x-test-user") ?? "ann";
      c.set("user", {
        userId,
        passwordHash: "",
        isAdmin: false,
        passwordIsInitial: false,
        displayName: null,
        avatar: null,
        createdAt: "2026-01-01T00:00:00.000Z",
      });
      c.set("authContext", { principalId: userId, isAdmin: false, amr: Amr.PASSWORD.values });
      c.set("amr", Amr.PASSWORD);
      await next();
    });
    app.route("/api/me/drafts", draftsRoutes({ draftsRepo }));

    ann = clientFor(app, "ann");
    ben = clientFor(app, "ben");
  });

  afterEach(() => {
    db.close();
  });

  it("stores and removes one user's drafts, out of every other user's sight", async () => {
    const written = await ann.patch("/api/me/drafts", {
      drafts: {
        "chat:ann-default_project": {
          text: "half a sentence",
          modelRef: { provider: "a", modelId: "m" },
        },
        "session:session-1": { text: "reply" },
        "parked:ann-default_project": [{ id: "draft-0000aaaa", savedAt: "", draft: { text: "x" } }],
      },
    });
    expect(written.status).toBe(204);
    expect(
      (await ann.patch("/api/me/drafts", { drafts: { "session:session-1": null } })).status,
    ).toBe(204);

    expect(await draftsOf(ann)).toEqual({
      "chat:ann-default_project": {
        text: "half a sentence",
        modelRef: { provider: "a", modelId: "m" },
      },
      "parked:ann-default_project": [{ id: "draft-0000aaaa", savedAt: "", draft: { text: "x" } }],
    });
    expect(await draftsOf(ben)).toEqual({});
  });

  it("refuses a patch with one bad entry whole, storing none of it", async () => {
    const fine = { "chat:ann-default_project": { text: "kept out" } };
    for (const bad of [
      { "notes:anything": { text: "an unknown kind" } },
      { "session:": { text: "no id" } },
      { "session:session-1": { text: "x".repeat(DRAFT_VALUE_MAX_CHARS) } },
    ]) {
      const res = await ann.patch("/api/me/drafts", { drafts: { ...fine, ...bad } });
      expect(res.status).toBe(400);
    }
    const tooMany = Object.fromEntries(
      Array.from({ length: DRAFTS_PATCH_MAX_ENTRIES + 1 }, (_, i) => [
        `session:s-${i}`,
        { text: "" },
      ]),
    );
    expect((await ann.patch("/api/me/drafts", { drafts: tooMany })).status).toBe(400);
    expect((await ann.patch("/api/me/drafts", { drafts: [] })).status).toBe(400);
    expect(await draftsOf(ann)).toEqual({});
  });

  it("keeps an account within its bound by dropping its least recently written drafts", async () => {
    const key = (i: number) => `session:s-${String(i).padStart(4, "0")}`;
    for (let start = 0; start < DRAFTS_MAX_COUNT; start += DRAFTS_PATCH_MAX_ENTRIES) {
      const batch = Array.from({ length: DRAFTS_PATCH_MAX_ENTRIES }, (_, i) => [
        key(start + i),
        { text: "t" },
      ]);
      expect(
        (await ann.patch("/api/me/drafts", { drafts: Object.fromEntries(batch) })).status,
      ).toBe(204);
    }
    await ann.patch("/api/me/drafts", { drafts: { [key(DRAFTS_MAX_COUNT)]: { text: "newest" } } });

    const kept = await draftsOf(ann);
    expect(Object.keys(kept)).toHaveLength(DRAFTS_MAX_COUNT);
    expect(kept[key(0)]).toBeUndefined();
    expect(kept[key(1)]).toEqual({ text: "t" });
    expect(kept[key(DRAFTS_MAX_COUNT)]).toEqual({ text: "newest" });
  });

  it("deletes drafts by session, session batch, and project without depending on a sessions table", async () => {
    await ann.patch("/api/me/drafts", {
      drafts: {
        "session:s-1": { text: "one" },
        "a2ui:s-1:blk": { v: 1 },
        "session:s-2": { text: "two" },
        "chat:proj-a": { text: "proj chat" },
        "session:s-keep": { text: "stay" },
      },
    });

    draftsRepo.deleteBySession("s-1");
    expect(Object.keys(await draftsOf(ann)).sort()).toEqual([
      "chat:proj-a",
      "session:s-2",
      "session:s-keep",
    ]);

    draftsRepo.deleteByProject("proj-a", ["s-2"]);
    expect(Object.keys(await draftsOf(ann))).toEqual(["session:s-keep"]);
  });
});
