/**
 * Giving a machine the Model credentials its Agents need (machines/models-sync.ts).
 *
 * The whole feature rests on one asymmetry of the models endpoint: a PUT replaces the whole
 * table, and an entry sent WITHOUT `apiKey` keeps the key already stored. Every test that
 * matters here is about that — a merge that forgets to re-send a machine's own entries
 * deletes them, and one that re-sends the masked key it just read overwrites a working
 * credential with `sk-1…abcd`. Neither failure says anything at the time; both are found
 * later, by the machine, as an auth error.
 *
 * The groups' connections (`[providers.<id>]`) travel in the same PUT: our values, keys in
 * plaintext, merged into theirs per field — a field we do not hold is left alone there. The
 * tool-model bindings (`[tools]`) travel in it too, as a whole table: the machine's follow ours.
 *
 * An entry the machine refuses by name is left out and the rest of the table still lands, with
 * no pointer to it; one of our built-in models refused as not addable is marked as such, since
 * then it is the machine's build that is behind. A Project the machine is still provisioning on its first boot (its creation
 * refused as taken, the Project not listed yet) is written once it is listed; one that never is
 * stays refused. A value a row takes from this server's environment never travels, and
 * `envSourced` names exactly those.
 *
 * The machine's API is faked. What travels between the two servers is HTTP through a tunnel
 * that already exists, so there is nothing ssh-shaped left to exercise at this level.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { serve } from "@hono/node-server";
import type { ModelEntry } from "@prismshadow/penguin-core";
import type { ModelsResponse, ModelsUpdateRequest } from "../src/api/types.js";
import {
  envSourced,
  planModelSync,
  syncModelsToMachine,
} from "@prismshadow/penguin-library-machine/models-sync";
import type { LocalModels } from "@prismshadow/penguin-library-machine/models-sync";
import { catalogEntryFor } from "@prismshadow/penguin-library-model/model-catalog/catalog";
import { machineApi } from "@prismshadow/penguin-library-machine/machine-api";
import type { MachineApi } from "@prismshadow/penguin-library-machine/machine-api";
import { createTestApp } from "./helpers.js";

/**
 * One POST to the machine under test. node:http with an explicit Host header, for the reason
 * machineApi gives: the API answers only under the canonical app host while the connection
 * goes to 127.0.0.1, and fetch will not let that header be set.
 */
function post(
  port: number,
  path: string,
  body: unknown,
): Promise<{ status: number; setCookie: string[] }> {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(JSON.stringify(body));
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path,
        method: "POST",
        headers: {
          host: `localhost:${port}`,
          "content-type": "application/json",
          "content-length": String(payload.length),
        },
      },
      (res) => {
        res.resume();
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, setCookie: res.headers["set-cookie"] ?? [] }),
        );
      },
    );
    req.on("error", reject);
    req.end(payload);
  });
}

/**
 * Serves an app on a free port. Port 0: the OS picks one, so this never has to guess on a
 * shared machine — and the address is only known once it is listening, which serve() reports
 * through its callback rather than from a synchronous address().
 */
function listening(
  fetch: Parameters<typeof serve>[0]["fetch"],
): Promise<{ server: ReturnType<typeof serve>; port: number }> {
  return new Promise((resolve) => {
    const started = serve({ fetch, port: 0, hostname: "127.0.0.1" }, (info) =>
      resolve({ server: started, port: (info as AddressInfo).port }),
    );
  });
}

const local = (over: Partial<ModelEntry> = {}): ModelEntry => ({
  provider: "deepseek",
  model_id: "deepseek-v4-flash",
  api_key: "sk-local-0123456789",
  ...over,
});

/** What that machine's GET answers: keys masked, exactly as the real endpoint reports them. */
const remoteTable = (over: Partial<ModelsResponse> = {}): ModelsResponse => ({
  providers: {},
  models: [],
  ...over,
});

/** A remote row's effective connection, as its GET reports one; the sync never reads it. */
const followsNothing = {
  baseUrlSource: "none",
  clientTypeSource: "none",
  apiKeySource: "none",
} as const;

