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
 * - Given a New chat draft with another browser's words, when a browser that has not read them, or
 *   only an older revision, writes there, then they stay, the answer names the key, and the rest of
 *   the patch is written. Without words nothing is in the way.
 * - Given an account at its draft bound, when a patch writes one more, then the least recently
 *   written draft outside that patch goes and the new one stays.
 * - Given a database in which another version kept a row for each emptied draft, when the account is
 *   read and written, then those rows are no drafts and cost none its place.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DRAFT_VALUE_MAX_CHARS,
  DRAFTS_PATCH_MAX_ENTRIES,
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
        rev: expect.any(String),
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

  it("keeps a New chat draft of another browser until its latest words have been read", async () => {
    const chat = "chat:ann-default_project";
    const write = async (browser: string, value: unknown, read = {}) => {
      const res = await ann.patch("/api/me/drafts", {
        drafts: { [chat]: value, "session:session-1": { text: `from ${browser}` } },
        browser,
        read,
      });
      expect(res.status).toBe(200);
      return ((await res.json()) as DraftsPatchResponse).kept;
    };
    const held = async () => (await draftsOf(ann))[chat] as { text: string; rev: string };

    expect(await write("laptop", { text: "half" })).toEqual([]);
    const { rev } = await held();
    expect(await write("phone", { text: "other words" })).toEqual([chat]);
    expect(await write("phone", null)).toEqual([chat]);
    expect((await draftsOf(ann))["session:session-1"]).toEqual({ text: "from phone" });

    expect(await write("laptop", { text: "half a sentence" })).toEqual([]);
    expect(await write("phone", null, { [chat]: rev })).toEqual([chat]);
    expect((await held()).text).toBe("half a sentence");

    expect(await write("phone", { text: "read" }, { [chat]: (await held()).rev })).toEqual([]);
    expect(await write("phone", { text: " " })).toEqual([]);
    expect(await write("laptop", { text: "free again" })).toEqual([]);
    expect(await write("laptop", null)).toEqual([]);
    expect(await held()).toBeUndefined();

    const res = await ann.patch("/api/me/drafts", { drafts: { [chat]: {} }, browser: 1 });
    expect(res.status).toBe(400);
  });

  it("keeps the words of a page from before drafts had revisions until they have been read", async () => {
    const chat = "chat:ann-default_project";
    const write = (text: string, from = {}) =>
      ann.patch("/api/me/drafts", { drafts: { [chat]: { text } }, ...from });
    const held = async () => (await draftsOf(ann))[chat] as { text: string; rev: string };
    await write("typed on the old page");
    await write("other words", { browser: "laptop", read: {} });
    expect((await held()).text).toBe("typed on the old page");
    await write("read", { browser: "laptop", read: { [chat]: (await held()).rev } });
    expect((await held()).text).toBe("read");
  });

  it("takes words that begin with those stored: nothing of them is lost", async () => {
    const key = "chat:ann-default_project";
    // A page from before the update stored half a sentence, and the new one has all of it.
    await ann.patch("/api/me/drafts", { drafts: { [key]: { text: "half a" } } });
    const res = await ann.patch("/api/me/drafts", {
      browser: "laptop",
      drafts: { [key]: { text: "half a sentence" } },
    });
    expect(((await res.json()) as DraftsPatchResponse).kept ?? []).toEqual([]);
    expect(await draftsOf(ann)).toMatchObject({ [key]: { text: "half a sentence" } });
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
