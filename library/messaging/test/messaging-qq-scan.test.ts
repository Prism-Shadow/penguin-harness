/**
 * QQ scan-to-connect: the three-call bind protocol, the AES-GCM framing that carries the App
 * Secret out of it, the in-memory task table, and the routes. Throughout, the AES key never
 * leaves the server: every route case checks the whole response body for it.
 *
 * - `bot_encrypt_secret` round-trips the platform's framing (a 12-byte IV in front, a 16-byte
 *   tag at the end) and fails loudly on a wrong key, a tampered or a truncated payload — the
 *   round-trip is the only thing that can prove the layout, since a wrong offset yields an
 *   authentication failure rather than a wrong-looking string.
 * - The QR page URL encodes both of its values.
 * - The transport reads the `{retcode, msg, data}` envelope (a non-zero retcode throws),
 *   normalizes the completed payload (the App ID arrives as a number), and maps the status
 *   enum, reading an unknown value as still pending.
 * - The service keeps the key to itself and consumes a task on the poll that resolves it;
 *   refuses another Session's task and an id it never issued; expires a task by its own clock
 *   and by the platform's answer; hands one of two concurrent polls the result; puts a task
 *   back when the request failed; bounds tasks per Session; sweeps abandoned tasks; forgets
 *   the key on cancel.
 * - The routes start a scan with a task, a URL and an interval (never the key); a completed
 *   poll saves the binding with the App ID as the account and no secret in the answer, and it
 *   is editable like a typed one; a platform failure is a 502; a cancelled task, or one of
 *   another Session, cannot be polled; every route is owner-only; a scan is refused while the
 *   connection is enabled, and one completing onto a connection enabled meanwhile runs the
 *   account guard.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCipheriv, randomBytes } from "node:crypto";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import {
  QQ_SCAN_TASK_TTL_MS,
  QQScanService,
  createQQScanTransport,
  decryptQQBotSecret,
  newQQScanKey,
  qqScanQrUrl,
} from "../src/qq-scan.js";
import type { QQBindPollResult, QQScanTransport } from "../src/qq-scan.js";
import { sessionMessagingRoutes } from "../src/routes.js";
import { stubFetch } from "./helpers.js";
import {
  errorCode,
  makeStores,
  seedUser,
  sessionRow,
  stubBridge,
  testClient,
  TestIdentities,
} from "./routes-helpers.js";
import type { TestUser } from "./routes-helpers.js";

const SID = "session-2026-08-27-11-00-00-q9100001";
const SID2 = "session-2026-08-27-11-00-01-q9100002";
const SCAN = (sid: string) => `/api/sessions/${sid}/messaging/qq/scan`;
const PROJECT = "birder-default_project";
const APP_ID = "102000042";
const APP_SECRET = "scanned-app-secret-XYZ";

/**
 * Encrypts a secret the way the platform does: AES-256-GCM under the task's key, with the
 * IV prepended and the tag appended, base64. This is the mirror image of the module under
 * test, written against node's crypto rather than against it.
 */
function encryptLikeQQ(keyBase64: string, plaintext: string): string {
  const key = Buffer.from(keyBase64, "base64");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([iv, body, cipher.getAuthTag()]).toString("base64");
}

/** Fake bind-task transport: hands out task ids and replays whatever the test queued. */
class FakeScanTransport implements QQScanTransport {
  /** The key each task was created under, so a test can encrypt exactly as the platform would. */
  readonly keys = new Map<string, string>();
  /** What the next poll of a task returns; a task with nothing queued reads as pending. */
  readonly results = new Map<string, QQBindPollResult>();
  createCalls = 0;
  pollCalls = 0;
  /** Non-null makes createBindTask throw with this message. */
  failCreate: string | null = null;
  /** Held open for this long, so a test can have two polls of one task in flight at once. */
  pollDelayMs = 0;
  private next = 1;

  async createBindTask(key: string): Promise<string> {
    this.createCalls++;
    if (this.failCreate !== null) throw new Error(this.failCreate);
    const taskId = `task-${this.next++}`;
    this.keys.set(taskId, key);
    return taskId;
  }

