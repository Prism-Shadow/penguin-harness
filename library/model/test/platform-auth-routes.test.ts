/**
 * The Penguin Go key-authorization routes (src/platform-auth-routes.ts) as plain factories,
 * behind a stub of the auth middleware with a fake PlatformAuth.
 *
 * - A start answers 201 with the flow handle; a sync answers the models table with the
 *   platform's counts, and only a sync that changed something runs the credentials follow-up.
 * - A malformed flow id is the same 404 on every route as an unknown one; the status answer
 *   never carries the internal `changed` flag; a cancel answers `{ ok: true }`.
 */
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { platformAuthRoutes } from "../src/platform-auth-routes.js";
import type { PlatformAuthRouteDeps } from "../src/platform-auth-routes.js";
import type { PlatformAuth } from "../src/platform-auth-service.js";
import {
  FakeChannels,
  fakeSessions,
  RecordingAccess,
  testUser,
  USER_ID,
} from "./routes-helpers.js";

const PROJECT = "default_project";

/** A PlatformAuth double: every call answers the script and is recorded. */
function fakePlatformAuth(): PlatformAuth & {
  calls: { method: string; args: unknown }[];
} {
  const calls: { method: string; args: unknown }[] = [];
  return {
    calls,
    start: async (input: unknown) => {
      calls.push({ method: "start", args: input });
      return { flowId: "pf1", authorizeUrl: "https://go.example/authorize", expiresAt: "now" };
    },
    sync: async (projectId: string) => {
      calls.push({ method: "sync", args: projectId });
      return { added: 2, updated: 1, applied: 3 };
    },
    status: async (input: unknown) => {
      calls.push({ method: "status", args: input });
      return {
        status: "completed" as const,
        applied: 3,
        defaultOffer: { model: { provider: "penguin-go", modelId: "deepseek-v4.1-flash" } },
        changed: true,
      };
    },
    retryApply: async (input: unknown) => {
      calls.push({ method: "retryApply", args: input });
      return { status: "completed" as const, applied: 3 };
    },
    cancel: (input: unknown) => {
      calls.push({ method: "cancel", args: input });
    },
  };
}

function assemble() {
  const platformAuth = fakePlatformAuth();
  const channels = new FakeChannels(["s1"]);
  const invalidated: string[] = [];
  const synced: string[] = [];
  const deps: PlatformAuthRouteDeps = {
    machines: { syncConfigEverywhere: async (projectId: string) => void synced.push(projectId) },
    channels,
    manager: {
      invalidateProjectRuntimes: (projectId: string) => void invalidated.push(projectId),
    },
    projectConfigService: {
      getModels: async () => ({
        models: [
          {
            provider: "penguin-go",
            modelId: "go-x",
            isDefault: false,
            baseUrlSource: "none",
            clientTypeSource: "none",
            apiKeySource: "provider",
            effective: {
              baseUrlSource: "none",
              clientTypeSource: "none",
              apiKeySource: "provider",
            },
          },
        ],
        providers: {},
      }),
    },
    access: new RecordingAccess(),
    sessionsRepo: fakeSessions(["s1"]),
    platformAuth,
  };
  const app = new Hono<AppEnv>();
  app.onError(handleError);
  app.use("*", async (c, next) => {
    c.set("user", testUser());
    await next();
  });
  app.route("/api/projects/:projectId/platform-auth", platformAuthRoutes(deps));
  return { app, platformAuth, channels, invalidated, synced };
}

describe("the platform-auth routes", () => {
  it("starts a flow with 201 and the flow handle", async () => {
    const { app } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/platform-auth/start`, {
      method: "POST",
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      flowId: "pf1",
      authorizeUrl: "https://go.example/authorize",
      expiresAt: "now",
    });
  });

  it("syncs, answering the models table with the platform counts", async () => {
    const { app, invalidated, channels } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/platform-auth/sync`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      models: [
        {
          provider: "penguin-go",
          modelId: "go-x",
          isDefault: false,
          baseUrlSource: "none",
          clientTypeSource: "none",
          apiKeySource: "provider",
          effective: {
            baseUrlSource: "none",
            clientTypeSource: "none",
            apiKeySource: "provider",
          },
        },
      ],
      providers: {},
      added: 2,
      updated: 1,
    });
    // The sync changed rows, so the credentials follow-up ran.
    expect(invalidated).toEqual([PROJECT]);
    expect(channels.published.length).toBe(1);
  });

  it("answers a status without the internal changed flag, and runs the follow-up on a change", async () => {
    const { app, invalidated } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/platform-auth/pf1/status`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({
      status: "completed",
      applied: 3,
      defaultOffer: { model: { provider: "penguin-go", modelId: "deepseek-v4.1-flash" } },
    });
    expect("changed" in body).toBe(false);
    expect(invalidated).toEqual([PROJECT]);
  });

  it("answers a retry, without the changed flag", async () => {
    const { app, invalidated } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/platform-auth/pf1/retry`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({ status: "completed", applied: 3 });
    expect("changed" in body).toBe(false);
    // The retry reported no change: no follow-up.
    expect(invalidated).toEqual([]);
  });

  it("answers a malformed flow id as the same 404 as an unknown one", async () => {
    const { app, platformAuth } = assemble();
    for (const flow of ["not!a@flow", "a".repeat(129)]) {
      const status = await app.request(`/api/projects/${PROJECT}/platform-auth/${flow}/status`);
      expect(status.status).toBe(404);
    }
    expect(platformAuth.calls).toEqual([]);
  });

  it("cancels a flow with ok", async () => {
    const { app, platformAuth } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/platform-auth/pf1/cancel`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(platformAuth.calls).toEqual([
      { method: "cancel", args: { flowId: "pf1", projectId: PROJECT, userId: USER_ID } },
    ]);
  });
});
