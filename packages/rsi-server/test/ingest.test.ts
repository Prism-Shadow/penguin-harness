import type { ConnectionSummary, RsiErrorEnvelope, VisibilityMap } from "@prismshadow/rsi-protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SESSIONS_IMPORT_MAX_BYTES, TRACES_PUSH_MAX_BYTES } from "../src/http/edge.js";
import { MAX_SESSION_BYTES, MAX_SESSION_RECORDS } from "../src/service/ingest.js";
import { hashRsiToken } from "../src/service/keys.js";
import { DEFAULT_CAPABILITIES } from "../src/service/validate.js";
import {
  ADMIN,
  AVAILABLE,
  admin,
  deltaPush,
  header,
  openStack,
  push,
  recordsOf,
  snapshotPush,
} from "./helpers.js";

const NO_TOOLS: VisibilityMap = { ...AVAILABLE, tool_calls: "unavailable" };

let stack: Awaited<ReturnType<typeof openStack>>;
let secret = "";

beforeEach(async () => {
  stack = await openStack();
  const registered = await admin(stack.app, "/admin/v1/sources", {
    method: "POST",
    body: JSON.stringify({
      source_id: "src1",
      project_id: "p1",
      harness_type: "codex",
      harness_version: "0.172.0",
      access_level: "gray_box",
      connection_modes: ["push"],
      capabilities: DEFAULT_CAPABILITIES,
      default_visibility: AVAILABLE,
    }),
  });
  expect(registered.status).toBe(201);
  const minted = await admin(stack.app, "/admin/v1/sources/src1/tokens", {
    method: "POST",
    body: JSON.stringify({ role: "ingest", name: "push" }),
  });
  expect(minted.status).toBe(201);
  secret = ((await minted.json()) as { secret: string }).secret;
});

afterEach(() => stack.close());

async function envelope(res: Response): Promise<RsiErrorEnvelope["error"]> {
  expect(res.headers.get("access-control-allow-origin")).toBeNull();
  return ((await res.json()) as RsiErrorEnvelope).error;
}

const connection = (over: Partial<ConnectionSummary> = {}): ConnectionSummary => ({
  harness_type: "codex",
  access_level: "gray_box",
  connection_modes: ["push"],
  capabilities: DEFAULT_CAPABILITIES,
  default_visibility: AVAILABLE,
  ...over,
});