  async pollBindResult(taskId: string): Promise<QQBindPollResult> {
    this.pollCalls++;
    if (this.pollDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.pollDelayMs));
    }
    return this.results.get(taskId) ?? { status: "pending", bots: [] };
  }

  /** Arms a task to report a completed scan carrying a properly encrypted secret. */
  complete(taskId: string, appId = APP_ID, secret = APP_SECRET): void {
    const key = this.keys.get(taskId);
    if (key === undefined) throw new Error(`no fake task ${taskId}`);
    this.results.set(taskId, {
      status: "completed",
      bots: [{ appId, encryptedSecret: encryptLikeQQ(key, secret), userOpenid: "user_open_x" }],
    });
  }

  lastTaskId(): string {
    const id = [...this.keys.keys()].at(-1);
    if (id === undefined) throw new Error("no fake task was created");
    return id;
  }
}

describe("decryptQQBotSecret", () => {
  it("round-trips the platform's framing: IV in front, tag at the end", () => {
    const key = newQQScanKey();
    expect(Buffer.from(key, "base64")).toHaveLength(32);
    expect(decryptQQBotSecret(key, encryptLikeQQ(key, APP_SECRET))).toBe(APP_SECRET);
    // A secret with multi-byte characters must survive as utf8, not as latin1.
    const unicode = "密钥-secret-✓";
    expect(decryptQQBotSecret(key, encryptLikeQQ(key, unicode))).toBe(unicode);
  });

  it("fails loudly on a wrong key, a tampered payload, or a truncated one", () => {
    const key = newQQScanKey();
    const payload = encryptLikeQQ(key, APP_SECRET);
    // GCM authenticates, so a wrong key cannot yield plausible-looking garbage — which is
    // what makes storing the result safe without a second check.
    expect(() => decryptQQBotSecret(newQQScanKey(), payload)).toThrow(/could not be decrypted/);

    const bytes = Buffer.from(payload, "base64");
    bytes[20] = (bytes[20]! + 1) % 256;
    expect(() => decryptQQBotSecret(key, bytes.toString("base64"))).toThrow(
      /could not be decrypted/,
    );

    // Shorter than IV + tag: rejected before crypto is asked anything.
    expect(() => decryptQQBotSecret(key, Buffer.alloc(20).toString("base64"))).toThrow(/too short/);
    // A key that is not 32 bytes is a programming error, not a crypto failure.
    expect(() => decryptQQBotSecret(Buffer.alloc(16).toString("base64"), payload)).toThrow(
      /32-byte AES key/,
    );
  });
});

describe("qqScanQrUrl", () => {
  it("builds the page URL the QQ app opens, with both values encoded", () => {
    expect(qqScanQrUrl("task/1 2")).toBe(
      "https://q.qq.com/qqbot/openclaw/connect.html?task_id=task%2F1%202&source=&_wv=2",
    );
    expect(qqScanQrUrl("t", "a b")).toContain("source=a%20b");
  });
});

describe("createQQScanTransport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the {retcode, msg, data} envelope and turns a non-zero retcode into a throw", async () => {
    const { calls } = stubFetch((call) =>
      call.url.endsWith("/lite/create_bind_task")
        ? new Response(JSON.stringify({ retcode: 0, data: { task_id: "T1" } }))
        : new Response(JSON.stringify({ retcode: 42, msg: "task not found" })),
    );

    const transport = createQQScanTransport();
    expect(await transport.createBindTask("KEY")).toBe("T1");
    expect(calls[0]!.url).toBe("https://q.qq.com/lite/create_bind_task");
    expect(JSON.parse(calls[0]!.body)).toEqual({ key: "KEY" });

    await expect(transport.pollBindResult("T1")).rejects.toThrow(/task not found \(retcode 42\)/);
    expect(JSON.parse(calls[1]!.body)).toEqual({ task_id: "T1" });
  });

  it("normalizes the completed payload, which arrives as a bare object", async () => {
    stubFetch(
      () =>
        new Response(
          JSON.stringify({
            retcode: 0,
            data: {
              status: 2,
              bot_appid: 102000042,
              bot_encrypt_secret: "AAAA",
              user_openid: "u1",
            },
          }),
        ),
    );
    const res = await createQQScanTransport().pollBindResult("T1");
    expect(res.status).toBe("completed");
    // The App ID arrives as a NUMBER on the wire and is stored as text everywhere else.
    expect(res.bots).toEqual([{ appId: "102000042", encryptedSecret: "AAAA", userOpenid: "u1" }]);
  });

  it("maps the status enum, treating an unknown value as still pending", async () => {
    for (const [wire, expected] of [
      [0, "none"],
      [1, "pending"],
      [2, "completed"],
      [3, "expired"],
      [99, "pending"],
    ] as const) {
      stubFetch(() => new Response(JSON.stringify({ retcode: 0, data: { status: wire } })));
      expect((await createQQScanTransport().pollBindResult("T")).status).toBe(expected);
    }
  });
});

