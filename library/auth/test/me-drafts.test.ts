/**
 * GET|PATCH /api/me/drafts: a user's unsent drafts, kept on the server so they follow the account.
 *
 * Mounted standalone (standalone-app.ts): the /api/me group over the real user_drafts repo,
 * with the workspace domain's real parser and bounds injected as the server injects them.
 * The deletion-cascade case (drafts dropped when the Session or Project that owns them is
 * deleted) stays with the server suite's me-drafts.test.ts — it needs the sessions/projects
 * routes. Migrated from packages/server/test/me-drafts.test.ts unchanged in its assertions.
 *
 * - Given two users, when one writes and removes drafts, then GET reads back exactly what that
 *   user wrote and the other user sees none of it.
 * - Given a patch with one bad entry (an unknown kind, a value over the cap, too many entries),
 *   when it is sent, then it is refused whole and nothing in it is stored.
 * - Given a draft that names the texts it may go over, when the account holds other words there,
 *   then those stay, the answer names the key, and the rest of the patch is written.
 * - Given an account at its draft bound, when a patch writes one more, then the least recently
 *   written draft outside that patch goes and the new one stays.
 * - Given a database in which another version kept a row for each emptied draft, when the account is
 *   read and written, then those rows are no drafts and cost none its place.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DRAFT_VALUE_MAX_CHARS,
  DRAFTS_PATCH_MAX_ENTRIES,
  draftMark,
} from "@prismshadow/penguin-library-workspace/drafts";
import { DRAFTS_MAX_COUNT } from "@prismshadow/penguin-library-workspace/user-drafts";
import type { DraftsPatchResponse, DraftsResponse } from "../src/me-routes.js";
import { apiClient, provisionUser } from "./helpers.js";
import { createAuthTestApp } from "./standalone-app.js";
import type { AuthTestApp } from "./standalone-app.js";

type Client = ReturnType<typeof apiClient>;

async function draftsOf(api: Client): Promise<Record<string, unknown>> {
  const res = await api.get("/api/me/drafts");
  expect(res.status).toBe(200);
  return ((await res.json()) as DraftsResponse).drafts;
}

describe("/api/me/drafts", () => {
  let t: AuthTestApp;
  let ann: Client;
  let ben: Client;

  beforeEach(async () => {
    t = await createAuthTestApp();
    ann = apiClient(t.app, (await provisionUser(t, "ann")).cookie);
    ben = apiClient(t.app, (await provisionUser(t, "ben")).cookie);
  });
  afterEach(async () => {
    await t.cleanup();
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
    expect(written.status).toBe(200);
    expect(
      (await ann.patch("/api/me/drafts", { drafts: { "session:session-1": null } })).status,
    ).toBe(200);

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

  it("writes a draft only over the words it names, and says which stayed", async () => {
    const chat = "chat:ann-default_project";
    const write = async (value: unknown, over: string[]) => {
      const res = await ann.patch("/api/me/drafts", {
        drafts: { [chat]: value, "session:session-1": { text: "reply" } },
        over: { [chat]: over.map(draftMark) },
      });
      expect(res.status).toBe(200);
      return ((await res.json()) as DraftsPatchResponse).kept;
    };
    // Nothing is there yet, or a draft without words: free to write.
    expect(await write({ text: " " }, [])).toEqual([]);
    expect(await write({ text: "half a sentence" }, [])).toEqual([]);

    expect(await write({ text: "other words" }, ["half a"])).toEqual([chat]);
    expect(await write(null, [])).toEqual([chat]);
    expect(await draftsOf(ann)).toEqual({
      [chat]: { text: "half a sentence" },
      "session:session-1": { text: "reply" },
    });

    expect(await write({ text: "a whole sentence" }, ["half a sentence"])).toEqual([]);
    expect(await write(null, ["half a sentence", "a whole sentence"])).toEqual([]);
    expect(await draftsOf(ann)).toEqual({ "session:session-1": { text: "reply" } });

    const drafts = { [chat]: { text: "x" } };
    for (const over of [{ [chat]: "x" }, { [chat]: [1] }]) {
      expect((await ann.patch("/api/me/drafts", { drafts, over })).status).toBe(400);
    }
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
      ).toBe(200);
    }
    await ann.patch("/api/me/drafts", { drafts: { [key(DRAFTS_MAX_COUNT)]: { text: "newest" } } });

    const kept = await draftsOf(ann);
    expect(Object.keys(kept)).toHaveLength(DRAFTS_MAX_COUNT);
    expect(kept[key(0)]).toBeUndefined();
    expect(kept[key(1)]).toEqual({ text: "t" });
    expect(kept[key(DRAFTS_MAX_COUNT)]).toEqual({ text: "newest" });
  });

  it("takes the rows another version kept for emptied drafts for none", async () => {
    const insert = t.db.prepare(
      `INSERT INTO user_drafts (user_id, draft_key, session_id, project_id, value_json, updated_at)
       VALUES (?, ?, NULL, NULL, ?, ?)`,
    );
    insert.run("ann", "session:kept", JSON.stringify({ text: "old words" }), "2026-01-01");
    for (let i = 0; i < DRAFTS_MAX_COUNT; i += 1) {
      insert.run("ann", `session:gone-${i}`, "null", "2026-01-02");
    }

    expect(await draftsOf(ann)).toEqual({ "session:kept": { text: "old words" } });
    await ann.patch("/api/me/drafts", { drafts: { "session:new": { text: "new" } } });
    expect(await draftsOf(ann)).toEqual({
      "session:kept": { text: "old words" },
      "session:new": { text: "new" },
    });
  });
});