describe("traces.push arbitration", () => {
  it("stores a snapshot, treats the resend as a duplicate, and extends it with a delta", async () => {
    const first = recordsOf("one");
    const stored = await push(stack.app, snapshotPush(first), secret);
    expect(stored.status).toBe(200);
    expect(await stored.json()).toMatchObject({
      accepted: "stored",
      session_id: "s1",
      stored_revision: 1,
      content_sha256: expect.any(String),
    });
    const again = await push(stack.app, snapshotPush(first), secret);
    expect(await again.json()).toMatchObject({ accepted: "duplicate", stored_revision: 1 });
    expect(stack.repo.listRevisions("src1", "s1")).toHaveLength(1);

    const appended = recordsOf("two");
    const delta = await push(stack.app, deltaPush(first, appended, 1, { revision: 2 }), secret);
    expect(delta.status).toBe(200);
    expect(await delta.json()).toMatchObject({ accepted: "stored", stored_revision: 2 });
    const session = stack.repo.getSession("src1", "s1")!;
    expect(session.recordCount).toBe(2);
    expect(await stack.ingest.readSessionRecords(session.contentSha256)).toEqual([
      ...first,
      ...appended,
    ]);
  });

  it("ignores an older revision unless the push is strict", async () => {
    const first = recordsOf("one");
    await push(stack.app, snapshotPush(first), secret);
    await push(stack.app, snapshotPush([...first, recordsOf("two")[0]!], { revision: 2 }), secret);
    const ignored = await push(stack.app, snapshotPush(first, { revision: 1 }), secret);
    expect(ignored.status).toBe(200);
    expect(await ignored.json()).toMatchObject({ accepted: "stale_ignored", stored_revision: 2 });
    const strict = await push(
      stack.app,
      snapshotPush(first, { revision: 1 }, { strict: true }),
      secret,
    );
    expect(strict.status).toBe(409);
    expect(await envelope(strict)).toMatchObject({
      code: "snapshot_stale",
      phase: "push_traces",
      retryable: false,
    });
    expect(stack.repo.getSession("src1", "s1")?.storedRevision).toBe(2);
  });

  it("rejects the same revision with other content, a gap, and a visibility change on a delta", async () => {
    const first = recordsOf("one");
    await push(stack.app, snapshotPush(first), secret);
    const conflict = await push(stack.app, snapshotPush(recordsOf("other")), secret);
    expect(conflict.status).toBe(409);
    expect(await envelope(conflict)).toMatchObject({
      code: "revision_conflict",
      details: { reason: "content_sha256_mismatch" },
    });

    const gap = await push(
      stack.app,
      deltaPush(first, recordsOf("two"), 0, { revision: 2 }),
      secret,
    );
    expect(gap.status).toBe(409);
    expect(await envelope(gap)).toMatchObject({ code: "revision_gap", retryable: true });

    const visibility = await push(
      stack.app,
      deltaPush(first, recordsOf("two"), 1, { revision: 2, visibility: NO_TOOLS }),
      secret,
    );
    expect(visibility.status).toBe(400);
    expect(await envelope(visibility)).toMatchObject({
      code: "invalid_request",
      details: { reason: "visibility_change_requires_snapshot" },
    });
    const changed = await push(
      stack.app,
      snapshotPush([...first, ...recordsOf("two")], { revision: 2, visibility: NO_TOOLS }),
      secret,
    );
    expect(changed.status).toBe(200);
    expect(stack.repo.getSession("src1", "s1")?.visibility).toEqual(NO_TOOLS);
  });

  it("rejects a digest the records do not reproduce and a missing base blob", async () => {
    const lying = snapshotPush(recordsOf("one"));
    if (lying.mode !== "snapshot") throw new Error("expected a snapshot");
    lying.snapshot.content_sha256 = "ab".repeat(32);
    const bad = await push(stack.app, lying, secret);
    expect(bad.status).toBe(400);
    expect(await envelope(bad)).toMatchObject({
      code: "invalid_request",
      details: { reason: "content_sha256_mismatch" },
    });
    expect(stack.repo.getSession("src1", "s1")).toBeNull();

    await push(stack.app, snapshotPush(recordsOf("one")), secret);
    const stored = stack.repo.getSession("src1", "s1")!;
    await stack.blobs.deleteBlob(stored.contentSha256);
    const delta = await push(
      stack.app,
      deltaPush(recordsOf("one"), recordsOf("two"), 1, { revision: 2 }),
      secret,
    );
    expect(delta.status).toBe(503);
    expect(await envelope(delta)).toMatchObject({
      code: "source_unavailable",
      phase: "push_traces",
    });
  });
});

