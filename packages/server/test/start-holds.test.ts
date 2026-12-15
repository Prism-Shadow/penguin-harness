/**
 * Start holds (mechanisms/start-holds.ts): background parts the server does not start at boot
 * while web.db holds them — written there, for instance, while no server ran.
 *
 * - Given a hold on schedules and messaging, when the server starts, neither scheduler starts
 *   and no bot connects, and StartHolds says both are held.
 * - Releasing messaging connects the bots at once, without a restart, and leaves schedules held.
 * - Releasing schedules starts both schedulers, and nothing is held any more.
 *
 * Telegram is the real Bot API transport over a fetch fake; the schedulers are the real ones,
 * read for whether their periodic pass is armed.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionCreateResponse } from "../src/api/types.js";
import type { StartHolds } from "../src/mechanisms/start-holds.js";
import type { TelegramTransportOpts } from "@prismshadow/penguin-library-messaging/telegram-api";
import { createTelegramTransport } from "@prismshadow/penguin-library-messaging/telegram-api";
import { START_HOLDS_KEY, startHoldsValue } from "@prismshadow/penguin-library-setting/start-holds";
import { fakeFetch, jsonResponse } from "./fixtures/fetch.js";
import { apiClient, createTestApp, loginAdmin, restartTestApp, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { MOCK_MODEL_ID } from "./live-session.js";

const PROJECT = "default_project";
const BOT_ID = 7000000091;
const BOT_TOKEN = `${BOT_ID}:start-holds-secret-DDDD-4444`;
const SINCE = "2026-12-14T09:30:00.000Z";

/** Telegram's Bot API: who the bot is, no webhook, and polls that park until aborted. */
function fakeBotApi() {
  const fetch = fakeFetch(async (call) => {
    const method = new URL(call.url).pathname.split("/").at(-1);
    const ok = (result: unknown) => jsonResponse({ ok: true, result });
    switch (method) {
      case "getMe":
        return ok({ id: BOT_ID, is_bot: true, first_name: "Held bot", username: "held_bot" });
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

describe("background parts held at boot", () => {
  let t: TestApp;
  let sessionId: string;
  /** Whether each scheduler's periodic pass is armed: what `start()` does first. */
  const ticking = () =>
    [t.deps.scheduler, t.deps.tree.api("CompanyModule", "OrgScheduler")].map(
      (s) => (s as { timer: unknown }).timer != null,
    );
  const options = { telegramTransport: fakeBotApi(), telegramRetryDelayMs: () => 1 };
  const botState = () => t.deps.messaging.statusOf(sessionId, "telegram").state;
  const holds = () => t.deps.tree.api<StartHolds>("StartHoldsService", "StartHolds");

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

    // The hold, as something that knows this data root wrote it before the next start.
    t.deps.serverSettingsRepo.set(
      START_HOLDS_KEY,
      startHoldsValue({ since: SINCE, parts: ["schedules", "messaging"] }),
    );
    t = await restartTestApp(t, options);
  });
  afterAll(async () => {
    await t?.deps.manager.shutdown();
    await t?.cleanup();
  });

  it("starts no scheduler and connects no bot while both are held", async () => {
    await new Promise((r) => setTimeout(r, 100));
    expect(ticking()).toEqual([false, false]);
    expect(botState()).toBe("disconnected");
    expect(holds().held()).toEqual({ since: SINCE, parts: ["schedules", "messaging"] });
  });

  it("releasing messaging connects the bots at once and leaves schedules held", async () => {
    expect(await holds().release(["messaging"])).toEqual({ since: SINCE, parts: ["schedules"] });
    await waitFor(() => botState() === "connected");
    expect(ticking()).toEqual([false, false]);
  });

  it("releasing schedules starts both schedulers, and nothing is held any more", async () => {
    expect(await holds().release(["schedules"])).toBeNull();
    expect(ticking()).toEqual([true, true]);
    expect(holds().held()).toBeNull();
  });
});