describe("QQScanService", () => {
  it("keeps the key to itself and consumes the task on the poll that resolves it", async () => {
    const transport = new FakeScanTransport();
    const service = new QQScanService(transport);
    const started = await service.start(SID);
    expect(started.qrUrl).toContain(encodeURIComponent(started.taskId));
    // The key exists and is 32 bytes — and is not in anything the caller was handed.
    const key = transport.keys.get(started.taskId)!;
    expect(Buffer.from(key, "base64")).toHaveLength(32);
    expect(JSON.stringify(started)).not.toContain(key);

    expect(await service.poll(SID, started.taskId)).toEqual({ status: "pending" });
    transport.complete(started.taskId);
    expect(await service.poll(SID, started.taskId)).toEqual({
      status: "completed",
      credential: { accountId: APP_ID, config: { appId: APP_ID, appSecret: APP_SECRET } },
    });
    // Consumed: a replayed poll must not re-authorize anything.
    expect(await service.poll(SID, started.taskId)).toBeNull();
  });

  it("refuses a task another Session started, and an id it never issued", async () => {
    const service = new QQScanService(new FakeScanTransport());
    const started = await service.start(SID);
    expect(await service.poll(SID2, started.taskId)).toBeNull();
    expect(await service.poll(SID, "made-up")).toBeNull();
  });

  it("expires a task by its own clock as well as by the platform's answer", async () => {
    let now = 1_000_000;
    const transport = new FakeScanTransport();
    const service = new QQScanService(transport, { now: () => now });
    const stale = await service.start(SID);
    now += 11 * 60_000;
    expect(await service.poll(SID, stale.taskId)).toEqual({ status: "expired" });
    // Expired locally means gone, without a request to the platform.
    expect(transport.pollCalls).toBe(0);
    expect(await service.poll(SID, stale.taskId)).toBeNull();

    const live = await service.start(SID);
    transport.results.set(live.taskId, { status: "expired", bots: [] });
    expect(await service.poll(SID, live.taskId)).toEqual({ status: "expired" });
    expect(await service.poll(SID, live.taskId)).toBeNull();
  });

  it("hands one of two concurrent polls the result and the other nothing", async () => {
    const transport = new FakeScanTransport();
    const service = new QQScanService(transport);
    const started = await service.start(SID);
    transport.complete(started.taskId);
    // The client polls on a fixed interval that fires whether or not the previous request
    // came back, so a slow platform leaves several polls of one task overlapping. Exactly
    // one of them may decrypt the secret and bind; the rest read as unknown.
    transport.pollDelayMs = 30;
    const [a, b] = await Promise.all([
      service.poll(SID, started.taskId),
      service.poll(SID, started.taskId),
    ]);
    expect([a, b].filter((r) => r?.status === "completed")).toHaveLength(1);
    expect([a, b].filter((r) => r === null)).toHaveLength(1);
    // And the loser did not cost a request either.
    expect(transport.pollCalls).toBe(1);
  });

  it("puts a task back when the platform request itself failed", async () => {
    const transport = new FakeScanTransport();
    const service = new QQScanService(transport);
    const started = await service.start(SID);
    transport.results.set(started.taskId, { status: "pending", bots: [] });
    // A failed request resolved nothing, so the code on screen stays pollable — which is
    // what lets the panel ride out a transient platform error.
    const boom = new Error("bad gateway");
    transport.pollBindResult = async () => {
      throw boom;
    };
    await expect(service.poll(SID, started.taskId)).rejects.toThrow(boom);
    transport.pollBindResult = async () => ({ status: "pending", bots: [] });
    expect(await service.poll(SID, started.taskId)).toEqual({ status: "pending" });
  });

  it("bounds tasks per Session, so one caller cannot evict another's code", async () => {
    const transport = new FakeScanTransport();
    const service = new QQScanService(transport);
    const victim = await service.start(SID);
    // A caller in a loop on its own Session. Whatever the ceiling is, it is reached here.
    const attacker: string[] = [];
    for (let i = 0; i < 40; i += 1) attacker.push((await service.start(SID2)).taskId);

    // The eviction stayed inside the attacker's own tasks: its oldest is gone, its newest
    // is not, and the other Session's single code is untouched.
    expect(await service.poll(SID2, attacker[0]!)).toBeNull();
    expect(await service.poll(SID2, attacker.at(-1)!)).toEqual({ status: "pending" });
    expect(await service.poll(SID, victim.taskId)).toEqual({ status: "pending" });
  });

  it("sweeps a task nobody came back for without waiting for the next scan", async () => {
    vi.useFakeTimers();
    try {
      let now = 1_000_000;
      const service = new QQScanService(new FakeScanTransport(), { now: () => now });
      const abandoned = await service.start(SID);
      now += QQ_SCAN_TASK_TTL_MS + 1;
      await vi.advanceTimersByTimeAsync(QQ_SCAN_TASK_TTL_MS + 1);
      // Gone, not merely lapsed: a task still in the table answers "expired" when polled,
      // and only one the sweep already dropped reads as unknown. Nothing else ran — no
      // second scan, no other poll — which is the whole point of the timer.
      expect(await service.poll(SID, abandoned.taskId)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancelling forgets the key immediately rather than waiting for the sweep", async () => {
    const service = new QQScanService(new FakeScanTransport());
    const started = await service.start(SID);
    // Another Session's cancel is not this task's business.
    service.cancel(SID2, started.taskId);
    expect(await service.poll(SID, started.taskId)).toEqual({ status: "pending" });
    service.cancel(SID, started.taskId);
    expect(await service.poll(SID, started.taskId)).toBeNull();

    const second = await service.start(SID);
    service.cancelSession(SID);
    expect(await service.poll(SID, second.taskId)).toBeNull();
  });
});

describe("qq scan routes", () => {
  let api: ReturnType<typeof testClient>;
  let transport: FakeScanTransport;
  let db: ReturnType<typeof makeStores>["db"];
  let messagingRepo: ReturnType<typeof makeStores>["messagingRepo"];
  let sessionsRepo: ReturnType<typeof makeStores>["sessionsRepo"];
  let insertSession: ReturnType<typeof makeStores>["insertSession"];
  let membersRepo: ReturnType<typeof makeStores>["members"];

  /**
   * The messaging session router as the module mounts it, with QQ's real flow and a fake
   * platform. Returns the mounted app; the repos ride the suite's fields, the identity the
   * caller passes is the Project's owner.
   */
  function mountApp(owner: TestUser): Hono<AppEnv> {
    const stores = makeStores();
    db = stores.db;
    messagingRepo = stores.messagingRepo;
    sessionsRepo = stores.sessionsRepo;
    insertSession = stores.insertSession;
    membersRepo = stores.members;
    seedUser(db, owner.userId);
    stores.projects.insert({
      projectId: PROJECT,
      ownerUserId: owner.userId,
      createdAt: new Date().toISOString(),
    });
    stores.insertSession(SID, { projectId: PROJECT });
    const identities = new TestIdentities();
    const app = new Hono<AppEnv>();
    app.onError(handleError);
    app.use("*", identities.middleware());
    app.route(
      "/api/sessions",
      sessionMessagingRoutes({
        messaging: stubBridge(),
        messagingRepo,
        access: stores.access,
        scopeNodes: stores.scopeNodes,
        sessionsRepo,
        scanFlows: [{ channel: "qq", accountIdField: "appId", flow: new QQScanService(transport) }],
      }),
    );
    return app;
  }

  beforeEach(() => {
    transport = new FakeScanTransport();
  });

  it("starts a scan and hands the browser a task, a URL and a poll interval — never the key", async () => {
    const identities = new TestIdentities();
    const app = mountApp(identities.add("birder"));
    api = testClient(app, { userId: "birder", isAdmin: false });

    const res = await api.post(SCAN(SID), {});
    expect(res.status).toBe(200);
    const body = (await res.json()) as { taskId: string; qrUrl: string; pollMs: number };
    expect(body.taskId).toBe(transport.lastTaskId());
    expect(body.qrUrl).toContain("https://q.qq.com/qqbot/openclaw/connect.html?task_id=");
    expect(body.pollMs).toBeGreaterThan(0);
    // The AES key decrypts the App Secret: nothing in this response may carry it.
    expect(JSON.stringify(body)).not.toContain(transport.keys.get(body.taskId)!);
  });

  it("a completed poll saves the binding with the App ID as the account, and returns no secret", async () => {
    const identities = new TestIdentities();
    const app = mountApp(identities.add("birder"));
    api = testClient(app, { userId: "birder", isAdmin: false });

    const start = (await (await api.post(SCAN(SID), {})).json()) as { taskId: string };
    const pending = (await (
      await api.post(`${SCAN(SID)}/poll`, { taskId: start.taskId })
    ).json()) as {
      status: string;
    };
    expect(pending).toEqual({ status: "pending" });

    transport.complete(start.taskId);
    const res = await api.post(`${SCAN(SID)}/poll`, { taskId: start.taskId });
    expect(res.status).toBe(200);
    const done = (await res.json()) as {
      status: string;
      appId: string;
      binding?: { appSecretMasked?: string };
    };
    expect(done.status).toBe("completed");
    expect(done.appId).toBe(APP_ID);
    expect(done.binding?.appSecretMasked).toBe("scan…-XYZ");
    // The plaintext went to storage without passing back through the browser.
    expect(JSON.stringify(done)).not.toContain(APP_SECRET);
    const stored = messagingRepo.find(SID, "qq")!;
    expect(stored.accountId).toBe(APP_ID);
    expect(stored.config.appSecret).toBe(APP_SECRET);
    // Saving is all it does: enabling stays the separate, exclusive act.
    expect(stored.enabled).toBe(false);

    // The task is spent — a replay is a 404, not a second bind.
    const replay = await api.post(`${SCAN(SID)}/poll`, { taskId: start.taskId });
    expect(replay.status).toBe(404);
    expect(((await replay.json()) as { error: { code: string } }).error.code).toBe(
      "qq_scan_task_unknown",
    );
  });

  it("a scanned binding is editable afterwards exactly like a typed one", async () => {
    const identities = new TestIdentities();
    const app = mountApp(identities.add("birder"));
    api = testClient(app, { userId: "birder", isAdmin: false });

    const start = (await (await api.post(SCAN(SID), {})).json()) as { taskId: string };
    transport.complete(start.taskId);
    await api.post(`${SCAN(SID)}/poll`, { taskId: start.taskId });
    // The delivery flag rides a normal PUT with the secret left blank, which keeps it.
    const put = await api.put(`/api/sessions/${SID}/messaging/qq`, {
      appId: APP_ID,
      linePerMessage: true,
    });
    expect(put.status).toBe(200);
    expect(
      ((await put.json()) as { binding?: { linePerMessage?: boolean } }).binding?.linePerMessage,
    ).toBe(true);
    expect(messagingRepo.find(SID, "qq")?.config.appSecret).toBe(APP_SECRET);
  });

  it("surfaces a platform failure as a 502 rather than as a broken flow", async () => {
    const identities = new TestIdentities();
    const app = mountApp(identities.add("birder"));
    api = testClient(app, { userId: "birder", isAdmin: false });

    transport.failCreate = "service temporarily unavailable";
    const res = await api.post(SCAN(SID), {});
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("qq_scan_failed");
    expect(body.error.message).toContain("service temporarily unavailable");
  });

  it("cancelling drops the task, and a task is not pollable through another Session", async () => {
    const identities = new TestIdentities();
    const app = mountApp(identities.add("birder"));
    api = testClient(app, { userId: "birder", isAdmin: false });

    const start = (await (await api.post(SCAN(SID), {})).json()) as { taskId: string };
    expect((await api.post(`${SCAN(SID)}/cancel`, { taskId: start.taskId })).status).toBe(204);
    expect((await api.post(`${SCAN(SID)}/poll`, { taskId: start.taskId })).status).toBe(404);

    // The task id is not the authorization, and it is not a bearer handle either: the same
    // owner polling their OWN second Session with it gets nothing.
    insertSession(SID2, { projectId: PROJECT });
    const mine = (await (await api.post(SCAN(SID), {})).json()) as { taskId: string };
    const crossed = await api.post(`${SCAN(SID2)}/poll`, { taskId: mine.taskId });
    expect(crossed.status).toBe(404);
    // ...and it is still the first Session's to resolve.
    expect((await api.post(`${SCAN(SID)}/poll`, { taskId: mine.taskId })).status).toBe(200);
  });

  it("every scan route is owner-only: a Project member is refused, an outsider sees nothing", async () => {
    const identities = new TestIdentities();
    const owner = identities.add("birder");
    const member = identities.add("guest");
    const outsider = identities.add("stranger");
    const app = mountApp(owner);
    api = testClient(app, owner);

    const start = (await (await api.post(SCAN(SID), {})).json()) as { taskId: string };

    // A Project member who is not its owner may read bindings and run the probes, but the
    // scan ends in a stored credential, so it sits on the owner-only side like PUT does.
    seedUser(db, member.userId);
    membersRepo.insert({
      projectId: PROJECT,
      userId: member.userId,
      createdAt: new Date().toISOString(),
    });
    const memberApi = testClient(app, member);
    for (const res of [
      await memberApi.post(SCAN(SID), {}),
      await memberApi.post(`${SCAN(SID)}/poll`, { taskId: start.taskId }),
      await memberApi.post(`${SCAN(SID)}/cancel`, { taskId: start.taskId }),
    ]) {
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("owner_required");
    }

    // A user with no access at all: 404, without leaking that the Session exists.
    const outsiderApi = testClient(app, outsider);
    expect((await outsiderApi.post(SCAN(SID), {})).status).toBe(404);
  });

  it("refuses to start a scan while this Session's QQ connection is enabled", async () => {
    const identities = new TestIdentities();
    const app = mountApp(identities.add("birder"));
    api = testClient(app, { userId: "birder", isAdmin: false });

    // Enabled straight in the repo: flipping it through the route would stand up a live
    // connector, and what is under test is the scan route's own refusal.
    messagingRepo.upsert({
      sessionId: SID,
      channel: "qq",
      accountId: "102000777",
      config: { appId: "102000777", appSecret: "typed-secret" },
    });
    messagingRepo.setEnabled(SID, "qq", true);

    const res = await api.post(SCAN(SID), {});
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "messaging_disable_before_scan",
    );
    // Refused before the platform was asked for anything.
    expect(transport.createCalls).toBe(0);
  });

  it("a scan completing onto a connection enabled meanwhile runs the account guard", async () => {
    const identities = new TestIdentities();
    const app = mountApp(identities.add("birder"));
    api = testClient(app, { userId: "birder", isAdmin: false });

    const start = (await (await api.post(SCAN(SID), {})).json()) as { taskId: string };

    // Another Session holds the very account this scan is about to land on...
    insertSession(SID2, { projectId: PROJECT });
    messagingRepo.upsert({
      sessionId: SID2,
      channel: "qq",
      accountId: APP_ID,
      config: { appId: APP_ID, appSecret: "held-elsewhere" },
    });
    messagingRepo.setEnabled(SID2, "qq", true);
    // ...and this Session's own connection was switched on while the user was scanning,
    // which is the only way past the refusal on start.
    messagingRepo.upsert({
      sessionId: SID,
      channel: "qq",
      accountId: "102000888",
      config: { appId: "102000888", appSecret: "typed-secret" },
    });
    messagingRepo.setEnabled(SID, "qq", true);

    transport.complete(start.taskId);
    const res = await api.post(`${SCAN(SID)}/poll`, { taskId: start.taskId });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "account_enabled_elsewhere",
    );
    // Nothing was stored: the live connector still points where it did.
    expect(messagingRepo.find(SID, "qq")?.accountId).toBe("102000888");
  });
});