describe("planModelSync", () => {
  it("sends our entry with its key in plaintext", () => {
    const plan = planModelSync({ models: [local()] }, remoteTable());
    expect(plan.models).toEqual([
      { provider: "deepseek", modelId: "deepseek-v4-flash", apiKey: "sk-local-0123456789" },
    ]);
  });

  it("re-sends a machine's own entry, and never its masked key", () => {
    const plan = planModelSync(
      { models: [local()] },
      remoteTable({
        models: [
          {
            provider: "anthropic",
            modelId: "claude-opus-5",
            isDefault: false,
            contextWindow: 200000,
            credential: { apiKeyMasked: "sk-a…wxyz", baseUrl: "https://theirs.example" },
            effective: followsNothing,
          },
        ],
      }),
    );
    const theirs = plan.models.find((m) => m.modelId === "claude-opus-5");
    expect(theirs).toBeDefined();
    expect(theirs?.contextWindow).toBe(200000);
    expect(theirs?.baseUrl).toBe("https://theirs.example");
    expect(theirs).not.toHaveProperty("apiKey");
    expect(JSON.stringify(plan)).not.toContain("…");
  });

  it("replaces a machine's entry for the same pair with ours", () => {
    const plan = planModelSync(
      { models: [local({ api_key: "sk-newer-0123456789" })] },
      remoteTable({
        models: [
          {
            provider: "deepseek",
            modelId: "deepseek-v4-flash",
            isDefault: true,
            credential: { apiKeyMasked: "sk-o…lder" },
            effective: followsNothing,
          },
        ],
      }),
    );
    expect(plan.models).toHaveLength(1);
    expect(plan.models[0]?.apiKey).toBe("sk-newer-0123456789");
  });

  it("omits a key we do not have, rather than clearing theirs", () => {
    const plan = planModelSync(
      { models: [local({ api_key: undefined, base_url: "https://gw.example" })] },
      remoteTable(),
    );
    expect(plan.models[0]).not.toHaveProperty("apiKey");
    expect(plan.models[0]).not.toHaveProperty("clearApiKey");
    expect(plan.models[0]?.baseUrl).toBe("https://gw.example");
  });

  it("points the machine's default at ours, even when it already had one", () => {
    const mine: LocalModels = {
      models: [local()],
      defaultModel: { provider: "deepseek", model_id: "deepseek-v4-flash" },
    };
    const theirs = { provider: "anthropic", modelId: "claude-opus-5" };
    const ours = { provider: "deepseek", modelId: "deepseek-v4-flash" };
    expect(planModelSync(mine, remoteTable({ defaultModel: theirs })).defaultModel).toEqual(ours);
    expect(planModelSync(mine, remoteTable()).defaultModel).toEqual(ours);
  });

  it("sends our group connections with their keys in plaintext, omitting what we do not hold", () => {
    const plan = planModelSync(
      {
        models: [],
        providers: {
          tokendance: { api_key: "td-group-0123456789", created_at: "2026-10-01T00:00:00Z" },
          "my-lab": { base_url: "https://lab.example/v1", client_type: "openai-chat" },
          "penguin-go": { client_type: "google-genai", api_key: "pg-group-0123456789" },
        },
      },
      remoteTable({ providers: { tokendance: { apiKeyMasked: "td-t…heir" } } }),
    );
    expect(plan.providers).toEqual({
      tokendance: { apiKey: "td-group-0123456789" },
      "my-lab": { baseUrl: "https://lab.example/v1", clientType: "openai-chat" },
      "penguin-go": { clientType: "google-genai", apiKey: "pg-group-0123456789" },
    });
    expect(JSON.stringify(plan)).not.toContain("…");
  });

  it("does not name a pointer that is not in the table it sends", () => {
    const plan = planModelSync(
      {
        models: [local()],
        defaultModel: { provider: "openai", model_id: "gpt-5" },
        visionModel: { provider: "openai", model_id: "gpt-5" },
      },
      remoteTable(),
    );
    expect(plan.defaultModel).toBeUndefined();
    expect(plan.visionModel).toBeUndefined();
  });
});

