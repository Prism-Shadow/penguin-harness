/**
 * Giving a machine the Model credentials its Agents need (machines/models-sync.ts), against a
 * real server: this half boots the whole app — the machine's own config service, projects and
 * auth — and drives `syncModelsToMachine` over a listening socket, so what lands is read back
 * through the app's own config. The sync's logic against a scripted machine stays with the
 * machines domain, in library/machine/test/machines-models-sync.test.ts.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { serve } from "@hono/node-server";
import type { ModelEntry } from "@prismshadow/penguin-core";
import type { ModelsResponse, ModelsUpdateRequest } from "../src/api/types.js";
import { syncModelsToMachine } from "@prismshadow/penguin-library-machine/models-sync";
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
});
