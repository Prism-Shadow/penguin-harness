/**
 * WeChat scan-to-connect — the only way this channel is ever bound, so these cases cover more
 * than QQ's equivalent: there is no typed fallback behind them. Three layers, each faked at a
 * different depth on purpose: the protocol runs the real transport against the suite's fetch
 * fake (the request shape and status vocabulary are what a seam fake would stop testing); the
 * service and the routes run over a fake transport, the service being a state machine no wire
 * can express. The one invariant spanning all three: the platform's poll handle, which is what
 * collects a bot token, never reaches the browser.
 *
 * - The protocol asks for a code under the bot type offering no local tokens; maps every
 *   status the platform reports onto one the browser can render (an unknown one reads as
 *   pending); puts the pairing code on the status query; reads a confirmed scan's credentials
 *   and assigned host (the entry host when none is named); refuses a confirmation without
 *   credentials; reads a long poll that closed silently as pending.
 * - The service hands out a handle of its own; answers an overlapping poll `pending`; holds a
 *   pairing code for the next poll and stops resending it once accepted; refuses a code for
 *   another Session's task; follows an IDC redirect silently; spends the task on a completed
 *   scan and on every other end the platform declares, but keeps it pollable when the request
 *   failed; keeps Sessions' tasks apart, evicting only the caller's own oldest at its ceiling;
 *   sweeps abandoned tasks and forgets a Session's tasks wholesale.
 * - The routes hand the browser a task, a URL and an interval, never the handle; a completed
 *   poll saves the binding with the bot id as the account and no token in the answer; a
 *   pairing code is reported and taken (404 for a task that is gone); a scan is refused while
 *   the connection is live; a platform failure is a 502; an abandoned scan can be cancelled;
 *   every route is owner-only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import { WECHAT_API_BASE } from "../src/wechat-api.js";
import type { WeChatScanPollResult, WeChatScanTransport } from "../src/wechat-scan.js";
import {
  WECHAT_SCAN_TASK_TTL_MS,
  WeChatScanService,
  createWeChatScanTransport,
} from "../src/wechat-scan.js";
import { sessionMessagingRoutes } from "../src/routes.js";
import { jsonResponse, stubFetch } from "./helpers.js";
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

const SID = "session-2026-08-28-10-00-00-w9000001";
const SID2 = "session-2026-08-28-10-00-01-w9000002";
const PROJECT = "birder-default_project";
const SCAN = (sid: string) => `/api/sessions/${sid}/messaging/wechat/scan`;

const BOT_ID = "bot_9001";
const BOT_TOKEN = "scan-issued-token-XYZ";
const SCANNER = "ilink_user_aaa";
/** The platform's poll handle. It turns into a bot token, so no response may carry it. */
const QRCODE = "qrcode-handle-SECRET";

