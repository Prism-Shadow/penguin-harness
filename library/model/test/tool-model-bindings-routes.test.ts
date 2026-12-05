/**
 * The tool-model bindings routes (src/tool-model-bindings-routes.ts) as plain factories,
 * behind a stub of the auth middleware with a fake bindings service.
 *
 * - GET serves the declared bindings to any member; PATCH is owner-only, takes a binding
 *   key and a paired reference or null, and tells the caller's hook after the write.
 * - A key the grammar refuses is a 400, and so is a model that is neither the pair nor null.
 */
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { toolModelBindingRoutes } from "../src/tool-model-bindings-routes.js";
import type { ToolModelBindingRouteDeps } from "../src/tool-model-bindings-routes.js";
import type { ToolModelBindings } from "../src/tool-model-bindings.js";
import { RecordingAccess, USER_ID } from "./routes-helpers.js";

const PROJECT = "default_project";

/** A ToolModelBindings double: list answers the stored script, set records the call. */
function fakeBindings(): ToolModelBindings & {
  sets: { projectId: string; key: string; model: unknown }[];
} {
  const sets: { projectId: string; key: string; model: unknown }[] = [];
  const declared = {
    key: "web-search",
    title: { en: "Web search", zh: "网页搜索" },
    package: "@penguin/web-search",
    candidates: [],
  };
  return {
    sets,
    list: async () => [declared],
    get: async () => undefined,
    set: async (
      projectId: string,
      key: string,
      model: { provider: string; modelId: string } | null,
    ) => {
      sets.push({ projectId, key, model });
      return [model === null ? declared : { ...declared, model }];
    },
    testRequest: () => undefined,
  };
}

function assemble() {
  const bindings = fakeBindings();
  const changed: string[] = [];
  const deps: ToolModelBindingRouteDeps = {
    bindings,
    access: new RecordingAccess(),
    changed: (projectId: string) => void changed.push(projectId),
  };
  const app = new Hono<AppEnv>();
  app.onError(handleError);
  app.use("*", async (c, next) => {
    c.set("user", { userId: USER_ID } as never);
    await next();
  });
  app.route("/api/projects/:projectId/models/tool-bindings", toolModelBindingRoutes(deps));
  return { app, bindings, changed };
}

describe("the tool-model bindings routes", () => {
  it("lists the declared bindings to a member", async () => {
    const { app } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/models/tool-bindings`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      bindings: [
        {
          key: "web-search",
          title: { en: "Web search", zh: "网页搜索" },
          package: "@penguin/web-search",
          candidates: [],
        },
      ],
    });
  });

  it("binds a key for the owner and answers the list, telling the change hook", async () => {
    const { app, changed } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/models/tool-bindings`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        key: "web-search",
        model: { provider: "deepseek", modelId: "deepseek-chat" },
      }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      bindings: [
        {
          key: "web-search",
          title: { en: "Web search", zh: "网页搜索" },
          package: "@penguin/web-search",
          candidates: [],
          model: { provider: "deepseek", modelId: "deepseek-chat" },
        },
      ],
    });
    expect(changed).toEqual([PROJECT]);
  });

  it("unbinds with a null model, passing the null through", async () => {
    const { app, bindings } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/models/tool-bindings`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "web-search", model: null }),
    });
    expect(res.status).toBe(200);
    expect(bindings.sets).toEqual([{ projectId: PROJECT, key: "web-search", model: null }]);
  });

  it("refuses a key the binding grammar does not take", async () => {
    const { app, changed } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/models/tool-bindings`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "Not_A_Binding", model: null }),
    });
    expect(res.status).toBe(400);
    expect(changed).toEqual([]);
  });

  it("refuses a model that is neither the pair nor null", async () => {
    const { app, changed } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/models/tool-bindings`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "web-search", model: "deepseek-chat" }),
    });
    expect(res.status).toBe(400);
    expect(changed).toEqual([]);
  });
});
