/**
 * The RSI API's receiver on the wire: the real Hono app, requests in, response bytes out.
 *
 * Scenarios:
 * - Given a Project owner, a source is registered, an ingest token is minted (its secret shown
 *   once, its hash never listed), and a revoked or expired token is refused from then on.
 * - Given `POST /api/rsi/v1/traces/push`, no Bearer, a cookie alone, a control token, another
 *   source's token, a protocol version other than v1, malformed JSON and a non-JSON body are each
 *   refused with an `RsiErrorEnvelope`, and no answer carries Access-Control-Allow-Origin.
 * - Given a Session, a snapshot (revision 1), its resend (duplicate), a delta (revision 2), a
 *   stale push (ignored, or 409 `snapshot_stale` when strict), the same revision with other
 *   content (409 `revision_conflict`), a delta on a base the receiver does not hold (409
 *   `revision_gap`), and a visibility change (400 as a delta, stored as a snapshot) each land as
 *   PRFC-0028 says.
 * - Given a pinned revision, purging it is 409 `revision_pinned` until the pin is released; the
 *   latest revision is never purged.
 * - Given an in-process import, it takes the push's own merge and blob store.
 * - Given a lowered attachment budget, a push above it still lands, and an ordinary write of the
 *   same size is refused; a push above 16 MB is 413 in the protocol's own body.
 * - Given Project access, a member reads and an outsider is turned away; only the owner mints.
 */
