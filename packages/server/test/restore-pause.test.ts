/**
 * After a restore (PRFC-0049 D5), schedules and messaging bots stay off until the person
 * enables them: the old computer may still run them, and two copies would run each task twice
 * and fight over one bot account.
 *
 * - Given a data root the restore marked as waiting, when the server starts, neither scheduler
 *   starts and no bot connects.
 * - Enabling the bots connects them at once, without a restart, and leaves schedules off.
 * - Enabling the rest (an empty body) starts both schedulers, and the mark is gone.
 *
 * Telegram is the real Bot API transport over a fetch fake; the schedulers are the real ones,
 * read for whether their periodic pass is armed.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdminRestoreResponse, SessionCreateResponse } from "../src/api/types.js";
import type { TelegramTransportOpts } from "@prismshadow/penguin-library-messaging/telegram-api";
import { createTelegramTransport } from "@prismshadow/penguin-library-messaging/telegram-api";
import { fakeFetch, jsonResponse } from "./fixtures/fetch.js";
import { apiClient, createTestApp, loginAdmin, restartTestApp, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { RESTORE_WAITING_KEY } from "../src/restore/waiting.js";
import { MOCK_MODEL_ID } from "./live-session.js";

const PROJECT = "default_project";
const BOT_ID = 7000000091;
const BOT_TOKEN = `${BOT_ID}:restore-secret-DDDD-4444`;

/** Telegram's Bot API: who the bot is, no webhook, and polls that park until aborted. */
function fakeBotApi() {
  const fetch = fakeFetch(async (call) => {
    const method = new URL(call.url).pathname.split("/").at(-1);
    const ok = (result: unknown) => jsonResponse({ ok: true, result });
    switch (method) {
      case "getMe":
        return ok({ id: BOT_ID, is_bot: true, first_name: "Restore bot", username: "restore_bot" });
      case "getWebhookInfo":
        return ok({ url: "" });
      case "getUpdates": {
        const body = (call.body === "" ? {} : JSON.parse(call.body)) as {
          offset?: number;
          timeout?: number;
        };
        if (body.offset === -1 || !(Number(body.timeout) > 0)) return ok([]);
        await new Promise<void>((_, reject) => {
          const signal = call.init?.signal;
          if (signal?.aborted) return reject(signal.reason as Error);
          signal?.addEventListener("abort", () => reject(signal.reason as Error), { once: true });
        });
        return ok([]);
      }
      default:
        return jsonResponse({ ok: false, error_code: 404, description: "Not Found" }, 404);
    }
  });
  return createTelegramTransport({
    fetch: fetch.fetch as unknown as TelegramTransportOpts["fetch"],
  });
}

describe("schedules and bots after a restore", () => {
  let t: TestApp;
  let sessionId: string;
  /** Whether each scheduler's periodic pass is armed: what `start()` does first. */
  const ticking = () =>
    [t.deps.scheduler, t.deps.tree.api("CompanyModule", "OrgScheduler")].map(
      (s) => (s as { timer: unknown }).timer != null,
    );
  const options = { telegramTransport: fakeBotApi(), telegramRetryDelayMs: () => 1 };
  const botState = () => t.deps.messaging.statusOf(sessionId, "telegram").state;

  beforeAll(async () => {
    t = await createTestApp({ ...options, durableDatabase: true });
    const api = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    const models = await api.put(`/api/projects/${PROJECT}/models`, {
      defaultModel: { provider: "custom", modelId: MOCK_MODEL_ID },
      models: [
        {
          provider: "custom",
          modelId: MOCK_MODEL_ID,
          apiKey: "sk-none",
          baseUrl: "http://127.0.0.1:9/v1",
          contextWindow: 200_000,
        },
      ],
    });
    expect(models.status, await models.text()).toBe(200);
    const created = await api.post(`/api/projects/${PROJECT}/agents/default_agent/sessions`, {});
    expect(created.status, await created.clone().text()).toBe(201);
    sessionId = ((await created.json()) as SessionCreateResponse).session.sessionId;
    const base = `/api/sessions/${sessionId}/messaging/telegram`;
    expect((await api.put(base, { botToken: BOT_TOKEN })).status).toBe(200);
    expect((await api.post(`${base}/state`, { enabled: true })).status).toBe(200);
    await waitFor(() => botState() === "connected");

    // What the restore wrote into the database it put back.
    t.deps.serverSettingsRepo.set(
      RESTORE_WAITING_KEY,
      JSON.stringify({ since: "2026-12-14T09:30:00.000Z", schedules: true, messaging: true }),
    );
    t = await restartTestApp(t, options);
  });
  afterAll(async () => {
    await t?.deps.manager.shutdown();
    await t?.cleanup();
  });

  const admin = async () => apiClient(t.app, (await loginAdmin(t.app)).cookie);

  it("starts no scheduler and connects no bot while the restore holds them off", async () => {
    await new Promise((r) => setTimeout(r, 100));
    expect(ticking()).toEqual([false, false]);
    expect(botState()).toBe("disconnected");
    const read = (await (
      await (await admin()).get("/api/admin/restore")
    ).json()) as AdminRestoreResponse;
    expect(read.waiting).toEqual({
      since: "2026-12-14T09:30:00.000Z",
      schedules: true,
      messaging: true,
    });
  });

  it("enabling the bots connects them at once and leaves schedules off", async () => {
    const res = await (await admin()).post("/api/admin/restore/enable", { messaging: true });
    expect(res.status).toBe(200);
    expect(((await res.json()) as AdminRestoreResponse).waiting).toMatchObject({
      schedules: true,
      messaging: false,
    });
    await waitFor(() => botState() === "connected");
    expect(ticking()).toEqual([false, false]);
  });

  it("enabling the rest starts both schedulers, and nothing is held off any more", async () => {
    const res = await (await admin()).post("/api/admin/restore/enable");
    expect(res.status).toBe(200);
    expect(((await res.json()) as AdminRestoreResponse).waiting).toBeNull();
    expect(ticking()).toEqual([true, true]);
    expect(t.deps.serverSettingsRepo.get(RESTORE_WAITING_KEY)).toBeNull();
  });
});
