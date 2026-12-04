import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkbenchHost, WorkbenchRequest } from "@prismshadow/penguin-server/plugin";
import plugin, {
  resolveLocalHandoffPath,
  validateL3Url,
} from "../workbenches/rsi-experiment/index.ts";

const tempDirs: string[] = [];

function makeHandler() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "rsi-wb-test-"));
  tempDirs.push(dir);
  const host = {
    dataPaths: () => ({ dataDir: dir, cacheDir: dir, stateDir: dir }),
  } as unknown as WorkbenchHost;
  return {
    dir,
    main: plugin.modules.Workbench.create({
      use: { host },
      pageId: "page-test",
      effect: () => {},
    }).api.main,
  };
}

function req(overrides: Partial<WorkbenchRequest>): WorkbenchRequest {
  return {
    method: "GET",
    path: "/workbench/state",
    query: {},
    headers: {},
    body: null,
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("validateL3Url", () => {
  it("allows http for loopback hosts and requires https for remote hosts", () => {
    expect(validateL3Url("http://127.0.0.1:7373/")).toEqual({
      ok: true,
      url: "http://127.0.0.1:7373",
    });
    expect(validateL3Url("http://localhost:7373")).toEqual({
      ok: true,
      url: "http://localhost:7373",
    });
    expect(validateL3Url("http://rsi.example.com:7373").ok).toBe(false);
    expect(validateL3Url("https://rsi.example.com/").ok).toBe(true);
    expect(validateL3Url("https://user:pass@rsi.example.com").ok).toBe(false);
  });
});

describe("RSI Experiment Workbench L3 bridge", () => {
  it("fails closed (503) on L3 routes when unconfigured, while state returns configured: false", async () => {
    const { main } = makeHandler();
    const stateRes = await main.handle(req({ method: "GET", path: "/workbench/state" }));
    expect(stateRes.status).toBe(200);
    expect((stateRes.body as { configured: boolean }).configured).toBe(false);

    const createExp = await main.handle(
      req({ method: "POST", path: "/workbench/experiments", body: {} }),
    );
    expect(createExp.status).toBe(503);
  });

  it("rejects non-owner callers when caller metadata is provided", async () => {
    const { main } = makeHandler();
    const res = await main.handle({
      ...req({ method: "GET", path: "/workbench/state" }),
      caller: { userId: "u1", role: "member", via: "api" },
    } as WorkbenchRequest);
    expect(res.status).toBe(403);
  });

  it("verifies and persists L3 config without ever exposing console_token", async () => {
    const { dir, main } = makeHandler();
    const fetchMock = vi.fn(async (url: URL) => {
      if (String(url).endsWith("/console/v1/session")) {
        return Response.json({ project_id: "default_project", scopes: ["experiment:read"] });
      }
      return Response.json({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);

    const saveRes = await main.handle(
      req({
        method: "POST",
        path: "/workbench/connection/save",
        body: { l3_url: "http://127.0.0.1:7373", console_token: "rsi_console_secret_123" },
      }),
    );
    expect(saveRes.status).toBe(200);
    expect(JSON.stringify(saveRes.body)).not.toContain("rsi_console_secret_123");

    const stored = readFileSync(path.join(dir, "l3-config.json"), "utf8");
    expect(stored).toContain("rsi_console_secret_123");

    const connRes = await main.handle(req({ method: "GET", path: "/workbench/connection" }));
    expect(connRes.status).toBe(200);
    expect(connRes.body).toMatchObject({
      configured: true,
      l3_url: "http://127.0.0.1:7373",
      has_token: true,
      source: "saved",
    });
    expect(JSON.stringify(connRes.body)).not.toContain("rsi_console_secret_123");
  });

  it("forwards stage runs and SSE events using console bearer auth and stripping cookies", async () => {
    const { main } = makeHandler();
    vi.stubEnv("PENGUIN_RSI_L3_URL", "http://127.0.0.1:7373");
    vi.stubEnv("PENGUIN_RSI_CONSOLE_TOKEN", "rsi_console_env_tok");

    const encoder = new TextEncoder();
    const fetchMock = vi.fn(async (url: URL, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith("/console/v1/experiments/exp_1/rounds/1/stages/auto/run")) {
        return Response.json({ run_id: "run_99", status: "queued" }, { status: 202 });
      }
      if (target.endsWith("/console/v1/runs/run_99/events")) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode('event: run.completed\ndata: {"ok":true}\n\n'));
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }
      return Response.json({ url: target, method: init?.method });
    });
    vi.stubGlobal("fetch", fetchMock);

    const runRes = await main.handle(
      req({
        method: "POST",
        path: "/workbench/experiments/exp_1/rounds/1/stages/auto/run",
        headers: { cookie: "penguin_session=secret" },
        body: {},
      }),
    );
    expect(runRes).toEqual({ status: 202, body: { run_id: "run_99", status: "queued" } });

    const [, runInit] = fetchMock.mock.calls[0]!;
    expect(runInit?.headers).toMatchObject({
      authorization: "Bearer rsi_console_env_tok",
      "content-type": "application/json",
    });
    expect(runInit?.headers).not.toHaveProperty("cookie");
    expect(runInit?.redirect).toBe("error");

    const sseRes = await main.handle(
      req({
        method: "GET",
        path: "/workbench/runs/run_99/events",
        headers: { "last-event-id": "1" },
      }),
    );
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers?.["content-type"]).toContain("text/event-stream");
    const chunks: string[] = [];
    for await (const chunk of sseRes.stream!) {
      chunks.push(typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk));
    }
    expect(chunks.join("")).toContain("event: run.completed");
  });

  it("auto-connects via PENGUIN_RSI_HANDOFF_FILE without exposing console_token", async () => {
    const { dir, main } = makeHandler();
    const handoffFile = path.join(dir, "handoff.json");
    writeFileSync(
      handoffFile,
      JSON.stringify({
        l3_url: "http://127.0.0.1:7373",
        console_token: "rsi_handoff_secret",
      }),
      "utf8",
    );
    vi.stubEnv("PENGUIN_RSI_HANDOFF_FILE", handoffFile);

    const fetchMock = vi.fn(async (url: URL) => {
      const target = String(url);
      if (target.endsWith("/console/v1/session")) {
        return Response.json({ project_id: "p-handoff", scopes: ["experiment:read"] });
      }
      if (target.includes("/console/v1/sessions")) {
        return Response.json({ sessions: [], total: 0, limit: 30, offset: 0 });
      }
      if (target.endsWith("/console/v1/sources")) {
        return Response.json({ sources: [] });
      }
      if (target.endsWith("/console/v1/benchmarks")) {
        return Response.json({ benchmarks: [] });
      }
      if (target.endsWith("/console/v1/experiments")) {
        return Response.json({ experiments: [] });
      }
      return Response.json({});
    });
    vi.stubGlobal("fetch", fetchMock);

    const stateRes = await main.handle(req({ method: "GET", path: "/workbench/state" }));
    expect(stateRes.status).toBe(200);
    const body = stateRes.body as {
      configured: boolean;
      connection: { source: string; has_token: boolean };
      recent_sessions: unknown[];
    };
    expect(body.configured).toBe(true);
    expect(body.connection).toMatchObject({
      source: "local_handoff",
      has_token: true,
      l3_url: "http://127.0.0.1:7373",
    });
    expect(JSON.stringify(body)).not.toContain("rsi_handoff_secret");
    expect(body.recent_sessions).toEqual([]);

    const connRes = await main.handle(req({ method: "GET", path: "/workbench/connection" }));
    expect(JSON.stringify(connRes.body)).not.toContain("rsi_handoff_secret");
    expect(resolveLocalHandoffPath()).toBe(handoffFile);
  });

  it("rejects non-loopback l3_url in workbench handoff", async () => {
    const { dir, main } = makeHandler();
    const handoffFile = path.join(dir, "remote-handoff.json");
    writeFileSync(
      handoffFile,
      JSON.stringify({
        l3_url: "https://rsi.example.com",
        console_token: "tok",
      }),
      "utf8",
    );
    vi.stubEnv("PENGUIN_RSI_HANDOFF_FILE", handoffFile);

    const connRes = await main.handle(req({ method: "GET", path: "/workbench/connection" }));
    expect(connRes.status).toBe(200);
    expect(connRes.body).toMatchObject({
      configured: false,
      source: "local_handoff",
    });
    expect((connRes.body as { error: string }).error).toMatch(/loopback/i);
    expect(JSON.stringify(connRes.body)).not.toContain('"console_token"');
  });

  it("prefers saved config over env and local handoff", async () => {
    const { dir, main } = makeHandler();
    writeFileSync(
      path.join(dir, "l3-config.json"),
      JSON.stringify({ l3_url: "http://127.0.0.1:7373", console_token: "saved_tok" }),
      "utf8",
    );
    const handoffFile = path.join(dir, "handoff.json");
    writeFileSync(
      handoffFile,
      JSON.stringify({ l3_url: "http://127.0.0.1:7373", console_token: "handoff_tok" }),
      "utf8",
    );
    vi.stubEnv("PENGUIN_RSI_L3_URL", "http://127.0.0.1:7373");
    vi.stubEnv("PENGUIN_RSI_CONSOLE_TOKEN", "env_tok");
    vi.stubEnv("PENGUIN_RSI_HANDOFF_FILE", handoffFile);

    const fetchMock = vi.fn(async (url: URL) => {
      const auth = (url as unknown as { headers?: Headers }).headers?.get?.("authorization");
      void auth;
      if (String(url).endsWith("/console/v1/session")) {
        return Response.json({ project_id: "p1", scopes: [] });
      }
      return Response.json({});
    });
    vi.stubGlobal("fetch", fetchMock);

    const connRes = await main.handle(req({ method: "GET", path: "/workbench/connection" }));
    expect(connRes.body).toMatchObject({ source: "saved", configured: true });
    expect(JSON.stringify(connRes.body)).not.toContain("saved_tok");

    rmSync(path.join(dir, "l3-config.json"));
    const connEnv = await main.handle(req({ method: "GET", path: "/workbench/connection" }));
    expect(connEnv.body).toMatchObject({ source: "env", configured: true });

    vi.unstubAllEnvs();
    vi.stubEnv("PENGUIN_RSI_HANDOFF_FILE", handoffFile);
    const connHandoff = await main.handle(req({ method: "GET", path: "/workbench/connection" }));
    expect(connHandoff.body).toMatchObject({ source: "local_handoff", configured: true });
  });

  it("returns recent_sessions from L3 /console/v1/sessions in GET /workbench/state", async () => {
    const { main } = makeHandler();
    vi.stubEnv("PENGUIN_RSI_L3_URL", "http://127.0.0.1:7373");
    vi.stubEnv("PENGUIN_RSI_CONSOLE_TOKEN", "rsi_console_env_tok");

    const fetchMock = vi.fn(async (url: URL) => {
      const target = String(url);
      if (target.endsWith("/console/v1/session")) {
        return Response.json({
          project_id: "default_project",
          scopes: ["experiment:read"],
          features: { experiment_stages: {} },
        });
      }
      if (target.includes("/console/v1/sessions?")) {
        return Response.json({
          sessions: [
            { source_id: "src-a", session_id: "sess-1", updated_at: "2026-12-01T00:00:00Z" },
          ],
          total: 1,
          limit: 30,
          offset: 0,
        });
      }
      if (target.endsWith("/console/v1/sources")) {
        return Response.json({
          sources: [{ source_id: "src-a", harness_type: "codex", connection_modes: ["push"] }],
        });
      }
      if (target.endsWith("/console/v1/benchmarks")) {
        return Response.json({ benchmarks: [] });
      }
      if (target.endsWith("/console/v1/experiments")) {
        return Response.json({ experiments: [] });
      }
      if (target.includes("/console/v1/sources/src-a/health")) {
        return Response.json({ ok: true, active_skills: [] });
      }
      return Response.json({});
    });
    vi.stubGlobal("fetch", fetchMock);

    const stateRes = await main.handle(req({ method: "GET", path: "/workbench/state" }));
    expect(stateRes.status).toBe(200);
    expect(stateRes.body).toMatchObject({
      configured: true,
      recent_sessions: [{ source_id: "src-a", session_id: "sess-1" }],
    });
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/console/v1/sessions"))).toBe(
      true,
    );
  });
});
