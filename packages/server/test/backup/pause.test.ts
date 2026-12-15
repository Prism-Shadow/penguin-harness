/**
 * What a restore's pause (the start holds a restore writes into web.db) blocks, on the real App
 * with the backup plugin loaded from its sources (./plugin.ts) and both parts held at boot.
 *
 * - Given an admin pressing «Back up now», the backup runs and writes its file while held.
 * - Given a person switching a held bot on, it connects, and both parts stay held.
 * - Given a schedule an Agent saves through its shell's token, its sync fires nothing while
 *   schedules are held, even once its time has passed; enabling schedules on the page fires it.
 *
 * Telegram is the real Bot API transport over a fetch fake; the model is a custom provider no
 * request reaches, so a fired schedule is read from its `lastFiredAt`.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ScheduleItem, SessionCreateResponse } from "../../src/api/types.js";
import type { TelegramTransportOpts } from "@prismshadow/penguin-library-messaging/telegram-api";
import { createTelegramTransport } from "@prismshadow/penguin-library-messaging/telegram-api";
import { START_HOLDS_KEY, startHoldsValue } from "@prismshadow/penguin-library-setting/start-holds";
import { fakeFetch, jsonResponse } from "../fixtures/fetch.js";
import {
  apiClient,
  createTestApp,
  loginAdmin,
  restartTestApp,
  tokenClient,
  waitFor,
} from "../helpers.js";
import type { TestApp } from "../helpers.js";
import { MOCK_MODEL_ID } from "../live-session.js";
import type { AdminRestoreResponse, BackupJob, BackupStatus } from "./plugin.js";
import { backupPlugin } from "./plugin.js";

const PROJECT = "default_project";
const BOT_ID = 7000000092;
const BOT_TOKEN = `${BOT_ID}:paused-secret-EEEE-5555`;
const SINCE = "2026-12-14T09:30:00.000Z";

/** Telegram's Bot API: who the bot is, no webhook, and polls that park until aborted. */
function fakeBotApi() {
  const fetch = fakeFetch(async (call) => {
    const method = new URL(call.url).pathname.split("/").at(-1);
    const ok = (result: unknown) => jsonResponse({ ok: true, result });
    switch (method) {
      case "getMe":
        return ok({ id: BOT_ID, is_bot: true, first_name: "Paused bot", username: "paused_bot" });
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

describe("a restore's pause", () => {
  let t: TestApp;
  let out: string;
  let sessionId: string;
  const options = {
    plugins: backupPlugin(),
    telegramTransport: fakeBotApi(),
    telegramRetryDelayMs: () => 1,
  };
  const admin = async () => apiClient(t.app, (await loginAdmin(t.app)).cookie);
  const agentShell = () => tokenClient(t.app, t.deps.authService.localApiToken()!);
  const bot = () => `/api/sessions/${sessionId}/messaging/telegram`;
  const botState = () => t.deps.messaging.statusOf(sessionId, "telegram").state;
  const schedules = `/api/projects/${PROJECT}/agents/default_agent/schedules`;

  beforeAll(async () => {
    out = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-backup-pause-out-"));
    t = await createTestApp({ ...options, durableDatabase: true });
    const api = await admin();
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
    expect((await api.put(bot(), { botToken: BOT_TOKEN })).status).toBe(200);
    expect((await api.post(`${bot()}/state`, { enabled: true })).status).toBe(200);
    await waitFor(() => botState() === "connected");

    // What a restore leaves in the restored web.db before the server's next start.
    t.deps.serverSettingsRepo.set(
      START_HOLDS_KEY,
      startHoldsValue({ since: SINCE, parts: ["schedules", "messaging"] }),
    );
    t = await restartTestApp(t, options);
    expect(botState()).toBe("disconnected");
  });
  afterAll(async () => {
    await t?.deps.manager.shutdown();
    await t?.cleanup();
    await fs.rm(out, { recursive: true, force: true });
  });

  it("runs an admin's «Back up now»", async () => {
    const api = await admin();
    const started = await api.post("/api/admin/backup", {
      folder: out,
      includeWorkspaces: [],
      includeLogs: false,
    });
    expect(started.status, await started.clone().text()).toBe(202);
    let job: BackupJob | null = null;
    for (let i = 0; i < 400; i++) {
      job = ((await (await api.get("/api/admin/backup")).json()) as BackupStatus).job;
      if (job !== null && job.state !== "running") break;
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(job?.state, JSON.stringify(job?.error)).toBe("done");
    expect(path.dirname(job!.file!)).toBe(out);
    await fs.access(job!.file!);
  });

  it("connects a bot a person switches on", async () => {
    const api = await admin();
    expect((await api.post(`${bot()}/state`, { enabled: true })).status).toBe(200);
    await waitFor(() => botState() === "connected");
    const state = (await (
      await api.get("/api/admin/backup/restore")
    ).json()) as AdminRestoreResponse;
    expect(state.held?.parts).toEqual(["schedules", "messaging"]);
  });

  it("fires nothing from an Agent's schedule sync until schedules are enabled", async () => {
    const startAt = new Date(Date.now() + 1500).toISOString();
    const body = {
      name: "report",
      prompt: "Write the report",
      enabled: true,
      startAt,
      period: "5m",
      sessionId,
    };
    const shell = agentShell();
    const saved = await shell.post(schedules, body);
    expect(saved.status, await saved.clone().text()).toBe(201);
    await new Promise((r) => setTimeout(r, 1700));
    // Saved again once its time has passed: the sync that would fire a due task.
    const again = await shell.put(`${schedules}/report`, body);
    expect(again.status, await again.clone().text()).toBe(200);
    const item = async () =>
      (await (await shell.get(`${schedules}/report`)).json()) as ScheduleItem;
    expect((await item()).lastFiredAt).toBeUndefined();

    const api = await admin();
    const released = await api.post("/api/admin/backup/restore/enable", { schedules: true });
    expect(released.status, await released.clone().text()).toBe(200);
    expect(((await released.json()) as AdminRestoreResponse).held?.parts).toEqual(["messaging"]);
    let fired: string | undefined;
    for (let i = 0; i < 100 && fired === undefined; i++) {
      fired = (await item()).lastFiredAt;
      if (fired === undefined) await new Promise((r) => setTimeout(r, 50));
    }
    expect(fired).toBeDefined();
  });
});
