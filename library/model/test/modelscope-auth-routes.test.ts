/**
 * The ModelScope key-authorization routes (src/modelscope-auth-routes.ts) as plain
 * factories, behind a stub of the auth middleware with a fake ModelScopeAuth. The routes
 * speak the same wire shapes as platform-auth's; the cases here are their own checks — the
 * same 404 for a malformed flow id, the status answer without the internal `changed` flag,
 * and the credentials follow-up only when something changed.
 */
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { modelScopeAuthRoutes } from "../src/modelscope-auth-routes.js";
import type { ModelScopeAuthRouteDeps } from "../src/modelscope-auth-routes.js";
import type { ModelScopeAuth } from "../src/modelscope-auth-service.js";
import type { ModelsRouteDeps } from "../src/models-routes.js";
import { FakeChannels, fakeSessions, RecordingAccess, USER_ID } from "./routes-helpers.js";

const PROJECT = "default_project";

/** A ModelScopeAuth double: every call answers the script and is recorded. */
function fakeModelScopeAuth(): ModelScopeAuth & {
  calls: { method: string; args: unknown }[];
} {
  const calls: { method: string; args: unknown }[] = [];
  return {
    calls,
    ensureFresh: async (input: unknown) => {
      calls.push({ method: "ensureFresh", args: input });
      return { changed: false };
    },
    start: async (input: unknown) => {
      calls.push({ method: "start", args: input });
      return {
        flowId: "ms1",
        authorizeUrl: "https://modelscope.example/authorize",
        expiresAt: "now",
      };
    },
    status: async (input: unknown) => {
      calls.push({ method: "status", args: input });
      return { status: "pending" as const };
    },
    retryApply: async (input: unknown) => {
      calls.push({ method: "retryApply", args: input });
      return { status: "completed" as const, applied: 1, changed: true };
    },
    cancel: (input: unknown) => {
      calls.push({ method: "cancel", args: input });
    },
  };
}

function assemble() {
  const modelScopeAuth = fakeModelScopeAuth();
  const channels = new FakeChannels(["s1"]);
  const invalidated: string[] = [];
  const synced: string[] = [];
  const deps: ModelScopeAuthRouteDeps = {
    machines: { syncConfigEverywhere: async (projectId: string) => void synced.push(projectId) },
    channels,
    manager: {
      invalidateProjectRuntimes: (projectId: string) => void invalidated.push(projectId),
    },
    projectConfigService: {
      getModels: async () => ({ models: [], providers: {} }),
    } as unknown as ModelsRouteDeps["projectConfigService"],
    access: new RecordingAccess(),
    sessionsRepo: fakeSessions(["s1"]),
    modelScopeAuth,
  };
  const app = new Hono<AppEnv>();
  app.onError(handleError);
  app.use("*", async (c, next) => {
    c.set("user", { userId: USER_ID } as never);
    await next();
  });
  app.route("/api/projects/:projectId/modelscope-auth", modelScopeAuthRoutes(deps));
  return { app, modelScopeAuth, channels, invalidated, synced };
}

describe("the modelscope-auth routes", () => {
  it("starts a flow with 201 and the flow handle", async () => {
    const { app } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/modelscope-auth/start`, {
      method: "POST",
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      flowId: "ms1",
      authorizeUrl: "https://modelscope.example/authorize",
      expiresAt: "now",
    });
  });

  it("answers a status without the internal changed flag, and runs no follow-up without a change", async () => {
    const { app, invalidated } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/modelscope-auth/ms1/status`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({ status: "pending" });
    expect("changed" in body).toBe(false);
    expect(invalidated).toEqual([]);
  });

  it("runs the follow-up on a retry that changed something", async () => {
    const { app, invalidated, channels, synced } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/modelscope-auth/ms1/retry`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "completed", applied: 1 });
    expect(invalidated).toEqual([PROJECT]);
    expect(synced).toEqual([PROJECT]);
    expect(channels.published).toEqual([
      { sessionId: "s1", event: { type: "credentials_updated" }, stream: "server_event" },
    ]);
  });

  it("answers a malformed flow id as the same 404 as an unknown one", async () => {
    const { app, modelScopeAuth } = assemble();
    for (const flow of ["not!a@flow", "a".repeat(129)]) {
      const status = await app.request(`/api/projects/${PROJECT}/modelscope-auth/${flow}/status`);
      expect(status.status).toBe(404);
    }
    expect(modelScopeAuth.calls).toEqual([]);
  });

  it("cancels a flow with ok", async () => {
    const { app, modelScopeAuth } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/modelscope-auth/ms1/cancel`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(modelScopeAuth.calls).toEqual([
      { method: "cancel", args: { flowId: "ms1", projectId: PROJECT, userId: USER_ID } },
    ]);
  });
});