/** Records every call, answering GETs from a table keyed by path. */
function fakeMachine(answers: Record<string, { status: number; body: unknown }>): {
  api: MachineApi;
  calls: Array<{ method: string; path: string; body?: unknown }>;
  puts: Array<{ path: string; body: ModelsUpdateRequest }>;
} {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const puts: Array<{ path: string; body: ModelsUpdateRequest }> = [];
  return {
    calls,
    puts,
    api: {
      postBytes: async () => ({ status: 500, text: "not used by the model sync" }),
      request: async (method, path, body) => {
        calls.push({ method, path, ...(body === undefined ? {} : { body }) });
        if (method === "PUT") {
          puts.push({ path, body: body as ModelsUpdateRequest });
          return { status: 200, text: "{}" };
        }
        // A method-qualified key wins, so a POST can be scripted apart from the GET of one path.
        const answer = answers[`${method} ${path}`] ?? answers[path];
        if (answer === undefined) return { status: 404, text: "{}" };
        return { status: answer.status, text: JSON.stringify(answer.body) };
      },
    },
  };
}

describe("syncModelsToMachine, against a scripted machine", () => {
  it("a Project the machine refuses is reported and skipped; the ones after it are still written", async () => {
    const machine = fakeMachine({
      "/api/projects": { status: 200, body: { projects: [{ projectId: "default_project" }] } },
      "/api/projects/default_project/models": { status: 200, body: remoteTable() },
      "/api/projects/alice-lab/models": { status: 200, body: remoteTable() },
      // The machine's own rule: an admin-created id may not carry the namespace hyphen.
      "POST /api/projects": { status: 400, body: { error: { code: "invalid_project_id" } } },
    });
    const outcome = await syncModelsToMachine({
      api: machine.api,
      projects: ["alice-lab", "default_project"],
      loadLocal: async () => ({ models: [local()] }),
    });
    expect(outcome).toEqual({
      kind: "synced",
      projects: ["default_project"],
      created: [],
      refused: [
        { projectId: "alice-lab", detail: expect.stringContaining("refused to create alice-lab") },
      ],
      skipped: [],
    });
    expect(machine.puts.map((p) => p.path)).toEqual(["/api/projects/default_project/models"]);
  });

  it("a Project whose only configuration is a group key is written; one with nothing to carry is left alone", async () => {
    const machine = fakeMachine({
      "/api/projects": {
        status: 200,
        body: { projects: [{ projectId: "keyed" }, { projectId: "bare" }] },
      },
      "/api/projects/keyed/models": { status: 200, body: remoteTable() },
      "/api/projects/bare/models": { status: 200, body: remoteTable() },
    });
    const outcome = await syncModelsToMachine({
      api: machine.api,
      projects: ["keyed", "bare"],
      loadLocal: async (projectId): Promise<LocalModels> =>
        projectId === "keyed"
          ? { models: [], providers: { tokendance: { api_key: "td-group-0123456789" } } }
          : { models: [], providers: {} },
    });
    expect(outcome).toMatchObject({ kind: "synced", projects: ["keyed"] });
    expect(machine.puts).toEqual([
      {
        path: "/api/projects/keyed/models",
        body: { models: [], providers: { tokendance: { apiKey: "td-group-0123456789" } } },
      },
    ]);
  });

  /**
   * A machine on its first boot, still provisioning `default_project`: its directory is there, so
   * a creation is refused as taken, and it is listed only once `ready` is set.
   */
  function provisioningMachine() {
    const state = { ready: false, pauses: 0 };
    const puts: string[] = [];
    const api: MachineApi = {
      postBytes: async () => ({ status: 500, text: "" }),
      request: async (method, path) => {
        if (path === "/api/projects" && method === "GET") {
          const projects = state.ready ? [{ projectId: "default_project" }] : [];
          return { status: 200, text: JSON.stringify({ projects }) };
        }
        if (path === "/api/projects" && method === "POST") {
          return {
            status: 409,
            text: JSON.stringify({ error: { code: "project_exists", message: "taken" } }),
          };
        }
        if (method === "PUT") {
          puts.push(path);
          return { status: 200, text: "{}" };
        }
        return { status: 200, text: JSON.stringify(remoteTable()) };
      },
    };
    return { api, state, puts };
  }

  it("writes a Project the machine is still provisioning once it is listed", async () => {
    const machine = provisioningMachine();
    const outcome = await syncModelsToMachine({
      api: machine.api,
      projects: ["default_project"],
      loadLocal: async () => ({ models: [local()] }),
      pause: async () => {
        machine.state.pauses += 1;
        if (machine.state.pauses === 3) machine.state.ready = true;
      },
    });
    expect(outcome).toMatchObject({ kind: "synced", projects: ["default_project"], created: [] });
    expect(machine.puts).toEqual(["/api/projects/default_project/models"]);
  });

  it("refuses a Project still not listed after waiting, and writes nothing for it", async () => {
    const machine = provisioningMachine();
    const outcome = await syncModelsToMachine({
      api: machine.api,
      projects: ["default_project"],
      loadLocal: async () => ({ models: [local()] }),
      pause: async () => {
        machine.state.pauses += 1;
      },
    });
    expect(outcome).toMatchObject({
      kind: "synced",
      projects: [],
      refused: [{ projectId: "default_project", detail: expect.stringContaining("409") }],
    });
    expect(machine.puts).toEqual([]);
    expect(machine.state.pauses).toBeGreaterThan(0);
  });

  it("the channel giving out fails the sync as a whole — nothing after it would fare better", async () => {
    const api: MachineApi = {
      postBytes: async () => ({ status: 500, text: "" }),
      request: async (method, path) => {
        if (path === "/api/projects") {
          return { status: 200, text: JSON.stringify({ projects: [{ projectId: "a" }] }) };
        }
        if (method === "GET") throw new Error("the machine's server closed mid-answer");
        return { status: 200, text: "{}" };
      },
    };
    const outcome = await syncModelsToMachine({
      api,
      projects: ["a", "b"],
      loadLocal: async () => ({ models: [local()] }),
    });
    expect(outcome).toEqual({ kind: "failed", detail: "the machine's server closed mid-answer" });
  });
});