import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  computeSessionContentSha256,
  computeSessionMetadataSha256,
} from "@prismshadow/rsi-protocol";
import type {
  AmspRecord,
  RsiErrorEnvelope,
  SessionSnapshot,
  SnapshotHeader,
  TracesPushPayload,
  VisibilityMap,
} from "@prismshadow/rsi-protocol";
import type { RsiStore } from "@prismshadow/penguin-library-rsi";
import { RsiBlobStore } from "@prismshadow/penguin-library-rsi";
import { bodyLimitBytes } from "@prismshadow/penguin-library-setting/attachment-limits";
import { rsiBodyLimitBytes } from "../src/rsi/http-edge.js";
import type { RsiIngest } from "../src/rsi/ingest.js";
import { hashRsiToken } from "../src/rsi/keys.js";
import { apiClient, createTestApp, loginAdmin, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PREFIX = "/api/rsi/v1";
const PROJECT = "rsi_main";
const OTHER_PROJECT = "rsi_other";
const SOURCE = "codex-dev-laptop";
const ADMIN = `/api/projects/${PROJECT}/rsi`;

const AVAILABLE: VisibilityMap = {
  messages: "available",
  tool_calls: "available",
  skill_usage: "available",
  subagents: "available",
  raw_log: "available",
};
const NO_TOOLS: VisibilityMap = { ...AVAILABLE, tool_calls: "unavailable" };

const record = (text: string): AmspRecord =>
  ({
    timestamp: "2026-11-26T10:00:00.000Z",
    type: "event_msg",
    payload: { type: "hook", hook: "stop", name: text },
  }) as unknown as AmspRecord;

type Header = Omit<SnapshotHeader, "content_sha256" | "metadata_sha256">;

function header(over: Partial<Header> = {}): Header {
  return {
    session_id: "s1",
    source_id: SOURCE,
    harness_type: "codex",
    started_at: "2026-11-26T10:00:00.000Z",
    started_at_source: "transcript",
    updated_at: "2026-11-26T10:05:00.000Z",
    status: "completed",
    revision: 1,
    visibility: AVAILABLE,
    ...over,
  };
}

/** A snapshot whose two digests are the true ones for its content. */
function snapshotPush(
  records: AmspRecord[],
  over: Partial<Header> = {},
  extra: { strict?: boolean } = {},
): TracesPushPayload {
  const h = header(over);
  const sealed = {
    ...h,
    content_sha256: computeSessionContentSha256(records),
    metadata_sha256: "",
  } as SnapshotHeader;
  sealed.metadata_sha256 = computeSessionMetadataSha256(sealed);
  const snapshot: SessionSnapshot = { ...sealed, records };
  return { mode: "snapshot", source_id: h.source_id, ...extra, snapshot };
}

/** A delta that extends `before` with `append`, its digests rebuilt over the whole. */
function deltaPush(
  before: AmspRecord[],
  append: AmspRecord[],
  base: number,
  over: Partial<Header> = {},
): TracesPushPayload {
  const h = header(over);
  const sealed = {
    ...h,
    content_sha256: computeSessionContentSha256([...before, ...append]),
    metadata_sha256: "",
  } as SnapshotHeader;
  sealed.metadata_sha256 = computeSessionMetadataSha256(sealed);
  return {
    mode: "delta",
    source_id: h.source_id,
    base_revision: base,
    header: sealed,
    append_records: append,
  };
}

describe("RSI API: traces.push and the Project routes", () => {
  let t: TestApp;
  let admin: ReturnType<typeof apiClient>;
  let ingest = "";
  let ingestId = "";
  let store: RsiStore;
  /** Milliseconds the app's clock runs ahead of the machine's. */
  let skew = 0;

  const push = (
    body: unknown,
    init: { token?: string | null; headers?: Record<string, string>; raw?: string } = {},
  ) =>
    t.app.request(`${PREFIX}/traces/push`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(init.token === null ? {} : { authorization: `Bearer ${init.token ?? ingest}` }),
        ...init.headers,
      },
      body: init.raw ?? JSON.stringify(body),
    });

  const envelopeOf = async (res: Response): Promise<RsiErrorEnvelope["error"]> =>
    ((await res.json()) as RsiErrorEnvelope).error;

  const mint = async (sourceId: string, body: Record<string, unknown>) => {
    const res = await admin.post(`${ADMIN}/sources/${sourceId}/tokens`, body);
    expect(res.status).toBe(201);
    return (await res.json()) as { token: { token_id: string }; secret: string };
  };

  beforeAll(async () => {
    t = await createTestApp({ now: () => new Date(Date.now() + skew) });
    admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    for (const projectId of [PROJECT, OTHER_PROJECT]) {
      expect((await admin.post("/api/projects", { projectId, name: projectId })).status).toBe(201);
    }
    store = t.deps.tree.api<RsiStore>("RsiModule", "RsiStore");
    const registered = await admin.post(`${ADMIN}/sources`, {
      source_id: SOURCE,
      harness_type: "codex",
    });
    expect(registered.status).toBe(201);
    const minted = await mint(SOURCE, { role: "ingest", name: "laptop" });
    ingest = minted.secret;
    ingestId = minted.token.token_id;
  });
  afterAll(async () => {
    await t.cleanup();
  });

  describe("sources and tokens", () => {
    it("a token's secret is shown once, and the list never carries a secret or a hash", async () => {
      expect(ingest).toMatch(/^rsi_ing_[A-Za-z0-9_-]{43}$/);
      const list = await admin.get(`${ADMIN}/sources/${SOURCE}/tokens`);
      const text = await list.text();
      expect(text).not.toContain(ingest);
      expect(text).not.toContain("token_hash");
      expect(JSON.parse(text).tokens).toEqual([
        expect.objectContaining({ token_id: ingestId, role: "ingest", name: "laptop" }),
      ]);
    });

    it("a source id another Project holds is 409, and the same Project updates its own", async () => {
      const other = await admin.post(`/api/projects/${OTHER_PROJECT}/rsi/sources`, {
        source_id: SOURCE,
        harness_type: "codex",
      });
      expect(other.status).toBe(409);
      const again = await admin.post(`${ADMIN}/sources`, {
        source_id: SOURCE,
        harness_type: "codex",
        harness_version: "0.172.0",
        connection_modes: ["push", "pull"],
        endpoint_url: "http://127.0.0.1:9999",
      });
      expect(again.status).toBe(200);
      expect(store.getSource(SOURCE)).toMatchObject({
        projectId: PROJECT,
        harnessVersion: "0.172.0",
        connectionModes: ["push", "pull"],
        endpointUrl: "http://127.0.0.1:9999/",
      });
      // A subsequent partial update preserves omitted optional fields rather than resetting them.
      const partial = await admin.post(`${ADMIN}/sources`, {
        source_id: SOURCE,
        harness_type: "codex",
        harness_version: "0.172.1",
      });
      expect(partial.status).toBe(200);
      expect(store.getSource(SOURCE)).toMatchObject({
        projectId: PROJECT,
        harnessVersion: "0.172.1",
        connectionModes: ["push", "pull"],
        endpointUrl: "http://127.0.0.1:9999/",
      });
    });

    it("refuses a registration whose id another Project takes after the pre-check", async () => {
      // The pre-check is not atomic; make the upsert report another Project's row, as it does
      // when that row lands between the check and the write.
      const foreign = { ...store.getSource(SOURCE)!, projectId: OTHER_PROJECT };
      const original = store.upsertSource.bind(store);
      store.upsertSource = () => foreign;
      try {
        const res = await admin.post(`${ADMIN}/sources`, {
          source_id: "raced-into-other-project",
          harness_type: "codex",
        });
        expect(res.status).toBe(409);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
          "source_id_taken",
        );
      } finally {
        store.upsertSource = original;
      }
    });

    it("a malformed registration is 400", async () => {
      for (const body of [
        { harness_type: "codex" },
        { source_id: "bad id/with slash", harness_type: "codex" },
        { source_id: "x1", harness_type: "emacs" },
        { source_id: "x1", harness_type: "codex", endpoint_url: "ftp://adapter" },
        { source_id: "x1", harness_type: "codex", default_visibility: { messages: "available" } },
      ]) {
        const res = await admin.post(`${ADMIN}/sources`, body);
        expect(res.status, JSON.stringify(body)).toBe(400);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe("bad_request");
      }
    });

    it("a token takes scopes of its role only, and an expiry in the future", async () => {
      for (const body of [
        { role: "ingest", name: "n", scopes: ["skills:write"] },
        { role: "control", name: "n", scopes: [] },
        { role: "ingest", name: "n", expires_at: "2020-01-01T00:00:00Z" },
        { role: "root", name: "n" },
        { role: "ingest", name: "  " },
      ]) {
        const res = await admin.post(`${ADMIN}/sources/${SOURCE}/tokens`, body);
        expect(res.status, JSON.stringify(body)).toBe(400);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe("bad_request");
      }
    });

    it("a revoked token is refused from the next push on", async () => {
      const { token, secret } = await mint(SOURCE, { role: "ingest", name: "to revoke" });
      const body = snapshotPush([record("revoke")], { session_id: "revoked" });
      expect((await push(body, { token: secret })).status).toBe(200);
      expect(
        (await admin.delete(`${ADMIN}/sources/${SOURCE}/tokens/${token.token_id}`)).status,
      ).toBe(204);
      const refused = await push(body, { token: secret });
      expect(refused.status).toBe(401);
      expect(await envelopeOf(refused)).toMatchObject({
        code: "unauthorized",
        phase: "push_traces",
      });
      const listed = (await (await admin.get(`${ADMIN}/sources/${SOURCE}/tokens`)).json()) as {
        tokens: Array<{ token_id: string; revoked_at: string | null; last_used_at: string | null }>;
      };
      const row = listed.tokens.find((x) => x.token_id === token.token_id)!;
      expect(row.revoked_at).not.toBeNull();
      expect(row.last_used_at).not.toBeNull();
    });

    it("an expired token is refused", async () => {
      const soon = new Date(Date.now() + 60_000).toISOString();
      const { secret } = await mint(SOURCE, { role: "ingest", name: "expiring", expires_at: soon });
      const body = snapshotPush([record("expiry")], { session_id: "expiring" });
      expect((await push(body, { token: secret })).status).toBe(200);
      skew = 5 * 60_000;
      try {
        expect((await push(body, { token: secret })).status).toBe(401);
        expect((await push(body)).status).toBe(200);
      } finally {
        skew = 0;
      }
    });
  });

  describe("what the gate and the edge refuse", () => {
    const body = () => snapshotPush([record("gate")], { session_id: "gate" });
    const refusal = async (res: Response, status: number, code: string) => {
      expect(res.status).toBe(status);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
      expect(res.headers.get("content-type")).toContain("application/json");
      const error = await envelopeOf(res);
      expect(error).toMatchObject({ code, phase: "push_traces" });
      expect(typeof error.retryable).toBe("boolean");
      expect(typeof error.repair_hint).toBe("string");
    };

    it("no Authorization header is 401", async () => {
      await refusal(await push(body(), { token: null }), 401, "unauthorized");
    });

    it("a Session cookie alone is 401: the group never reads one", async () => {
      const cookie = (await loginAdmin(t.app)).cookie;
      await refusal(await push(body(), { token: null, headers: { cookie } }), 401, "unauthorized");
    });

    it("an unknown or malformed Bearer is 401", async () => {
      await refusal(await push(body(), { token: "rsi_ing_nope" }), 401, "unauthorized");
      await refusal(
        await push(body(), { token: null, headers: { authorization: "Basic abc" } }),
        401,
        "unauthorized",
      );
    });

    it("a control token is 403 permission_denied", async () => {
      const { secret } = await mint(SOURCE, { role: "control", name: "ctl" });
      expect(secret).toMatch(/^rsi_ctl_/);
      await refusal(await push(body(), { token: secret }), 403, "permission_denied");
    });

    it("an ingest token with no scopes is 403 permission_denied, and a malformed expires_at fails closed with 401", async () => {
      const emptyScopeSecret = `rsi_ing_${"a".repeat(43)}`;
      store.insertToken({
        tokenId: "tok-empty-scopes",
        sourceId: SOURCE,
        projectId: PROJECT,
        tokenHash: hashRsiToken(emptyScopeSecret),
        prefix: emptyScopeSecret.slice(0, 16),
        role: "ingest",
        name: "empty-scopes",
        scopes: [],
        createdBy: "admin",
        createdAt: new Date().toISOString(),
        expiresAt: null,
        revokedAt: null,
        lastUsedAt: null,
      });
      await refusal(await push(body(), { token: emptyScopeSecret }), 403, "permission_denied");

      const badExpirySecret = `rsi_ing_${"b".repeat(43)}`;
      store.insertToken({
        tokenId: "tok-bad-expiry",
        sourceId: SOURCE,
        projectId: PROJECT,
        tokenHash: hashRsiToken(badExpirySecret),
        prefix: badExpirySecret.slice(0, 16),
        role: "ingest",
        name: "bad-expiry",
        scopes: ["traces:push"],
        createdBy: "admin",
        createdAt: new Date().toISOString(),
        expiresAt: "not-a-valid-date",
        revokedAt: null,
        lastUsedAt: null,
      });
      await refusal(await push(body(), { token: badExpirySecret }), 401, "unauthorized");
    });

    it("a token of another source, or a body naming one, is 403 permission_denied", async () => {
      expect(
        (
          await admin.post(`${ADMIN}/sources`, {
            source_id: "other-source",
            harness_type: "custom",
          })
        ).status,
      ).toBe(201);
      const { secret } = await mint("other-source", { role: "ingest", name: "other" });
      await refusal(await push(body(), { token: secret }), 403, "permission_denied");
      const forged = snapshotPush([record("gate")], {
        session_id: "gate",
        source_id: "other-source",
      });
      await refusal(await push(forged), 403, "permission_denied");
      expect(store.getSession("other-source", "gate")).toBeNull();
    });

    it("a protocol_version other than v1 is 400 protocol_version_unsupported", async () => {
      const res = await push({ ...body(), protocol_version: "v2" });
      await refusal(res, 400, "protocol_version_unsupported");
      expect((await push({ ...body(), protocol_version: "v1" })).status).toBe(200);
    });

    it("a body that is not JSON, or not a push, is 400 invalid_request", async () => {
      await refusal(await push(null, { raw: "{not json" }), 400, "invalid_request");
      await refusal(await push({ mode: "snapshot" }), 400, "invalid_request");
      await refusal(await push([1, 2]), 400, "invalid_request");
      const snapshot = (body() as { snapshot: SessionSnapshot }).snapshot;
      await refusal(
        await push({
          mode: "snapshot",
          source_id: SOURCE,
          snapshot: { ...snapshot, visibility: { messages: "available" } },
        }),
        400,
        "invalid_request",
      );
      for (const badHeaderField of [
        { workspace: { nested: true } },
        { ended_at: 123 },
        { normalization: "bogus" },
        { integrity: { dropped_lines: -1, torn_tail: false } },
        { raw_path: 42 },
      ]) {
        await refusal(
          await push({
            mode: "snapshot",
            source_id: SOURCE,
            snapshot: { ...snapshot, ...badHeaderField },
          }),
          400,
          "invalid_request",
        );
      }
    });

    it("a body that is not application/json is 415 in the protocol's body", async () => {
      await refusal(
        await push(null, { raw: "x=1", headers: { "content-type": "text/plain" } }),
        415,
        "invalid_request",
      );
    });

    it("an unknown path under the prefix is a JSON 404 envelope, never the SPA", async () => {
      const res = await t.app.request(`${PREFIX}/nope`, {
        method: "GET",
        headers: { authorization: `Bearer ${ingest}` },
      });
      expect(res.status).toBe(404);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
      expect(await envelopeOf(res)).toMatchObject({ code: "invalid_request", phase: "discovery" });
    });

    it("non-penguin sources are refused with 501 on all native adapter routes even with full capabilities, and M2 hook/eval stubs return 501 after auth", async () => {
      const fullCapSource = "codex-full-caps";
      expect(
        (
          await admin.post(`${ADMIN}/sources`, {
            source_id: fullCapSource,
            harness_type: "codex",
            connection_modes: ["push", "pull"],
            capabilities: {
              traces: { list: true, pull: true, push: true, source_replay: false },
              skills: {
                pull: true,
                push: true,
                rollback: true,
                needs_manual_approval: false,
                scopes: [],
                writable: true,
              },
              hooks: { install: true, events: ["pre_tool_use"] },
              eval: { run: true },
            },
          })
        ).status,
      ).toBe(201);
      const { secret: fullControl } = await mint(fullCapSource, {
        role: "control",
        name: "full-ctl",
        scopes: ["control:read", "hooks:read", "hooks:manage", "skills:write", "eval:run"],
      });
      const { secret: readOnly } = await mint(fullCapSource, {
        role: "control",
        name: "ro-ctl",
        scopes: ["control:read"],
      });
      for (const [route, phase] of [
        ["/traces/list", "pull_traces"],
        ["/traces/pull", "pull_traces"],
        ["/skills/pull", "skills"],
        ["/skills/push", "push"],
        ["/skills/rollback", "rollback"],
      ] as const) {
        const nativeRes = await t.app.request(`${PREFIX}${route}`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${fullControl}`,
          },
          body: "{}",
        });
        expect(nativeRes.status, `POST ${route}`).toBe(501);
        expect(await envelopeOf(nativeRes)).toMatchObject({
          code: "unsupported_capability",
          phase,
        });
      }

      // Unauthenticated -> 401; under-scoped -> 403; authorized -> 501 unsupported_capability
      expect((await t.app.request(`${PREFIX}/hooks/status`)).status).toBe(401);
      expect(
        (
          await t.app.request(`${PREFIX}/hooks/status`, {
            headers: { authorization: `Bearer ${readOnly}` },
          })
        ).status,
      ).toBe(403);
      for (const [method, route, phase] of [
        ["POST", "/hooks", "hook"],
        ["GET", "/hooks/status", "hook"],
        ["DELETE", "/hooks/h1", "hook"],
        ["POST", "/eval/run", "eval"],
      ] as const) {
        const res = await t.app.request(`${PREFIX}${route}`, {
          method,
          headers: {
            authorization: `Bearer ${fullControl}`,
            ...(method === "POST" ? { "content-type": "application/json" } : {}),
          },
          ...(method === "POST" ? { body: "{}" } : {}),
        });
        expect(res.status, `${method} ${route}`).toBe(501);
        expect(await envelopeOf(res)).toMatchObject({
          code: "unsupported_capability",
          phase,
        });
      }
    });

    it("a preflight is not answered with a CORS grant, and a success carries none", async () => {
      const preflight = await t.app.request(`${PREFIX}/traces/push`, {
        method: "OPTIONS",
        headers: { origin: "https://evil.example", "access-control-request-method": "POST" },
      });
      expect(preflight.headers.get("access-control-allow-origin")).toBeNull();
      const ok = await push(body(), { headers: { origin: "https://evil.example" } });
      expect(ok.status).toBe(200);
      expect(ok.headers.get("access-control-allow-origin")).toBeNull();
    });

    it("a foreign failure leaves as the fixed source_unavailable body, without its text", async () => {
      const original = store.getSession.bind(store);
      store.getSession = () => {
        throw new Error("C:\\secret\\path leaked");
      };
      try {
        const res = await push(snapshotPush([record("boom")], { session_id: "boom" }));
        expect(res.status).toBe(503);
        const text = await res.text();
        expect(text).not.toContain("secret");
        expect(JSON.parse(text).error).toMatchObject({
          code: "source_unavailable",
          phase: "internal",
          retryable: true,
        });
      } finally {
        store.getSession = original;
      }
    });
  });

  describe("revisions", () => {
    const r1 = [record("one")];
    const r2 = [record("two")];
    const ack = async (res: Response) => (await res.json()) as Record<string, any>;

    it("a snapshot is stored at revision 1, and its resend is a duplicate", async () => {
      const res = await push(snapshotPush(r1));
      expect(res.status).toBe(200);
      expect(await ack(res)).toMatchObject({
        accepted: "stored",
        session_id: "s1",
        stored_revision: 1,
        sync: { state: "synced", stored_revision: 1 },
      });
      const resend = await ack(await push(snapshotPush(r1)));
      expect(resend).toMatchObject({ accepted: "duplicate", stored_revision: 1 });
      expect(store.listRevisions(SOURCE, "s1")).toHaveLength(1);
    });

    it("a delta extends the Session to revision 2 over the stored records", async () => {
      const res = await ack(await push(deltaPush(r1, r2, 1, { revision: 2 })));
      expect(res).toMatchObject({ accepted: "stored", stored_revision: 2 });
      const stored = store.getSession(SOURCE, "s1")!;
      expect(stored).toMatchObject({ storedRevision: 2, recordCount: 2 });
      const records = await t.deps.tree
        .api<{ readSessionRecords(d: string): Promise<AmspRecord[] | null> }>(
          "RsiModule",
          "RsiIngest",
        )
        .readSessionRecords(stored.contentSha256);
      expect(records).toEqual([...r1, ...r2]);
    });

    it("an older revision is ignored, or 409 snapshot_stale when strict", async () => {
      const ignored = await ack(await push(snapshotPush(r1)));
      expect(ignored).toMatchObject({ accepted: "stale_ignored", stored_revision: 2 });
      const strict = await push(snapshotPush(r1, {}, { strict: true }));
      expect(strict.status).toBe(409);
      expect(await envelopeOf(strict)).toMatchObject({
        code: "snapshot_stale",
        phase: "push_traces",
        details: { stored_revision: 2 },
      });
      expect(store.getSession(SOURCE, "s1")!.storedRevision).toBe(2);
    });

    it("the same revision with other content is 409 revision_conflict", async () => {
      const res = await push(snapshotPush([record("other")], { revision: 2 }));
      expect(res.status).toBe(409);
      expect(await envelopeOf(res)).toMatchObject({
        code: "revision_conflict",
        details: { stored_revision: 2, reason: "content_sha256_mismatch" },
      });
    });

    it("a delta on a base the receiver does not hold is 409 revision_gap", async () => {
      const res = await push(deltaPush([...r1, ...r2], [record("three")], 1, { revision: 3 }));
      expect(res.status).toBe(409);
      expect(await envelopeOf(res)).toMatchObject({
        code: "revision_gap",
        details: { stored_revision: 2, base_revision: 1 },
      });
      const unknown = await push(deltaPush([], [record("x")], 1, { session_id: "never-seen" }));
      expect((await envelopeOf(unknown)).code).toBe("revision_gap");
    });

    it("a visibility change is 400 as a delta and stored as a snapshot at revision 3", async () => {
      const all = [...r1, ...r2];
      const delta = await push(
        deltaPush(all, [record("three")], 2, { revision: 3, visibility: NO_TOOLS }),
      );
      expect(delta.status).toBe(400);
      expect(await envelopeOf(delta)).toMatchObject({
        code: "invalid_request",
        details: { reason: "visibility_change_requires_snapshot" },
      });
      const snapshot = await ack(
        await push(snapshotPush([...all, record("three")], { revision: 3, visibility: NO_TOOLS })),
      );
      expect(snapshot).toMatchObject({ accepted: "stored", stored_revision: 3 });
      expect(store.getSession(SOURCE, "s1")!.visibility).toEqual(NO_TOOLS);
    });

    it("a digest the records do not reproduce is 400 for a snapshot", async () => {
      const bad = snapshotPush([record("liar")], { session_id: "liar" }) as {
        snapshot: SessionSnapshot;
      };
      bad.snapshot.records = [record("changed")];
      const res = await push(bad);
      expect(res.status).toBe(400);
      expect(await envelopeOf(res)).toMatchObject({
        code: "invalid_request",
        details: { reason: "content_sha256_mismatch" },
      });
      expect(store.getSession(SOURCE, "liar")).toBeNull();
    });

    it("a push carrying a connection summary updates the source and keeps its Project", async () => {
      const connection = {
        harness_type: "codex",
        harness_version: "0.173.0",
        connection_modes: ["push"],
        access_level: "gray_box",
        capabilities: (store.getSource(SOURCE)!.capabilities as unknown) ?? {},
        default_visibility: NO_TOOLS,
      };
      const res = await push({
        ...snapshotPush([record("conn")], { session_id: "conn" }),
        connection,
      });
      expect(res.status).toBe(200);
      expect(store.getSource(SOURCE)).toMatchObject({
        projectId: PROJECT,
        harnessVersion: "0.173.0",
        accessLevel: "gray_box",
        connectionModes: ["push"],
        defaultVisibility: NO_TOOLS,
      });

      // Independent source for malformed connection and privilege-escalation checks so they never
      // depend on earlier tests mutating SOURCE.
      const lockedSource = "codex-conn-lock";
      expect(
        (
          await admin.post(`${ADMIN}/sources`, {
            source_id: lockedSource,
            harness_type: "codex",
            connection_modes: ["push"],
            default_visibility: AVAILABLE,
          })
        ).status,
      ).toBe(201);
      const { secret: lockedIngest } = await mint(lockedSource, {
        role: "ingest",
        name: "conn-lock-ing",
      });
      const before = store.getSource(lockedSource)!;
      const baseConnection = {
        harness_type: "codex",
        harness_version: "0.173.0",
        connection_modes: ["push"],
        access_level: "gray_box",
        capabilities: before.capabilities,
        default_visibility: NO_TOOLS,
      };

      const bad = await push(
        {
          ...snapshotPush([record("c2")], { session_id: "c2", source_id: lockedSource }),
          connection: 1,
        },
        { token: lockedIngest },
      );
      expect(bad.status).toBe(400);
      expect(await envelopeOf(bad)).toMatchObject({
        code: "invalid_request",
        phase: "push_traces",
      });
      expect(store.getSession(lockedSource, "c2")).toBeNull();

      // Empty capabilities object is malformed (400), not accepted as valid capabilities.
      const emptyCaps = await push(
        {
          ...snapshotPush([record("c3")], { session_id: "c3", source_id: lockedSource }),
          connection: { ...baseConnection, capabilities: {} },
        },
        { token: lockedIngest },
      );
      expect(emptyCaps.status).toBe(400);
      expect(await envelopeOf(emptyCaps)).toMatchObject({
        code: "invalid_request",
        phase: "push_traces",
      });
      expect(store.getSession(lockedSource, "c3")).toBeNull();

      // An ingest token cannot escalate capabilities, enable pull mode, or change harness_type.
      const escalateCaps = await push(
        {
          ...snapshotPush([record("c4")], { session_id: "c4", source_id: lockedSource }),
          connection: {
            ...baseConnection,
            capabilities: {
              ...before.capabilities,
              skills: { ...before.capabilities.skills, push: true, writable: true },
            },
          },
        },
        { token: lockedIngest },
      );
      expect(escalateCaps.status).toBe(403);
      expect(await envelopeOf(escalateCaps)).toMatchObject({
        code: "permission_denied",
        phase: "push_traces",
      });
      expect(store.getSession(lockedSource, "c4")).toBeNull();

      const escalatePull = await push(
        {
          ...snapshotPush([record("c5")], { session_id: "c5", source_id: lockedSource }),
          connection: { ...baseConnection, connection_modes: ["push", "pull"] },
        },
        { token: lockedIngest },
      );
      expect(escalatePull.status).toBe(403);
      expect(await envelopeOf(escalatePull)).toMatchObject({
        code: "permission_denied",
        phase: "push_traces",
      });
      expect(store.getSession(lockedSource, "c5")).toBeNull();

      const changeHarness = await push(
        {
          ...snapshotPush([record("c6")], { session_id: "c6", source_id: lockedSource }),
          connection: { ...baseConnection, harness_type: "penguin" },
        },
        { token: lockedIngest },
      );
      expect(changeHarness.status).toBe(403);
      expect(await envelopeOf(changeHarness)).toMatchObject({
        code: "permission_denied",
        phase: "push_traces",
      });
      expect(store.getSession(lockedSource, "c6")).toBeNull();
      expect(store.getSource(lockedSource)).toEqual(before);
    });

    it("a delta over an empty-record snapshot fails 503 when the base blob is missing", async () => {
      const emptySnap = await push(snapshotPush([], { session_id: "empty-base" }));
      expect(emptySnap.status).toBe(200);
      const { content_sha256: emptyDigest } = (await emptySnap.json()) as {
        content_sha256: string;
      };
      const blobPath = path.join(t.root, "rsi", "blobs", `${emptyDigest}.json`);
      await fs.rm(blobPath);

      const delta = await push(
        deltaPush([], [record("after-empty")], 1, { session_id: "empty-base", revision: 2 }),
      );
      expect(delta.status).toBe(503);
      expect(await envelopeOf(delta)).toMatchObject({
        code: "source_unavailable",
        phase: "push_traces",
        retryable: true,
      });
      expect(store.getSession(SOURCE, "empty-base")).toMatchObject({
        storedRevision: 1,
        recordCount: 0,
      });
    });

    it("concurrent pushes of one revision store it once and acknowledge the rest as duplicates", async () => {
      const body = snapshotPush([record("race")], { session_id: "race" });
      const results = await Promise.all(Array.from({ length: 5 }, () => push(body)));
      const accepted = (await Promise.all(results.map(ack))).map((r) => r.accepted);
      expect(accepted.filter((a) => a === "stored")).toHaveLength(1);
      expect(accepted.filter((a) => a === "duplicate")).toHaveLength(4);
      expect(store.listRevisions(SOURCE, "race")).toHaveLength(1);
    });
  });

  describe("reading, pinning and purging", () => {
    const listed = async (path: string) =>
      (await (await admin.get(`${ADMIN}${path}`)).json()) as any;

    it("lists the Project's Sessions and reads the latest revision with its records", async () => {
      const sessions = await listed(`/sessions?source_id=${SOURCE}&limit=100`);
      expect(sessions.sessions.map((s: { session_id: string }) => s.session_id)).toEqual(
        expect.arrayContaining(["s1", "race", "conn"]),
      );
      expect(sessions.total).toBe(sessions.sessions.length);
      const s1 = await listed(`/sessions/${SOURCE}/s1`);
      expect(s1.session).toMatchObject({
        stored_revision: 3,
        record_count: 3,
        status: "completed",
      });
      expect(s1.revision.revision).toBe(3);
      expect(s1.records).toHaveLength(3);
      const one = await listed(`/sessions/${SOURCE}/s1/revisions/1`);
      expect(one.records).toHaveLength(1);
      expect((await admin.get(`${ADMIN}/sessions/${SOURCE}/nope`)).status).toBe(404);
      expect((await admin.get(`${ADMIN}/sessions?limit=0`)).status).toBe(400);
    });

    it("a pinned revision is 409 revision_pinned on purge until it is unpinned", async () => {
      const pinned = await admin.post(`${ADMIN}/sessions/${SOURCE}/s1/revisions/1/pin`, {
        benchmark_id: "bench-1",
      });
      expect(pinned.status).toBe(201);
      const { pin } = (await pinned.json()) as { pin: { pin_id: string; content_sha256: string } };
      const revisions = await listed(`/sessions/${SOURCE}/s1/revisions`);
      expect(revisions.revisions.map((r: { revision: number }) => r.revision)).toEqual([1, 2, 3]);
      expect(revisions.revisions[0].pins).toEqual([
        expect.objectContaining({ pin_id: pin.pin_id, benchmark_id: "bench-1" }),
      ]);

      const refused = await admin.delete(`${ADMIN}/sessions/${SOURCE}/s1/revisions/1`);
      expect(refused.status).toBe(409);
      expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
        "revision_pinned",
      );
      expect(store.getRevision(SOURCE, "s1", 1)).not.toBeNull();

      // Another Project cannot unpin this Project's pin.
      expect(
        (await admin.delete(`/api/projects/${OTHER_PROJECT}/rsi/pins/${pin.pin_id}`)).status,
      ).toBe(404);
      expect((await admin.delete(`${ADMIN}/pins/${pin.pin_id}`)).status).toBe(204);
      expect((await admin.delete(`${ADMIN}/pins/${pin.pin_id}`)).status).toBe(404);
      expect((await admin.delete(`${ADMIN}/sessions/${SOURCE}/s1/revisions/1`)).status).toBe(204);
      expect(store.getRevision(SOURCE, "s1", 1)).toBeNull();
    });

    it("the latest revision is never purged, and a revision that is gone is 404", async () => {
      const latest = await admin.delete(`${ADMIN}/sessions/${SOURCE}/s1/revisions/3`);
      expect(latest.status).toBe(409);
      expect(((await latest.json()) as { error: { code: string } }).error.code).toBe(
        "revision_is_latest",
      );
      expect((await admin.delete(`${ADMIN}/sessions/${SOURCE}/s1/revisions/9`)).status).toBe(404);
    });

    it("does not lose a blob when a push names its content after the purge decided it was unreferenced", async () => {
      // Unique per attempt: vitest retries this file on win32/macOS, and a retry must start from a
      // fresh Session rather than the one the failed attempt already purged.
      const tag = randomUUID();
      const shared = [record(`shared-blob-${tag}`)];
      const raced = `raced-source-${tag}`;
      const second = `raced-second-${tag}`;
      const first = (await (await push(snapshotPush(shared, { session_id: raced }))).json()) as {
        content_sha256?: string;
      };
      expect(first.content_sha256).toBeDefined();
      const sharedSha = first.content_sha256!;
      expect(
        (await push(deltaPush(shared, [record("second")], 1, { session_id: raced, revision: 2 })))
          .status,
      ).toBe(200);

      // Hold the blob deletion after the purge has committed its "unreferenced" decision, so a
      // push of the same content can commit in between — the real race window.
      const originalDelete = RsiBlobStore.prototype.deleteBlob;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let reached!: () => void;
      const reachedDeletion = new Promise<void>((resolve) => {
        reached = resolve;
      });
      let paused = false;
      RsiBlobStore.prototype.deleteBlob = async function (this: RsiBlobStore, digest: string) {
        if (digest === sharedSha && !paused) {
          paused = true;
          reached();
          await gate;
        }
        return originalDelete.call(this, digest);
      };
      try {
        const deleting = admin.delete(`${ADMIN}/sessions/${SOURCE}/${raced}/revisions/1`);
        await reachedDeletion;
        const pushing = push(snapshotPush(shared, { session_id: second }));
        // Give the push time to reach its commit before the deletion resumes.
        await new Promise((resolve) => setTimeout(resolve, 200));
        release();
        expect((await deleting).status).toBe(204);
        expect((await pushing).status).toBe(200);
      } finally {
        RsiBlobStore.prototype.deleteBlob = originalDelete;
      }

      const read = await admin.get(`${ADMIN}/sessions/${SOURCE}/${second}`);
      expect(read.status).toBe(200);
      expect(((await read.json()) as { records: AmspRecord[] }).records).toEqual(shared);
      expect((await fs.stat(path.join(t.root, "rsi", "blobs", `${sharedSha}.json`))).isFile()).toBe(
        true,
      );
    });

    it("keeps a blob a revision still names when a deletion asks for it", async () => {
      const tag = randomUUID();
      const sessionId = `referenced-${tag}`;
      const pushed = await push(
        snapshotPush([record(`referenced-${tag}`)], { session_id: sessionId }),
      );
      expect(pushed.status).toBe(200);
      const { content_sha256: sha } = (await pushed.json()) as { content_sha256: string };
      const ingest = t.deps.tree.api<RsiIngest>("RsiModule", "RsiIngest");
      // The state a purge leaves behind when a push names the digest after its decision.
      await ingest.deleteUnreferencedBlobs([sha]);
      expect((await fs.stat(path.join(t.root, "rsi", "blobs", `${sha}.json`))).isFile()).toBe(true);
      expect((await admin.get(`${ADMIN}/sessions/${SOURCE}/${sessionId}`)).status).toBe(200);
    });

    it("a source with a pinned revision cannot be deleted; without one it goes with its Sessions", async () => {
      expect(
        (await admin.post(`${ADMIN}/sources`, { source_id: "doomed", harness_type: "custom" }))
          .status,
      ).toBe(201);
      const { secret } = await mint("doomed", { role: "ingest", name: "doomed" });
      const body = snapshotPush([record("doomed")], { session_id: "d1", source_id: "doomed" });
      expect((await push(body, { token: secret })).status).toBe(200);
      const pin = await admin.post(`${ADMIN}/sessions/doomed/d1/revisions/1/pin`, {
        benchmark_id: "b",
      });
      const { pin: held } = (await pin.json()) as { pin: { pin_id: string } };
      expect((await admin.delete(`${ADMIN}/sources/doomed`)).status).toBe(409);
      await admin.delete(`${ADMIN}/pins/${held.pin_id}`);
      expect((await admin.delete(`${ADMIN}/sources/doomed`)).status).toBe(204);
      expect(store.getSource("doomed")).toBeNull();
      expect(store.getSession("doomed", "d1")).toBeNull();
      expect((await push(body, { token: secret })).status).toBe(401);
    });

    it("deleting a Project drops its RSI sources, tokens, Sessions, revisions, pinned holds and unreferenced blobs", async () => {
      const doomedProject = "rsi_doomed_project";
      const doomedSource = "doomed-project-source";
      const doomedSession = "doomed-project-session";
      const doomedRoutes = `/api/projects/${doomedProject}/rsi`;

      expect(
        (await admin.post("/api/projects", { projectId: doomedProject, name: doomedProject }))
          .status,
      ).toBe(201);
      expect(
        (
          await admin.post(`${doomedRoutes}/sources`, {
            source_id: doomedSource,
            harness_type: "custom",
          })
        ).status,
      ).toBe(201);
      const minted = await admin.post(`${doomedRoutes}/sources/${doomedSource}/tokens`, {
        role: "ingest",
        name: "doomed-project-token",
      });
      expect(minted.status).toBe(201);
      const { secret } = (await minted.json()) as { secret: string };

      const uniqueBody = snapshotPush([record("unique-doomed-project-blob")], {
        source_id: doomedSource,
        session_id: doomedSession,
      });
      const pushed = await push(uniqueBody, { token: secret });
      expect(pushed.status).toBe(200);
      const { content_sha256: digest } = (await pushed.json()) as { content_sha256: string };
      const blobPath = path.join(t.root, "rsi", "blobs", `${digest}.json`);
      expect((await fs.stat(blobPath)).isFile()).toBe(true);

      const pinRes = await admin.post(
        `${doomedRoutes}/sessions/${doomedSource}/${doomedSession}/revisions/1/pin`,
        { benchmark_id: "doomed-project-bench" },
      );
      expect(pinRes.status).toBe(201);

      expect((await admin.delete(`/api/projects/${doomedProject}`)).status).toBe(204);

      expect(store.getSource(doomedSource)).toBeNull();
      expect(store.getSession(doomedSource, doomedSession)).toBeNull();
      expect(store.getRevision(doomedSource, doomedSession, 1)).toBeNull();
      expect(store.listPinsByBenchmark("doomed-project-bench")).toEqual([]);
      for (const table of [
        "rsi_sources",
        "rsi_tokens",
        "rsi_sessions",
        "rsi_revisions",
        "rsi_revision_pins",
      ]) {
        const row = t.deps.db
          .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE source_id = ?`)
          .get(doomedSource) as { n: number };
        expect(row.n, table).toBe(0);
      }
      await expect(fs.stat(blobPath)).rejects.toMatchObject({ code: "ENOENT" });
      const rejected = await push(uniqueBody, { token: secret });
      expect(rejected.status).toBe(401);
      expect(await envelopeOf(rejected)).toMatchObject({
        code: "unauthorized",
        phase: "push_traces",
      });
    });
  });

  describe("the in-process import", () => {
    const importBody = (records: AmspRecord[], over: Partial<Header> = {}) =>
      snapshotPush(records, { session_id: "imported", ...over });

    it("stores a pulled Session through the push's own merge, so a later push builds on it", async () => {
      const first = await admin.post(`${ADMIN}/sessions/import`, importBody([record("pulled")]));
      expect(first.status).toBe(200);
      expect(await first.json()).toMatchObject({ accepted: "stored", stored_revision: 1 });
      const again = await admin.post(`${ADMIN}/sessions/import`, importBody([record("pulled")]));
      expect(await again.json()).toMatchObject({ accepted: "duplicate" });

      const next = await push(
        deltaPush([record("pulled")], [record("pushed")], 1, {
          session_id: "imported",
          revision: 2,
        }),
      );
      expect(await next.json()).toMatchObject({ accepted: "stored", stored_revision: 2 });
      const read = (await (await admin.get(`${ADMIN}/sessions/${SOURCE}/imported`)).json()) as {
        records: AmspRecord[];
      };
      expect(read.records).toEqual([record("pulled"), record("pushed")]);
    });

    it("answers the merge's refusals in the platform's error body, and only for the Project's sources", async () => {
      const stale = await admin.post(`${ADMIN}/sessions/import`, importBody([record("pulled")]));
      expect(await stale.json()).toMatchObject({ accepted: "stale_ignored", stored_revision: 2 });
      const strict = await admin.post(
        `${ADMIN}/sessions/import`,
        snapshotPush([record("pulled")], { session_id: "imported" }, { strict: true }),
      );
      expect(strict.status).toBe(409);
      expect(((await strict.json()) as { error: { code: string } }).error.code).toBe(
        "snapshot_stale",
      );
      const foreign = await admin.post(
        `/api/projects/${OTHER_PROJECT}/rsi/sessions/import`,
        importBody([record("pulled")]),
      );
      expect(foreign.status).toBe(404);
      const unknown = await admin.post(
        `${ADMIN}/sessions/import`,
        snapshotPush([record("x")], { session_id: "x", source_id: "ghost" }),
      );
      expect(unknown.status).toBe(404);
    });
  });

  describe("the body caps", () => {
    const filler = (bytes: number): AmspRecord => record("x".repeat(bytes));

    it("sizes the in-process import for a whole Session, not the push envelope", () => {
      expect(rsiBodyLimitBytes("POST", `${ADMIN}/sessions/import`)).toBeGreaterThan(
        64 * 1024 * 1024,
      );
      expect(rsiBodyLimitBytes("POST", `${PREFIX}/traces/push`)).toBe(16 * 1024 * 1024);
      // A non-push endpoint keeps the attachment budget; a blanket push cap would fail here.
      expect(rsiBodyLimitBytes("POST", `${PREFIX}/traces/list`)).toBeNull();
    });

    it("a push near 16 MB lands under the lowest admin budget, and an ordinary write over that budget is the generic 413", async () => {
      expect(
        (await admin.put("/api/admin/settings", { attachmentMaxMb: 1, attachmentTotalMb: 1 }))
          .status,
      ).toBe(200);
      try {
        const cap = bodyLimitBytes(t.deps.serverSettingsRepo.getAttachmentLimitsMb());
        const ordinary = await admin.post(`${ADMIN}/sources`, {
          source_id: "pad",
          note: "x".repeat(cap + 1024),
        });
        expect(ordinary.status).toBe(413);
        expect(await ordinary.json()).not.toHaveProperty("error.phase");
        // Non-push RSI endpoints keep the smaller attachment cap rather than the 20 MB push cap.
        const smallRsi = await t.app.request(`${PREFIX}/traces/list`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ pad: "x".repeat(cap + 1024) }),
        });
        expect(smallRsi.status).toBe(413);
        expect(await envelopeOf(smallRsi)).toMatchObject({
          code: "payload_too_large",
          phase: "pull_traces",
          retryable: false,
        });
        const res = await push(snapshotPush([filler(15 * 1024 * 1024)], { session_id: "big" }));
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ accepted: "stored" });
        const imported = await admin.post(
          `${ADMIN}/sessions/import`,
          snapshotPush([filler(15 * 1024 * 1024)], { session_id: "big-import" }),
        );
        expect(imported.status).toBe(200);
        expect(await imported.json()).toMatchObject({ accepted: "stored" });
      } finally {
        await admin.put("/api/admin/settings", { attachmentTotalMb: 120, attachmentMaxMb: 100 });
      }
    });

    it("a push over 16 MB is 413 payload_too_large in the protocol's body", async () => {
      const res = await push(null, { raw: JSON.stringify({ pad: "x".repeat(17 * 1024 * 1024) }) });
      expect(res.status).toBe(413);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
      expect(await envelopeOf(res)).toMatchObject({
        code: "payload_too_large",
        phase: "push_traces",
        retryable: false,
      });
    });

    it("a Session above 50,000 records (snapshot or delta) is 413 payload_too_large and stores nothing", async () => {
      const records = Array.from({ length: 50_001 }, () => ({}) as AmspRecord);
      const res = await push(snapshotPush(records, { session_id: "many" }));
      expect(res.status).toBe(413);
      expect(await envelopeOf(res)).toMatchObject({ code: "payload_too_large" });
      expect(store.getSession(SOURCE, "many")).toBeNull();

      const maxBase = Array.from({ length: 50_000 }, () => ({}) as AmspRecord);
      const seeded = await push(snapshotPush(maxBase, { session_id: "many-delta" }));
      expect(seeded.status).toBe(200);
      const overflowDelta = await push(
        deltaPush(maxBase, [{} as AmspRecord], 1, { session_id: "many-delta", revision: 2 }),
      );
      expect(overflowDelta.status).toBe(413);
      expect(await envelopeOf(overflowDelta)).toMatchObject({
        code: "payload_too_large",
        phase: "push_traces",
      });
      expect(store.getSession(SOURCE, "many-delta")).toMatchObject({
        storedRevision: 1,
        recordCount: 50_000,
      });
    });
  });

  describe("who may use the Project routes", () => {
    it("a member reads but does not mint, register or purge; an outsider is turned away; local API token is refused on owner writes", async () => {
      const member = apiClient(t.app, (await provisionUser(t.app, "rsi_member")).cookie);
      const outsider = apiClient(t.app, (await provisionUser(t.app, "rsi_outsider")).cookie);
      expect(
        (await admin.post(`/api/projects/${PROJECT}/members`, { userId: "rsi_member" })).status,
      ).toBe(201);

      expect((await member.get(`${ADMIN}/sources`)).status).toBe(200);
      expect((await member.get(`${ADMIN}/sessions`)).status).toBe(200);
      expect((await member.get(`${ADMIN}/sources/${SOURCE}/tokens`)).status).toBe(200);
      // Importing a pulled Session is a member write; carrying a connection summary is not,
      // because that rewrites the registration POST /sources keeps to the owner.
      expect(
        (
          await member.post(
            `${ADMIN}/sessions/import`,
            snapshotPush([record("member")], { session_id: "member-import" }),
          )
        ).status,
      ).toBe(200);
      const connectionEscalation = await member.post(`${ADMIN}/sessions/import`, {
        ...snapshotPush([record("member-2")], { session_id: "member-import-2" }),
        connection: {},
      });
      expect(connectionEscalation.status).toBe(403);
      expect(((await connectionEscalation.json()) as { error: { code: string } }).error.code).toBe(
        "owner_required",
      );
      for (const res of [
        await member.post(`${ADMIN}/sources/${SOURCE}/tokens`, {
          role: "ingest",
          name: "member",
        }),
        await member.post(`${ADMIN}/sources`, { source_id: "m1", harness_type: "custom" }),
        await member.delete(`${ADMIN}/sources/${SOURCE}`),
        await member.delete(`${ADMIN}/sources/${SOURCE}/tokens/${ingestId}`),
        await member.delete(`${ADMIN}/sessions/${SOURCE}/s1/revisions/2`),
      ]) {
        expect(res.status).toBe(403);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
          "owner_required",
        );
      }
      expect(store.getSource(SOURCE)).not.toBeNull();
      expect(store.getRevision(SOURCE, "s1", 2)).not.toBeNull();

      // The local API token (what Session subprocesses hold) is refused by requireHuman on owner writes.
      const apiTokenHeaders = {
        authorization: `Bearer ${t.deps.authService.localApiToken()}`,
        "content-type": "application/json",
      };
      for (const res of [
        await t.app.request(`${ADMIN}/sources`, {
          method: "POST",
          headers: apiTokenHeaders,
          body: JSON.stringify({ source_id: "from-cli", harness_type: "custom" }),
        }),
        await t.app.request(`${ADMIN}/sources/${SOURCE}/tokens`, {
          method: "POST",
          headers: apiTokenHeaders,
          body: JSON.stringify({ role: "ingest", name: "from-cli" }),
        }),
        await t.app.request(`${ADMIN}/sources/${SOURCE}`, {
          method: "DELETE",
          headers: apiTokenHeaders,
        }),
        await t.app.request(`${ADMIN}/sources/${SOURCE}/tokens/${ingestId}`, {
          method: "DELETE",
          headers: apiTokenHeaders,
        }),
      ]) {
        expect(res.status).toBe(403);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
          "human_required",
        );
      }
      expect(store.getSource("from-cli")).toBeNull();
      expect(store.getSource(SOURCE)).not.toBeNull();

      for (const res of [
        await outsider.get(`${ADMIN}/sources`),
        await outsider.get(`${ADMIN}/sessions`),
        await outsider.post(`${ADMIN}/sources/${SOURCE}/tokens`, { role: "ingest", name: "x" }),
      ]) {
        expect(res.status).toBe(404);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
          "project_not_found",
        );
      }
      const unauth = await t.app.request(`${ADMIN}/sources`);
      expect(unauth.status).toBe(401);
      expect(((await unauth.json()) as { error: { code: string } }).error.code).toBe(
        "unauthorized",
      );
    });

    it("another Project's route never reaches this Project's source", async () => {
      const other = `/api/projects/${OTHER_PROJECT}/rsi`;
      expect((await admin.get(`${other}/sources/${SOURCE}/tokens`)).status).toBe(404);
      expect((await admin.get(`${other}/sessions/${SOURCE}/s1`)).status).toBe(404);
      expect((await admin.delete(`${other}/sources/${SOURCE}`)).status).toBe(404);
      expect(store.getSource(SOURCE)).not.toBeNull();
    });
  });
});