describe("connection summary", () => {
  it("applies a non-widening summary and refuses extra capabilities, pull, and a penguin visibility widen", async () => {
    const ok = await push(
      stack.app,
      snapshotPush(recordsOf("one"), {}, { connection: connection({ harness_version: "9.9.9" }) }),
      secret,
    );
    expect(ok.status).toBe(200);
    expect(stack.repo.getSource("src1")).toMatchObject({
      harnessVersion: "9.9.9",
      projectId: "p1",
      endpointUrl: null,
    });

    const widened = await push(
      stack.app,
      snapshotPush(
        recordsOf("two"),
        { revision: 2 },
        {
          connection: connection({
            capabilities: {
              ...DEFAULT_CAPABILITIES,
              traces: { ...DEFAULT_CAPABILITIES.traces, list: true },
            },
          }),
        },
      ),
      secret,
    );
    expect(widened.status).toBe(403);
    expect(await envelope(widened)).toMatchObject({ code: "permission_denied" });
    expect(stack.repo.getSource("src1")?.harnessVersion).toBe("9.9.9");
    expect(stack.repo.getSession("src1", "s1")?.storedRevision).toBe(1);

    const pull = await push(
      stack.app,
      snapshotPush(
        recordsOf("two"),
        { revision: 2 },
        {
          connection: connection({ connection_modes: ["push", "pull"] }),
        },
      ),
      secret,
    );
    expect(pull.status).toBe(403);

    stack.repo.upsertSource({
      ...stack.repo.getSource("src1")!,
      harnessType: "penguin",
      defaultVisibility: NO_TOOLS,
      updatedAt: "2026-11-30T00:00:00.000Z",
    });
    const penguin = await push(
      stack.app,
      snapshotPush(
        recordsOf("two"),
        { revision: 2, harness_type: "penguin" },
        {
          connection: connection({ harness_type: "penguin", default_visibility: AVAILABLE }),
        },
      ),
      secret,
    );
    expect(penguin.status).toBe(403);
    expect((await envelope(penguin)).message).toMatch(/visibility/);
    expect(stack.repo.getSource("src1")?.defaultVisibility).toEqual(NO_TOOLS);
  });
});