describe("envSourced", () => {
  it("names exactly the values a row takes from this server's environment, and only those set here", () => {
    const found = envSourced(
      {
        models: [
          // No key and no base URL anywhere: the routed client's variable, set here.
          { provider: "openai", model_id: "gpt-5" },
          { provider: "myproxy", model_id: "gpt-5-proxy", client_type: "openai-chat" },
          // Its own key, and no OPENAI_BASE_URL here: nothing.
          { provider: "openai", model_id: "gpt-5-mini", api_key: "sk-own-0123456789" },
          // Its group's key, and no base URL: the routed client's ANTHROPIC_BASE_URL, set here.
          { provider: "anthropic", model_id: "claude-opus-5" },
          // No key, and DEEPSEEK_API_KEY is not set here: it does not run here either.
          { provider: "deepseek", model_id: "deepseek-v4-flash" },
          // The client's own default endpoint from the file: its key variable, and its requests
          // go there, not to `*_BASE_URL`.
          { provider: "openai", model_id: "gpt-5-own", base_url: "https://api.openai.com/v1" },
          // Any other base URL from the file — the row's own or its group's — reads nothing:
          // MMSP refuses it keyless, and a key from the file goes there.
          { provider: "custom", model_id: "gpt-5", base_url: "https://gw.example.com/v1" },
          { provider: "gateway", model_id: "claude-opus-5", api_key: "sk-gw-0123456789" },
        ],
        providers: {
          anthropic: { api_key: "sk-ant-group-0123456789" },
          gateway: { base_url: "https://gw.example.com/v1", client_type: "ant-messages" },
        },
      },
      {
        OPENAI_API_KEY: "sk-env-0123456789",
        ANTHROPIC_API_KEY: "sk-ant-env-0123456789",
        ANTHROPIC_BASE_URL: "https://proxy.example.com",
        DEEPSEEK_API_KEY: "  ",
      },
    );
    expect(found).toEqual([
      { provider: "openai", modelId: "gpt-5", variable: "OPENAI_API_KEY" },
      { provider: "myproxy", modelId: "gpt-5-proxy", variable: "OPENAI_API_KEY" },
      { provider: "anthropic", modelId: "claude-opus-5", variable: "ANTHROPIC_BASE_URL" },
      { provider: "openai", modelId: "gpt-5-own", variable: "OPENAI_API_KEY" },
    ]);
  });
});

