import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { RsiErrorEnvelope } from "@prismshadow/rsi-protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SESSIONS_IMPORT_MAX_BYTES, TRACES_PUSH_MAX_BYTES } from "../src/http/edge.js";
import { DEFAULT_CAPABILITIES } from "../src/service/validate.js";
import { ADMIN, AVAILABLE, admin, openStack, recordsOf, snapshotPush } from "./helpers.js";

let stack: Awaited<ReturnType<typeof openStack>>;

beforeEach(async () => {
  stack = await openStack();
});

afterEach(() => stack.close());

const register = (body: Record<string, unknown>) =>
  admin(stack.app, "/admin/v1/sources", { method: "POST", body: JSON.stringify(body) });

async function errorOf(res: Response): Promise<{ code: string; message: string }> {
  return ((await res.json()) as { error: { code: string; message: string } }).error;
}

describe("admin auth", () => {
  it("requires the admin bearer and ignores a token of a different length", async () => {
    const missing = await admin(stack.app, "/admin/v1/sources", {}, null);
    expect(missing.status).toBe(401);
    expect(await errorOf(missing)).toMatchObject({ code: "unauthorized" });

    const wrong = await admin(stack.app, "/admin/v1/sources", {}, "nope");
    expect(wrong.status).toBe(401);
    const longer = await admin(stack.app, "/admin/v1/sources", {}, `${ADMIN}-extra-bytes`);
    expect(longer.status).toBe(401);

    const query = await stack.app.request(`/admin/v1/sources?access_token=${ADMIN}`);
    expect(query.status).toBe(401);

    const unknown = await admin(stack.app, "/admin/v1/no-such-route");
    expect(unknown.status).toBe(404);
    expect(await errorOf(unknown)).toMatchObject({ code: "not_found" });
    const hidden = await admin(stack.app, "/admin/v1/no-such-route", {}, null);
    expect(hidden.status).toBe(401);
  });
});

describe("sources and tokens", () => {
  it("registers and updates a source by regex only, and refuses a taken id", async () => {
    const created = await register({
      source_id: "codex:laptop",
      project_id: "p1",
      agent_id: "agent_that_is_not_in_penguin",
      harness_type: "codex",
    });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({
      source: {
        source_id: "codex:laptop",
        project_id: "p1",
        agent_id: "agent_that_is_not_in_penguin",
      },
    });

    const updated = await register({
      source_id: "codex:laptop",
      project_id: "p1",
      agent_id: null,
      harness_type: "codex",
      harness_version: "2",
    });
    expect(updated.status).toBe(200);
    expect(
      (await updated.json()) as { source: { agent_id: string | null; harness_version: string } },
    ).toMatchObject({
      source: { agent_id: null, harness_version: "2", created_at: "2026-11-30T00:00:00.000Z" },
    });

    const taken = await register({
      source_id: "codex:laptop",
      project_id: "p2",
      harness_type: "codex",
    });
    expect(taken.status).toBe(409);
    expect(await errorOf(taken)).toMatchObject({ code: "source_id_taken" });

    for (const body of [
      { source_id: "../etc", project_id: "p1", harness_type: "codex" },
      { source_id: "ok", project_id: "p 1", harness_type: "codex" },
      { source_id: "ok2", project_id: "p1", agent_id: "a/b", harness_type: "codex" },
      { source_id: "ok3", project_id: "p1", harness_type: "not-a-harness" },
    ]) {
      const bad = await register(body);
      expect(bad.status).toBe(400);
      expect(await errorOf(bad)).toMatchObject({ code: "invalid_request" });
    }

    const listed = await admin(stack.app, "/admin/v1/sources?project_id=p1");
    expect(listed.status).toBe(200);
    const sources = ((await listed.json()) as { sources: { source_id: string }[] }).sources;
    expect(sources.map((s) => s.source_id)).toEqual(["codex:laptop"]);
  });

  it("shows a token secret once and never its hash", async () => {
    expect(
      (await register({ source_id: "src1", project_id: "p1", harness_type: "codex" })).status,
    ).toBe(201);
    const minted = await admin(stack.app, "/admin/v1/sources/src1/tokens", {
      method: "POST",
      body: JSON.stringify({ role: "ingest", name: "ci", scopes: ["traces:push"] }),
    });
    expect(minted.status).toBe(201);
    const body = (await minted.json()) as { secret: string; token: Record<string, unknown> };
    expect(body.secret.startsWith("rsi_ing_")).toBe(true);
    expect(body.token).not.toHaveProperty("secret");
    expect(body.token).not.toHaveProperty("token_hash");
    expect(JSON.stringify(body.token)).not.toContain(body.secret);

    const list = await admin(stack.app, "/admin/v1/sources/src1/tokens");
    const tokens = ((await list.json()) as { tokens: Record<string, unknown>[] }).tokens;
    expect(tokens).toHaveLength(1);
    expect(JSON.stringify(tokens)).not.toContain(body.secret);
    expect(JSON.stringify(tokens)).not.toContain("token_hash");

    const badScope = await admin(stack.app, "/admin/v1/sources/src1/tokens", {
      method: "POST",
      body: JSON.stringify({ role: "ingest", name: "nope", scopes: ["skills:write"] }),
    });
    expect(badScope.status).toBe(400);
    const past = await admin(stack.app, "/admin/v1/sources/src1/tokens", {
      method: "POST",
      body: JSON.stringify({ role: "ingest", name: "old", expires_at: "2020-01-01T00:00:00.000Z" }),
    });
    expect(past.status).toBe(400);
  });
});

