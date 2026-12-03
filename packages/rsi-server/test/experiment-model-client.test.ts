/**
 * OpenAI-compatible experiment model client:
 * - Given a JSON chat completion, completeJson returns the parsed object and sends model/messages.
 * - Given fenced JSON content, it still parses; given non-2xx, non-JSON, or invalid content, it fails.
 * - Given both model settings, serve loads the reference drivers and reports every stage; given only
 *   one of URL/model, configuration fails.
 * - The platform mirror eval image and Codex home come from their env vars, with CODEX_HOME as the
 *   fallback for the latter.
 */
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveConfig } from "../src/config.js";
import { createExperimentModelClient } from "../src/experiments/model/client.js";
import { startRsiServer } from "../src/server.js";
import { admin } from "./helpers.js";

function response(content: string, status = 200): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("experiment model client", () => {
  it("posts the model and messages and parses JSON content", async () => {
    const requests: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      requests.push({ url, init });
      return response('{"score":80,"reason":"ok"}');
    });
    const client = createExperimentModelClient({
      url: "http://model.local/v1",
      model: "judge",
      apiKey: "secret",
      timeoutMs: 5_000,
    });

    await expect(
      client.completeJson<{ score: number; reason: string }>({
        system: "grade",
        user: "case",
      }),
    ).resolves.toEqual({ score: 80, reason: "ok" });

    expect(requests[0]?.url).toBe("http://model.local/v1/chat/completions");
    expect(requests[0]?.init.headers).toMatchObject({
      authorization: "Bearer secret",
      "content-type": "application/json",
    });
    expect(JSON.parse(String(requests[0]?.init.body))).toMatchObject({
      model: "judge",
      messages: [
        { role: "system", content: "grade" },
        { role: "user", content: "case" },
      ],
    });
  });

  it("does not append chat/completions twice", async () => {
    let calledUrl = "";
    vi.stubGlobal("fetch", async (url: string) => {
      calledUrl = url;
      return response('{"score":90}');
    });
    const client = createExperimentModelClient({
      url: "http://model.local/v1/chat/completions",
      model: "judge",
      timeoutMs: 5_000,
    });
    await client.completeJson({ system: "s", user: "u" });
    expect(calledUrl).toBe("http://model.local/v1/chat/completions");
  });

  it("accepts fenced JSON content", async () => {
    vi.stubGlobal("fetch", async () => response('```json\n{"score":90}\n```'));
    const client = createExperimentModelClient({
      url: "http://model.local",
      model: "judge",
      timeoutMs: 5_000,
    });
    await expect(client.completeJson({ system: "s", user: "u" })).resolves.toEqual({ score: 90 });
  });

  it("fails on a non-2xx response", async () => {
    vi.stubGlobal("fetch", async () => new Response("nope", { status: 502 }));
    const client = createExperimentModelClient({
      url: "http://model.local",
      model: "judge",
      timeoutMs: 5_000,
    });
    await expect(client.completeJson({ system: "s", user: "u" })).rejects.toThrow(/HTTP 502/);
  });

  it("fails on a non-JSON HTTP body", async () => {
    vi.stubGlobal("fetch", async () => new Response("not json", { status: 200 }));
    const client = createExperimentModelClient({
      url: "http://model.local",
      model: "judge",
      timeoutMs: 5_000,
    });
    await expect(client.completeJson({ system: "s", user: "u" })).rejects.toThrow(
      /non-JSON HTTP body/,
    );
  });

  it("fails on invalid JSON content", async () => {
    vi.stubGlobal("fetch", async () => response("not json"));
    const client = createExperimentModelClient({
      url: "http://model.local",
      model: "judge",
      timeoutMs: 5_000,
    });
    await expect(client.completeJson({ system: "s", user: "u" })).rejects.toThrow(
      /invalid JSON content/,
    );
  });

  it("fails when the completion has no message content", async () => {
    vi.stubGlobal(
      "fetch",
      async () => new Response(JSON.stringify({ choices: [] }), { status: 200 }),
    );
    const client = createExperimentModelClient({
      url: "http://model.local",
      model: "judge",
      timeoutMs: 5_000,
    });
    await expect(client.completeJson({ system: "s", user: "u" })).rejects.toThrow(
      /no message content/,
    );
  });

  it("reads model settings from env and rejects a sub-second timeout", () => {
    const previous = {
      url: process.env.RSI_EXPERIMENT_MODEL_URL,
      key: process.env.RSI_EXPERIMENT_MODEL_API_KEY,
      model: process.env.RSI_EXPERIMENT_MODEL,
    };
    process.env.RSI_EXPERIMENT_MODEL_URL = "http://model.local/v1";
    process.env.RSI_EXPERIMENT_MODEL_API_KEY = "env-secret";
    process.env.RSI_EXPERIMENT_MODEL = "env-judge";
    try {
      expect(resolveConfig({})).toMatchObject({
        experimentModelUrl: "http://model.local/v1",
        experimentModelApiKey: "env-secret",
        experimentModel: "env-judge",
      });
      expect(() => resolveConfig({ experimentModelTimeoutMs: 10 })).toThrow(/>= 1000/);
    } finally {
      if (previous.url === undefined) delete process.env.RSI_EXPERIMENT_MODEL_URL;
      else process.env.RSI_EXPERIMENT_MODEL_URL = previous.url;
      if (previous.key === undefined) delete process.env.RSI_EXPERIMENT_MODEL_API_KEY;
      else process.env.RSI_EXPERIMENT_MODEL_API_KEY = previous.key;
      if (previous.model === undefined) delete process.env.RSI_EXPERIMENT_MODEL;
      else process.env.RSI_EXPERIMENT_MODEL = previous.model;
    }
  });

  it("requires the model URL and model together", () => {
    const previousUrl = process.env.RSI_EXPERIMENT_MODEL_URL;
    const previousModel = process.env.RSI_EXPERIMENT_MODEL;
    delete process.env.RSI_EXPERIMENT_MODEL_URL;
    delete process.env.RSI_EXPERIMENT_MODEL;
    try {
      expect(() => resolveConfig({ experimentModelUrl: "http://model.local/v1" })).toThrow(
        /set together/,
      );
      expect(() => resolveConfig({ experimentModel: "judge" })).toThrow(/set together/);
    } finally {
      if (previousUrl === undefined) delete process.env.RSI_EXPERIMENT_MODEL_URL;
      else process.env.RSI_EXPERIMENT_MODEL_URL = previousUrl;
      if (previousModel === undefined) delete process.env.RSI_EXPERIMENT_MODEL;
      else process.env.RSI_EXPERIMENT_MODEL = previousModel;
    }
  });

  it("reads the platform mirror eval image and Codex home from env", () => {
    const previous = {
      image: process.env.RSI_EXPERIMENT_EVAL_IMAGE,
      codexHome: process.env.RSI_EXPERIMENT_CODEX_HOME,
      fallback: process.env.CODEX_HOME,
    };
    process.env.RSI_EXPERIMENT_EVAL_IMAGE = "rsi-codex-cell:test";
    process.env.RSI_EXPERIMENT_CODEX_HOME = "relative/codex-home";
    delete process.env.CODEX_HOME;
    try {
      expect(resolveConfig({})).toMatchObject({
        experimentEvalImage: "rsi-codex-cell:test",
        experimentEvalCodexHome: path.resolve("relative/codex-home"),
      });

      delete process.env.RSI_EXPERIMENT_CODEX_HOME;
      process.env.CODEX_HOME = "fallback-codex-home";
      expect(resolveConfig({}).experimentEvalCodexHome).toBe(path.resolve("fallback-codex-home"));
    } finally {
      if (previous.image === undefined) delete process.env.RSI_EXPERIMENT_EVAL_IMAGE;
      else process.env.RSI_EXPERIMENT_EVAL_IMAGE = previous.image;
      if (previous.codexHome === undefined) delete process.env.RSI_EXPERIMENT_CODEX_HOME;
      else process.env.RSI_EXPERIMENT_CODEX_HOME = previous.codexHome;
      if (previous.fallback === undefined) delete process.env.CODEX_HOME;
      else process.env.CODEX_HOME = previous.fallback;
    }
  });

  it("starts reference drivers when the model settings are present", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-model-drivers-"));
    const started = await startRsiServer({
      host: "127.0.0.1",
      port: 0,
      dataDir: dir,
      adminToken: "model-admin",
      experimentModelUrl: "http://model.local/v1",
      experimentModel: "judge",
      experimentEvalIsolation: { docker: false, bubblewrap: false, backend: null },
    });
    try {
      const minted = await admin(
        started.app,
        "/admin/v1/console-tokens",
        {
          method: "POST",
          body: JSON.stringify({ project_id: "p1", name: "model-wb" }),
        },
        "model-admin",
      );
      const secret = ((await minted.json()) as { secret: string }).secret;
      const session = await started.app.request("/console/v1/session", {
        headers: { authorization: `Bearer ${secret}` },
      });
      expect(await session.json()).toMatchObject({
        features: {
          experiment_stages: {
            diagnose_eval: true,
            diagnose: true,
            propose: true,
            holdout_eval: true,
            auto: true,
          },
        },
      });
    } finally {
      await started.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
});