// ---------------------------------------------------------------------------
// The protocol, against a stubbed fetch
// ---------------------------------------------------------------------------

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the WeChat scan protocol", () => {
  it("asks for a code under the bot type and offers no local tokens", async () => {
    let sentBody = "";
    const { calls } = stubFetch((call) => {
      sentBody = call.body;
      return jsonResponse({ qrcode: QRCODE, qrcode_img_content: "https://weixin.qq.com/q/abc" });
    });
    const res = await createWeChatScanTransport().createQrCode();
    expect(calls[0]!.url).toBe(`${WECHAT_API_BASE}/ilink/bot/get_bot_qrcode?bot_type=3`);
    // Offering the tokens this server already holds would hand one binding's credential
    // to another binding's flow.
    expect(JSON.parse(sentBody)).toEqual({ local_token_list: [] });
    // The handle and the URL are different things: the URL goes into the QR, the handle
    // collects the token.
    expect(res.qrcode).toBe(QRCODE);
    expect(res.qrUrl).toBe("https://weixin.qq.com/q/abc");
  });

  it("maps every status the platform reports onto one the browser can render", async () => {
    const cases: Array<[string, WeChatScanPollResult["status"]]> = [
      ["wait", "pending"],
      ["scaned", "scanned"],
      ["scaned_but_redirect", "scanned"],
      ["need_verifycode", "need_verify_code"],
      ["verify_code_blocked", "blocked"],
      ["expired", "expired"],
      ["binded_redirect", "already_bound"],
      // A state this build has not heard of is not a reason to take a live code down.
      ["something_new_from_tencent", "pending"],
    ];
    for (const [wire, expected] of cases) {
      stubFetch(() => jsonResponse({ status: wire }));
      const res = await createWeChatScanTransport().pollQrStatus({
        baseUrl: WECHAT_API_BASE,
        qrcode: QRCODE,
      });
      expect(res.status).toBe(expected);
    }
  });

  it("puts the pairing code on the status query, which is where the platform takes it", async () => {
    const { calls } = stubFetch(() => jsonResponse({ status: "scaned" }));
    await createWeChatScanTransport().pollQrStatus({
      baseUrl: WECHAT_API_BASE,
      qrcode: QRCODE,
      verifyCode: "8421",
    });
    expect(calls[0]!.url).toContain("verify_code=8421");
    expect(calls[0]!.url).toContain(`qrcode=${encodeURIComponent(QRCODE)}`);
  });

  it("reads a confirmed scan's credentials, and the API host it assigned", async () => {
    stubFetch(() =>
      jsonResponse({
        status: "confirmed",
        bot_token: BOT_TOKEN,
        ilink_bot_id: BOT_ID,
        ilink_user_id: SCANNER,
        baseurl: "https://idc-7.ilinkai.weixin.qq.com",
      }),
    );
    const res = await createWeChatScanTransport().pollQrStatus({
      baseUrl: WECHAT_API_BASE,
      qrcode: QRCODE,
    });
    expect(res.bot).toEqual({
      botId: BOT_ID,
      botToken: BOT_TOKEN,
      baseUrl: "https://idc-7.ilinkai.weixin.qq.com",
      userId: SCANNER,
    });
  });

  it("falls back to the entry host when a confirmed scan names none", async () => {
    stubFetch(() =>
      jsonResponse({ status: "confirmed", bot_token: BOT_TOKEN, ilink_bot_id: BOT_ID }),
    );
    const res = await createWeChatScanTransport().pollQrStatus({
      baseUrl: WECHAT_API_BASE,
      qrcode: QRCODE,
    });
    expect(res.bot?.baseUrl).toBe(WECHAT_API_BASE);
  });

  it("refuses a confirmation that carried no credentials rather than storing a blank one", async () => {
    stubFetch(() => jsonResponse({ status: "confirmed", ilink_bot_id: BOT_ID }));
    await expect(
      createWeChatScanTransport().pollQrStatus({ baseUrl: WECHAT_API_BASE, qrcode: QRCODE }),
    ).rejects.toThrow(/no credentials/);
  });

  it("reads a long poll that closed with nothing to say as pending, not as a failure", async () => {
    // A window that expires and a client-side timeout are the same thing here: nothing
    // changed, ask again. Only that keeps a transient close from taking the code down.
    stubFetch(() => {
      throw Object.assign(new Error("aborted"), { name: "TimeoutError" });
    });
    const res = await createWeChatScanTransport().pollQrStatus({
      baseUrl: WECHAT_API_BASE,
      qrcode: QRCODE,
    });
    expect(res).toEqual({ status: "pending" });
  });
});

// ---------------------------------------------------------------------------
// The service, over a fake transport
// ---------------------------------------------------------------------------

/** Records what the service asked for, and answers whatever the test set. */
class FakeScanTransport implements WeChatScanTransport {
  /** The handles handed out, newest last. */
  readonly handles: string[] = [];
  /** Every poll the service made, in order. */
  readonly polls: Array<{ baseUrl: string; qrcode: string; verifyCode?: string }> = [];
  /** What the next poll answers. */
  next: WeChatScanPollResult = { status: "pending" };
  /** Resolves each poll only when the test says so, for the overlapping-poll case. */
  gate: (() => void) | null = null;
  createFailure: Error | null = null;