describe("sessions, pins, and deletion", () => {
  it("imports, reads, pins, and purges without touching a host backup directory", async () => {
    expect(
      (await register({ source_id: "src1", project_id: "p1", harness_type: "codex" })).status,
    ).toBe(201);
    const backup = path.join(stack.dir, ".rsi-backups", "keep");
    await mkdir(path.dirname(backup), { recursive: true });
    await writeFile(backup, "leave-me");

    const imported = await admin(stack.app, "/admin/v1/sessions/import", {
      method: "POST",
      body: JSON.stringify(snapshotPush(recordsOf("one"))),
    });
    expect(imported.status).toBe(200);
    expect(await imported.json()).toMatchObject({ accepted: "stored", stored_revision: 1 });

    const page = await admin(stack.app, "/admin/v1/sessions?project_id=p1&source_id=src1");
    expect(page.status).toBe(200);
    expect(await page.json()).toMatchObject({ total: 1, limit: 50, offset: 0 });

    const detail = await admin(stack.app, "/admin/v1/sessions/src1/s1");
    expect(detail.status).toBe(200);
    const detailBody = (await detail.json()) as {
      records: unknown[];
      session: { record_count: number };
    };
    expect(detailBody.records).toEqual(recordsOf("one"));
    expect(detailBody.session.record_count).toBe(1);

    await admin(stack.app, "/admin/v1/sessions/import", {
      method: "POST",
      body: JSON.stringify(
        snapshotPush([...recordsOf("one"), ...recordsOf("two")], { revision: 2 }),
      ),
    });
    const pin = await admin(stack.app, "/admin/v1/sessions/src1/s1/revisions/1/pin", {
      method: "POST",
      body: JSON.stringify({ benchmark_id: "bench-1" }),
    });
    expect(pin.status).toBe(201);
    const pinId = ((await pin.json()) as { pin: { pin_id: string } }).pin.pin_id;

    const pinned = await admin(stack.app, "/admin/v1/sessions/src1/s1/revisions/1", {
      method: "DELETE",
    });
    expect(pinned.status).toBe(409);
    expect(await errorOf(pinned)).toMatchObject({ code: "revision_pinned" });
    const sourcePinned = await admin(stack.app, "/admin/v1/sources/src1", { method: "DELETE" });
    expect(sourcePinned.status).toBe(409);
    expect(await errorOf(sourcePinned)).toMatchObject({ code: "revision_pinned" });

    expect((await admin(stack.app, `/admin/v1/pins/${pinId}`, { method: "DELETE" })).status).toBe(
      204,
    );
    expect((await admin(stack.app, `/admin/v1/pins/${pinId}`, { method: "DELETE" })).status).toBe(
      404,
    );
    expect(
      (await admin(stack.app, "/admin/v1/sessions/src1/s1/revisions/1", { method: "DELETE" }))
        .status,
    ).toBe(204);
    const latest = await admin(stack.app, "/admin/v1/sessions/src1/s1/revisions/2", {
      method: "DELETE",
    });
    expect(latest.status).toBe(409);
    expect(await errorOf(latest)).toMatchObject({ code: "revision_is_latest" });

    const revisions = await admin(stack.app, "/admin/v1/sessions/src1/s1/revisions");
    expect((await revisions.json()) as { revisions: { revision: number }[] }).toMatchObject({
      revisions: [{ revision: 2, pins: [] }],
    });

    expect((await admin(stack.app, "/admin/v1/sources/src1", { method: "DELETE" })).status).toBe(
      204,
    );
    expect(stack.repo.getSource("src1")).toBeNull();
    expect(await readFile(backup, "utf8")).toBe("leave-me");
  });

  it("sizes session import for 68 MiB, above the 16 MiB push cap", async () => {
    expect(
      (await register({ source_id: "src1", project_id: "p1", harness_type: "codex" })).status,
    ).toBe(201);
    const underImport = await admin(stack.app, "/admin/v1/sessions/import", {
      method: "POST",
      body: "x".repeat(TRACES_PUSH_MAX_BYTES + 1),
    });
    expect(underImport.status).not.toBe(413);
    expect(underImport.status).toBe(400);

    const over = await admin(stack.app, "/admin/v1/sessions/import", {
      method: "POST",
      body: "x".repeat(SESSIONS_IMPORT_MAX_BYTES + 1),
    });
    expect(over.status).toBe(413);
    const body = (await over.json()) as RsiErrorEnvelope;
    expect(body.error.code).toBe("payload_too_large");
  });
});

describe("capabilities default", () => {
  it("stores the push-only capability set when a registration omits capabilities", async () => {
    const created = await register({ source_id: "src1", project_id: "p1", harness_type: "custom" });
    expect(created.status).toBe(201);
    expect(stack.repo.getSource("src1")?.capabilities).toEqual(DEFAULT_CAPABILITIES);
    expect(stack.repo.getSource("src1")?.defaultVisibility.messages).toBe("unknown");
  });
});