describe("machineApi", () => {
  it("rejects, rather than hangs, when the machine closes the answer before its body", async () => {
    // Headers, part of a body, then the socket closes: `end` never fires, `close` does.
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json", "content-length": "100" });
      res.write('{"partial":');
      setTimeout(() => res.socket?.destroy(), 20);
    });
    const port = await new Promise<number>((resolve) =>
      server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)),
    );
    try {
      const api = machineApi(new http.Agent(), port, "penguin_session=x");
      await expect(api.request("GET", "/api/projects")).rejects.toThrow(
        /closed mid-answer|socket hang up|aborted/,
      );
    } finally {
      server.close();
    }
  });
});

describe("syncModelsToMachine, against a running server", () => {
  it("lands our key on it and leaves its own entry intact", async () => {
    const machine = await createTestApp();
    const { server, port } = await listening(machine.app.fetch);
    try {
      await machine.deps.projectConfigService.updateModels("default_project", {
        models: [
          { provider: "anthropic", modelId: "claude-opus-5", apiKey: "sk-theirs-9876543210" },
        ],
      });

      const login = await post(port, "/api/auth/login", {
        userId: "admin",
        password: machine.adminPassword,
      });
      expect(login.status).toBe(200);
      const cookie = login.setCookie.map((line) => line.split(";")[0]?.trim() ?? "").join("; ");

      const outcome = await syncModelsToMachine({
        api: machineApi(new http.Agent(), port, cookie),
        projects: ["default_project"],
        loadLocal: async (projectId) =>
          projectId === "default_project"
            ? { models: [local({ api_key: "sk-ours-0123456789" })] }
            : null,
      });
      expect(outcome).toEqual({
        kind: "synced",
        projects: ["default_project"],
        created: [],
        refused: [],
        skipped: [],
      });

      const config = await machine.deps.projectConfigService.loadConfig("default_project");
      const ours = config.models.find((m) => m.model_id === "deepseek-v4-flash");
      const theirs = config.models.find((m) => m.model_id === "claude-opus-5");
      expect(ours?.api_key).toBe("sk-ours-0123456789");
      expect(theirs?.api_key).toBe("sk-theirs-9876543210");
    } finally {
      server.close();
      await machine.cleanup();
    }
  });

  it("lands a group key and a bare model of the user's on it, with no row of ours keyed", async () => {
    const machine = await createTestApp();
    const { server, port } = await listening(machine.app.fetch);
    try {
      const login = await post(port, "/api/auth/login", {
        userId: "admin",
        password: machine.adminPassword,
      });
      const cookie = login.setCookie.map((line) => line.split(";")[0]?.trim() ?? "").join("; ");

      const outcome = await syncModelsToMachine({
        api: machineApi(new http.Agent(), port, cookie),
        projects: ["default_project"],
        // What a Project looks like once its keys live on its groups: no row carries one.
        loadLocal: async () => ({
          models: [{ provider: "openrouter", model_id: "acme/hand-added" }],
          providers: { openrouter: { api_key: "sk-or-group-0123456789" } },
        }),
      });
      expect(outcome).toMatchObject({ kind: "synced", projects: ["default_project"] });

      const config = await machine.deps.projectConfigService.loadConfig("default_project");
      expect(config.providers?.openrouter?.api_key).toBe("sk-or-group-0123456789");
      expect(config.models.find((m) => m.model_id === "acme/hand-added")).toEqual({
        provider: "openrouter",
        model_id: "acme/hand-added",
      });
    } finally {
      server.close();
      await machine.cleanup();
    }
  });

  it("leaves out an entry the machine refuses by name, with the pointer to it, and lands the rest", async () => {
    const machine = await createTestApp();
    const { server, port } = await listening(machine.app.fetch);
    try {
      const login = await post(port, "/api/auth/login", {
        userId: "admin",
        password: machine.adminPassword,
      });
      const cookie = login.setCookie.map((line) => line.split(";")[0]?.trim() ?? "").join("; ");
      // Penguin Go carries only its built-in models; this id is none of them.
      const handAdded = { provider: "penguin-go", model_id: "gemini-9.9-not-a-preset" };

      const outcome = await syncModelsToMachine({
        api: machineApi(new http.Agent(), port, cookie),
        projects: ["default_project"],
        loadLocal: async () => ({
          models: [handAdded, local({ api_key: "sk-ours-0123456789" })],
          defaultModel: handAdded,
        }),
      });
      expect(outcome).toMatchObject({
        kind: "synced",
        projects: ["default_project"],
        refused: [],
        skipped: [
          {
            projectId: "default_project",
            provider: "penguin-go",
            modelId: "gemini-9.9-not-a-preset",
            code: "model_not_addable",
          },
        ],
      });

      // A hand-added id is not one of our built-in models: the far side's own reason stands.
      expect(outcome.kind === "synced" && outcome.skipped[0]).not.toHaveProperty("builtInHere");

      const config = await machine.deps.projectConfigService.loadConfig("default_project");
      expect(config.models.some((m) => m.model_id === "gemini-9.9-not-a-preset")).toBe(false);
      expect(config.models.find((m) => m.model_id === "deepseek-v4-flash")?.api_key).toBe(
        "sk-ours-0123456789",
      );
      expect(config.default_model?.model_id).not.toBe("gemini-9.9-not-a-preset");
    } finally {
      server.close();
      await machine.cleanup();
    }
  });

  it("marks a built-in model of ours that a machine on an older build refuses as not addable", async () => {
    // An older build's catalog does not list a row this one ships, so its PUT refuses that row
    // by name exactly as it refuses a hand-added id.
    expect(catalogEntryFor("deepseek", "deepseek-v4-flash")).toBeDefined();
    const refuse = new Set(["deepseek/deepseek-v4-flash", "deepseek/deepseek-hand-added"]);
    const api: MachineApi = {
      postBytes: async () => ({ status: 500, text: "" }),
      request: async (method, path, body) => {
        if (path === "/api/projects") {
          return { status: 200, text: JSON.stringify({ projects: [{ projectId: "p1" }] }) };
        }
        if (method === "GET") return { status: 200, text: JSON.stringify(remoteTable()) };
        const sent = (body as ModelsUpdateRequest).models.find((m) =>
          refuse.has(`${m.provider}/${m.modelId}`),
        );
        if (sent === undefined) return { status: 200, text: "{}" };
        const details = { provider: sent.provider, modelId: sent.modelId };
        return {
          status: 400,
          text: JSON.stringify({
            error: { code: "model_not_addable", message: "cannot be added", details },
          }),
        };
      },
    };

    const outcome = await syncModelsToMachine({
      api,
      projects: ["p1"],
      loadLocal: async () => ({
        models: [local(), local({ model_id: "deepseek-hand-added" })],
      }),
    });
    expect(outcome).toMatchObject({ kind: "synced", projects: ["p1"], refused: [] });
    expect(outcome.kind === "synced" && outcome.skipped).toEqual([
      {
        projectId: "p1",
        provider: "deepseek",
        modelId: "deepseek-v4-flash",
        code: "model_not_addable",
        reason: "cannot be added",
        builtInHere: true,
      },
      {
        projectId: "p1",
        provider: "deepseek",
        modelId: "deepseek-hand-added",
        code: "model_not_addable",
        reason: "cannot be added",
      },
    ]);
  });

  it("creates the Project over there under the same id, and it works", async () => {
    const machine = await createTestApp();
    const { server, port } = await listening(machine.app.fetch);
    try {
      const login = await post(port, "/api/auth/login", {
        userId: "admin",
        password: machine.adminPassword,
      });
      const cookie = login.setCookie.map((line) => line.split(";")[0]?.trim() ?? "").join("; ");

      const outcome = await syncModelsToMachine({
        api: machineApi(new http.Agent(), port, cookie),
        projects: ["field_work"],
        loadLocal: async () => ({
          models: [local({ api_key: "sk-ours-0123456789" })],
          defaultModel: { provider: "deepseek", model_id: "deepseek-v4-flash" },
          name: "Field work",
        }),
      });
      expect(outcome).toEqual({
        kind: "synced",
        projects: ["field_work"],
        created: ["field_work"],
        refused: [],
        skipped: [],
      });

      const listed = await machine.deps.projectService.listProjects("admin");
      expect(listed.find((entry) => entry.projectId === "field_work")?.name).toBe("Field work");
      expect((await machine.deps.agentService.listAgents("field_work")).length).toBeGreaterThan(0);

      const config = await machine.deps.projectConfigService.loadConfig("field_work");
      expect(config.default_model).toEqual({ provider: "deepseek", model_id: "deepseek-v4-flash" });
      expect(config.models.find((m) => m.model_id === "deepseek-v4-flash")?.api_key).toBe(
        "sk-ours-0123456789",
      );
    } finally {
      server.close();
      await machine.cleanup();
    }
  });
  it("hands the machine our tool-model bindings, and theirs that we do not hold are unbound", async () => {
    const machine = await createTestApp();
    const { server, port } = await listening(machine.app.fetch);
    try {
      const login = await post(port, "/api/auth/login", {
        userId: "admin",
        password: machine.adminPassword,
      });
      const cookie = login.setCookie.map((line) => line.split(";")[0]?.trim() ?? "").join("; ");
      const image = { provider: "deepseek", model_id: "deepseek-v4-flash" };
      const sync = (toolModels: LocalModels["toolModels"]) =>
        syncModelsToMachine({
          api: machineApi(new http.Agent(), port, cookie),
          projects: ["tools_project"],
          loadLocal: async () => ({ models: [local()], ...(toolModels ? { toolModels } : {}) }),
        });

      expect(await sync({ t2i: image, t2s: image })).toMatchObject({ kind: "synced" });
      expect(await machine.deps.projectConfigService.getToolModels("tools_project")).toEqual({
        t2i: { provider: "deepseek", modelId: "deepseek-v4-flash" },
        t2s: { provider: "deepseek", modelId: "deepseek-v4-flash" },
      });

      expect(await sync({ t2i: image })).toMatchObject({ kind: "synced" });
      expect(await machine.deps.projectConfigService.getToolModels("tools_project")).toEqual({
        t2i: { provider: "deepseek", modelId: "deepseek-v4-flash" },
      });
    } finally {
      server.close();
      await machine.cleanup();
    }
  });

  it("omits an unused legacy unsupported group clientType while preserving credentials", () => {
    const emptyRemote: ModelsResponse = { models: [], providers: {} };
    const pinned = planModelSync(
      {
        models: [{ provider: "my-lab", model_id: "m1", client_type: "openai-responses" }],
        providers: {
          "my-lab": {
            base_url: "https://lab.example/v1",
            api_key: "sk-lab",
            client_type: "legacy-wire",
          },
        },
      },
      emptyRemote,
    );
    expect(pinned.providers).toEqual({
      "my-lab": { baseUrl: "https://lab.example/v1", apiKey: "sk-lab" },
    });

    const inherited = planModelSync(
      {
        models: [{ provider: "my-lab", model_id: "m2" }],
        providers: {
          "my-lab": { base_url: "https://lab.example/v1", client_type: "legacy-wire" },
        },
      },
      emptyRemote,
    );
    expect(inherited.providers).toEqual({
      "my-lab": { baseUrl: "https://lab.example/v1", clientType: "legacy-wire" },
    });
  });
});