  async createQrCode(): Promise<{ qrcode: string; qrUrl: string }> {
    if (this.createFailure !== null) throw this.createFailure;
    const qrcode = `${QRCODE}-${this.handles.length}`;
    this.handles.push(qrcode);
    return { qrcode, qrUrl: `https://weixin.qq.com/q/${this.handles.length}` };
  }

  async pollQrStatus(args: {
    baseUrl: string;
    qrcode: string;
    verifyCode?: string;
  }): Promise<WeChatScanPollResult> {
    this.polls.push({ ...args });
    if (this.gate !== null) {
      await new Promise<void>((resolve) => {
        this.gate = resolve;
      });
    }
    return this.next;
  }

  lastHandle(): string {
    const handle = this.handles.at(-1);
    if (handle === undefined) throw new Error("no fake wechat code was created");
    return handle;
  }
}

const completed: WeChatScanPollResult = {
  status: "completed",
  bot: { botId: BOT_ID, botToken: BOT_TOKEN, baseUrl: WECHAT_API_BASE, userId: SCANNER },
};

describe("the WeChat scan service", () => {
  it("hands out a handle of its own, never the one that collects the token", async () => {
    const transport = new FakeScanTransport();
    const service = new WeChatScanService(transport);
    const started = await service.start(SID);
    expect(started.taskId).not.toBe(transport.lastHandle());
    expect(started.qrUrl).toContain("https://weixin.qq.com/q/");
    expect(started.pollMs).toBeGreaterThan(0);
  });

  it("answers an overlapping poll `pending` instead of refusing it, the poll being long", async () => {
    // QQ's fast poll refuses an overlap because a second one could bind twice; here one
    // upstream call spans several of the client's intervals, and refusing would surface the
    // normal rhythm as an error.
    const transport = new FakeScanTransport();
    const service = new WeChatScanService(transport);
    const started = await service.start(SID);
    transport.gate = () => {};
    const inFlight = service.poll(SID, started.taskId);
    expect(await service.poll(SID, started.taskId)).toEqual({ status: "pending" });
    // Exactly one upstream call was made for the two client polls.
    expect(transport.polls).toHaveLength(1);
    transport.gate!();
    await inFlight;
  });

  it("holds a pairing code for the next poll, then stops resending it once it is accepted", async () => {
    const transport = new FakeScanTransport();
    const service = new WeChatScanService(transport);
    const started = await service.start(SID);
    transport.next = { status: "need_verify_code" };
    expect(await service.poll(SID, started.taskId)).toEqual({ status: "need_verify_code" });
    expect(transport.polls[0]!.verifyCode).toBeUndefined();

    expect(service.submitVerifyCode(SID, started.taskId, "8421")).toBe(true);
    transport.next = { status: "scanned" };
    expect(await service.poll(SID, started.taskId)).toEqual({ status: "scanned" });
    expect(transport.polls[1]!.verifyCode).toBe("8421");
    // Accepted: resubmitting it would be rejected as a stale code on every later poll.
    await service.poll(SID, started.taskId);
    expect(transport.polls[2]!.verifyCode).toBeUndefined();
  });

  it("refuses a pairing code for a task this Session did not start", async () => {
    const service = new WeChatScanService(new FakeScanTransport());
    const started = await service.start(SID);
    expect(service.submitVerifyCode(SID2, started.taskId, "8421")).toBe(false);
    expect(service.submitVerifyCode(SID, "not-a-task", "8421")).toBe(false);
  });

  it("follows an IDC redirect without reporting it as a state of its own", async () => {
    const transport = new FakeScanTransport();
    const service = new WeChatScanService(transport);
    const started = await service.start(SID);
    transport.next = { status: "scanned", redirectHost: "idc-7.ilinkai.weixin.qq.com" };
    // What the browser hears is that the code was scanned; the host switch is internal.
    expect(await service.poll(SID, started.taskId)).toEqual({ status: "scanned" });
    transport.next = { status: "pending" };
    await service.poll(SID, started.taskId);
    expect(transport.polls[0]!.baseUrl).toBe(WECHAT_API_BASE);
    expect(transport.polls[1]!.baseUrl).toBe("https://idc-7.ilinkai.weixin.qq.com");
  });

  it("spends the task on a completed scan, so a replay binds nothing", async () => {
    const transport = new FakeScanTransport();
    const service = new WeChatScanService(transport);
    const started = await service.start(SID);
    transport.next = completed;
    expect(await service.poll(SID, started.taskId)).toEqual({
      status: "completed",
      credential: { accountId: BOT_ID, config: completed.bot },
    });
    expect(await service.poll(SID, started.taskId)).toBeNull();
  });

  it("spends the task on every end the platform declares, not only on success", async () => {
    for (const status of ["expired", "blocked", "already_bound"] as const) {
      const transport = new FakeScanTransport();
      const service = new WeChatScanService(transport);
      const started = await service.start(SID);
      transport.next = { status };
      expect(await service.poll(SID, started.taskId)).toEqual({ status });
      // Nothing further can come of this handle: polling it again is not a way back.
      expect(await service.poll(SID, started.taskId)).toBeNull();
    }
  });

  it("keeps a task pollable when the request itself failed", async () => {
    const transport = new FakeScanTransport();
    const service = new WeChatScanService(transport);
    const started = await service.start(SID);
    transport.pollQrStatus = async () => {
      throw new Error("platform hiccup");
    };
    await expect(service.poll(SID, started.taskId)).rejects.toThrow("platform hiccup");
    // A failed request resolved nothing; the user's code is still on screen.
    transport.pollQrStatus = async () => ({ status: "pending" });
    expect(await service.poll(SID, started.taskId)).toEqual({ status: "pending" });
  });

  it("keeps one Session's tasks out of another's reach", async () => {
    const service = new WeChatScanService(new FakeScanTransport());
    const started = await service.start(SID);
    expect(await service.poll(SID2, started.taskId)).toBeNull();
    service.cancel(SID2, started.taskId);
    expect(await service.poll(SID, started.taskId)).toEqual({ status: "pending" });
    service.cancel(SID, started.taskId);
    expect(await service.poll(SID, started.taskId)).toBeNull();
  });

  it("evicts only the caller's own oldest tasks when it fills its ceiling", async () => {
    const service = new WeChatScanService(new FakeScanTransport());
    const victim = await service.start(SID2);
    const own: string[] = [];
    for (let i = 0; i < 6; i += 1) own.push((await service.start(SID)).taskId);
    expect(await service.poll(SID, own[0]!)).toBeNull();
    expect(await service.poll(SID, own.at(-1)!)).toEqual({ status: "pending" });
    // Filling one Session's ceiling takes a code away from nobody else.
    expect(await service.poll(SID2, victim.taskId)).toEqual({ status: "pending" });
  });

  it("sweeps a task nobody came back for without waiting for the next scan", async () => {
    vi.useFakeTimers();
    try {
      let now = 1_000_000;
      const service = new WeChatScanService(new FakeScanTransport(), {
        clock: { now: () => new Date(now) },
      });
      const abandoned = await service.start(SID);
      now += WECHAT_SCAN_TASK_TTL_MS + 1;
      await vi.advanceTimersByTimeAsync(WECHAT_SCAN_TASK_TTL_MS + 1);
      // Gone, not merely lapsed: only a task the sweep already dropped reads as unknown.
      expect(await service.poll(SID, abandoned.taskId)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("forgets a Session's tasks wholesale", async () => {
    const service = new WeChatScanService(new FakeScanTransport());
    const started = await service.start(SID);
    service.cancelSession(SID);
    expect(await service.poll(SID, started.taskId)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// The routes
// ---------------------------------------------------------------------------

describe("wechat scan routes", () => {
  let api: ReturnType<typeof testClient>;
  let transport: FakeScanTransport;
  let messagingRepo: ReturnType<typeof makeStores>["messagingRepo"];
  let sessionsRepo: ReturnType<typeof makeStores>["sessionsRepo"];

  /**
   * The messaging session router as the module mounts it, with WeChat's real flow over the
   * fake transport. No connector connects here: the enable's refusal of a scan reads the
   * stored row, and the bridge double stands where the connectors would live.
   */
  function mountApp(owner: TestUser): Hono<AppEnv> {
    const stores = makeStores();
    messagingRepo = stores.messagingRepo;
    sessionsRepo = stores.sessionsRepo;
    seedUser(stores.db, owner.userId);
    stores.projects.insert({
      projectId: PROJECT,
      ownerUserId: owner.userId,
      createdAt: new Date().toISOString(),
    });
    sessionsRepo.insert(sessionRow(SID, { projectId: PROJECT }));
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
        sessionsRepo,
        scanFlows: [
          { channel: "wechat", accountIdField: "botId", flow: new WeChatScanService(transport) },
        ],
      }),
    );
    return app;
  }

  beforeEach(() => {
    transport = new FakeScanTransport();
  });

  it("hands the browser a task, a URL and an interval — never the handle behind them", async () => {
    const identities = new TestIdentities();
    const app = mountApp(identities.add("birder"));
    api = testClient(app, { userId: "birder", isAdmin: false });

    const res = await api.post(SCAN(SID), {});
    expect(res.status).toBe(200);
    const body = (await res.json()) as { taskId: string; qrUrl: string; pollMs: number };
    expect(body.qrUrl).toContain("https://weixin.qq.com/q/");
    expect(body.pollMs).toBeGreaterThan(0);
    // The handle polls a bot token out: nothing in this response may carry it.
    expect(JSON.stringify(body)).not.toContain(transport.lastHandle());
    expect(body.taskId).not.toBe(transport.lastHandle());
  });

  it("a completed poll saves the binding with the bot id as the account, and returns no token", async () => {
    const identities = new TestIdentities();
    const app = mountApp(identities.add("birder"));
    api = testClient(app, { userId: "birder", isAdmin: false });

    const start = (await (await api.post(SCAN(SID), {})).json()) as { taskId: string };
    const pending = (await (
      await api.post(`${SCAN(SID)}/poll`, { taskId: start.taskId })
    ).json()) as { status: string };
    expect(pending).toEqual({ status: "pending" });

    transport.next = completed;
    const res = await api.post(`${SCAN(SID)}/poll`, { taskId: start.taskId });
    expect(res.status).toBe(200);
    const done = (await res.json()) as {
      status: string;
      botId: string;
      binding?: { channel?: string; botTokenMasked?: string };
    };
    expect(done.status).toBe("completed");
    expect(done.botId).toBe(BOT_ID);
    expect(done.binding?.channel).toBe("wechat");
    expect(done.binding?.botTokenMasked).toBe("scan…-XYZ");
    // The plaintext went to storage without passing back through the browser.
    expect(JSON.stringify(done)).not.toContain(BOT_TOKEN);

    const stored = messagingRepo.find(SID, "wechat")!;
    expect(stored.accountId).toBe(BOT_ID);
    expect(stored.config).toEqual({
      botId: BOT_ID,
      botToken: BOT_TOKEN,
      baseUrl: WECHAT_API_BASE,
      // The scanner's id is stored too: the credential probe is made on its behalf.
      userId: SCANNER,
    });
    // Saving is all it does: enabling stays the separate, exclusive act.
    expect(stored.enabled).toBe(false);

    // The task is spent — a replay is a 404, not a second bind.
    const replay = await api.post(`${SCAN(SID)}/poll`, { taskId: start.taskId });
    expect(replay.status).toBe(404);
    expect(await errorCode(replay)).toBe("wechat_scan_task_unknown");
  });

  it("reports a pairing code, takes it, and 404s one for a task that is gone", async () => {
    const identities = new TestIdentities();
    const app = mountApp(identities.add("birder"));
    api = testClient(app, { userId: "birder", isAdmin: false });

    const start = (await (await api.post(SCAN(SID), {})).json()) as { taskId: string };
    transport.next = { status: "need_verify_code" };
    const asked = (await (
      await api.post(`${SCAN(SID)}/poll`, { taskId: start.taskId })
    ).json()) as { status: string };
    expect(asked.status).toBe("need_verify_code");

    const ok = await api.post(`${SCAN(SID)}/verify`, { taskId: start.taskId, verifyCode: "8421" });
    expect(ok.status).toBe(204);
    transport.next = { status: "pending" };
    await api.post(`${SCAN(SID)}/poll`, { taskId: start.taskId });
    expect(transport.polls.at(-1)!.verifyCode).toBe("8421");

    const gone = await api.post(`${SCAN(SID)}/verify`, { taskId: "nope", verifyCode: "1111" });
    expect(gone.status).toBe(404);
    const blank = await api.post(`${SCAN(SID)}/verify`, { taskId: start.taskId, verifyCode: "  " });
    expect(blank.status).toBe(400);
  });

  it("refuses to start a scan while the connection is live", async () => {
    const identities = new TestIdentities();
    const app = mountApp(identities.add("birder"));
    api = testClient(app, { userId: "birder", isAdmin: false });

    const start = (await (await api.post(SCAN(SID), {})).json()) as { taskId: string };
    transport.next = completed;
    await api.post(`${SCAN(SID)}/poll`, { taskId: start.taskId });
    expect(
      (await api.post(`/api/sessions/${SID}/messaging/wechat/state`, { enabled: true })).status,
    ).toBe(200);

    // A scan rewrites the whole credential and would point a live connector at whatever was
    // scanned: a server rule, not just a greyed-out button.
    const refused = await api.post(SCAN(SID), {});
    expect(refused.status).toBe(409);
    expect(await errorCode(refused)).toBe("messaging_disable_before_scan");
  });

  it("surfaces a platform failure as a 502 rather than an empty panel", async () => {
    const identities = new TestIdentities();
    const app = mountApp(identities.add("birder"));
    api = testClient(app, { userId: "birder", isAdmin: false });

    transport.createFailure = new Error("WeChat scan request failed: HTTP 503");
    const res = await api.post(SCAN(SID), {});
    expect(res.status).toBe(502);
    expect(await errorCode(res)).toBe("wechat_scan_failed");
  });

  it("cancels a scan the user walked away from", async () => {
    const identities = new TestIdentities();
    const app = mountApp(identities.add("birder"));
    api = testClient(app, { userId: "birder", isAdmin: false });

    const start = (await (await api.post(SCAN(SID), {})).json()) as { taskId: string };
    expect((await api.post(`${SCAN(SID)}/cancel`, { taskId: start.taskId })).status).toBe(204);
    expect((await api.post(`${SCAN(SID)}/poll`, { taskId: start.taskId })).status).toBe(404);
  });

  it("is owner-only throughout: the flow ends in a stored credential", async () => {
    const identities = new TestIdentities();
    const app = mountApp(identities.add("birder"));
    // A non-member cannot even see the Session, so the refusal is the 404 that leaks nothing.
    const guest = testClient(app, identities.add("guest"));
    expect((await guest.post(SCAN(SID), {})).status).toBe(404);
    expect((await guest.post(`${SCAN(SID)}/poll`, { taskId: "x" })).status).toBe(404);
    expect((await guest.post(`${SCAN(SID)}/verify`, { taskId: "x", verifyCode: "1" })).status).toBe(
      404,
    );
    expect((await guest.post(`${SCAN(SID)}/cancel`, { taskId: "x" })).status).toBe(404);
  });
});