describe("/v1 edge", () => {
  it("answers every refusal with an RsiErrorEnvelope and never a CORS header", async () => {
    const missing = await push(stack.app, snapshotPush(recordsOf("one")), null);
    expect(missing.status).toBe(401);
    expect(await envelope(missing)).toMatchObject({ code: "unauthorized", phase: "push_traces" });

    const unknown = await push(
      stack.app,
      snapshotPush(recordsOf("one")),
      "rsi_ing_not-a-real-token",
    );
    expect(unknown.status).toBe(401);
    expect(await envelope(unknown)).toMatchObject({ code: "unauthorized" });

    const control = await admin(stack.app, "/admin/v1/sources/src1/tokens", {
      method: "POST",
      body: JSON.stringify({ role: "control", name: "read" }),
    });
    const controlSecret = ((await control.json()) as { secret: string }).secret;
    const denied = await push(stack.app, snapshotPush(recordsOf("one")), controlSecret);
    expect(denied.status).toBe(403);
    expect(await envelope(denied)).toMatchObject({ code: "permission_denied" });

    stack.repo.insertToken({
      tokenId: "empty-scopes",
      tokenHash: hashRsiToken("rsi_ing_empty-scopes-token"),
      sourceId: "src1",
      projectId: "p1",
      role: "ingest",
      scopes: [],
      prefix: "rsi_ing_empty-sc",
      name: "empty",
      createdBy: "admin",
      createdAt: "2026-11-30T00:00:00.000Z",
      expiresAt: null,
      revokedAt: null,
      lastUsedAt: null,
    });
    const noScope = await push(
      stack.app,
      snapshotPush(recordsOf("one")),
      "rsi_ing_empty-scopes-token",
    );
    expect(noScope.status).toBe(403);

    const other = snapshotPush(recordsOf("one"), { source_id: "src2" });
    const wrongSource = await push(stack.app, other, secret);
    expect(wrongSource.status).toBe(403);
    expect(await envelope(wrongSource)).toMatchObject({ code: "permission_denied" });

    const version = await push(
      stack.app,
      { ...snapshotPush(recordsOf("one")), protocol_version: "v0" },
      secret,
    );
    expect(version.status).toBe(400);
    expect(await envelope(version)).toMatchObject({ code: "protocol_version_unsupported" });

    const text = await stack.app.request("/v1/traces/push", {
      method: "POST",
      headers: { "content-type": "text/plain", authorization: `Bearer ${secret}` },
      body: "nope",
    });
    expect(text.status).toBe(415);
    expect(await envelope(text)).toMatchObject({ code: "invalid_request", phase: "push_traces" });

    const broken = await push(stack.app, "{", secret);
    expect(broken.status).toBe(400);
    expect(await envelope(broken)).toMatchObject({ code: "invalid_request" });

    const absent = await stack.app.request("/v1/does-not-exist");
    expect(absent.status).toBe(404);
    expect(await envelope(absent)).toMatchObject({ code: "invalid_request" });
    expect(absent.headers.get("content-type")).toMatch(/application\/json/);

    const preflight = await stack.app.request("/v1/traces/push", { method: "OPTIONS" });
    expect(preflight.status).toBe(404);
    expect(preflight.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("revokes and expires a token from the next push on", async () => {
    const listed = await admin(stack.app, "/admin/v1/sources/src1/tokens");
    const tokenId = ((await listed.json()) as { tokens: { token_id: string }[] }).tokens[0]!
      .token_id;
    expect(
      (await admin(stack.app, `/admin/v1/sources/src1/tokens/${tokenId}`, { method: "DELETE" }))
        .status,
    ).toBe(204);
    const revoked = await push(stack.app, snapshotPush(recordsOf("one")), secret);
    expect(revoked.status).toBe(401);

    stack.repo.insertToken({
      tokenId: "expired",
      tokenHash: hashRsiToken("rsi_ing_expired-token-value"),
      sourceId: "src1",
      projectId: "p1",
      role: "ingest",
      scopes: ["traces:push"],
      prefix: "rsi_ing_expired-",
      name: "old",
      createdBy: "admin",
      createdAt: "2026-11-30T00:00:00.000Z",
      expiresAt: "not-a-date",
      revokedAt: null,
      lastUsedAt: null,
    });
    const expired = await push(
      stack.app,
      snapshotPush(recordsOf("one")),
      "rsi_ing_expired-token-value",
    );
    expect(expired.status).toBe(401);
  });

  it("caps a push at 16 MiB and a session at 50,000 records or 64 MiB", async () => {
    expect(TRACES_PUSH_MAX_BYTES).toBe(16 * 1024 * 1024);
    expect(SESSIONS_IMPORT_MAX_BYTES).toBe(68 * 1024 * 1024);
    expect(MAX_SESSION_BYTES).toBe(64 * 1024 * 1024);

    const tooBig = await push(stack.app, "x".repeat(TRACES_PUSH_MAX_BYTES + 1), secret);
    expect(tooBig.status).toBe(413);
    expect(await envelope(tooBig)).toMatchObject({
      code: "payload_too_large",
      phase: "push_traces",
    });

    const many = await push(
      stack.app,
      {
        mode: "snapshot",
        source_id: "src1",
        snapshot: {
          ...header(),
          content_sha256: "ab".repeat(32),
          metadata_sha256: "cd".repeat(32),
          records: Array.from({ length: MAX_SESSION_RECORDS + 1 }, () => ({ n: 1 })),
        },
      },
      secret,
    );
    expect(many.status).toBe(413);
    expect(await envelope(many)).toMatchObject({
      code: "payload_too_large",
      details: { limit: MAX_SESSION_RECORDS },
    });
    expect(stack.repo.getSession("src1", "s1")).toBeNull();

    const bulky = snapshotPush([
      {
        timestamp: "2026-11-30T00:00:00.000Z",
        type: "model_msg",
        payload: { type: "text", text: "x".repeat(MAX_SESSION_BYTES) },
      } as unknown as ReturnType<typeof recordsOf>[number],
    ]);
    await expect(
      stack.ingest.ingestPush(stack.repo.getSource("src1")!, bulky),
    ).rejects.toMatchObject({
      code: "payload_too_large",
      status: 413,
    });
    expect(stack.repo.getSession("src1", "s1")).toBeNull();
  });
});
