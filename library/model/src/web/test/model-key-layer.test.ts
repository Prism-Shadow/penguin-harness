// @vitest-environment jsdom
/**
 * Where a model's key is changed when a request failed over it (features/models/model-key-layer.tsx),
 * asked for from any page.
 *
 * - Given the model uses its group's key, when the key is asked for, then the group's settings open
 *   over the page the person is on, and a key saved there reaches the group.
 * - Given the model has a key of its own, or its own settings are asked for, then the Models page
 *   opens on that model.
 * - Given a member, who can change neither, then a toast says who can, over the page they are on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { MemoryRouter, useLocation } from "react-router";
import type { ModelInfo, ModelsResponse, ProjectSummary } from "@prismshadow/penguin-server/api";
import {
  AuthProvider,
  LocaleProvider,
  ProjectProvider,
  ThemeProvider,
  en,
  requestModelSettings,
  setActiveStrings,
  zh,
} from "@prismshadow/penguin-web/internal";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";
import { ModelKeyLayer } from "@prismshadow/penguin-library-model/web/models/model-key-layer";
import { modelEditPath } from "@prismshadow/penguin-library-model/web/connect-link";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import {
  button,
  click,
  dialogs,
  field,
  mount,
  run,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const MODEL = { provider: "deepseek", modelId: "deepseek-chat" };
let at = "";

/** The layer over a chat, in a Project where the person has `role` and the model `credential`. */
async function overChat(role: ProjectSummary["role"], credential?: ModelInfo["credential"]) {
  const table: ModelsResponse = {
    providers: { deepseek: { apiKeyMasked: "sk-w…rong" } },
    models: [
      {
        ...MODEL,
        contextWindow: 128000,
        isDefault: true,
        effective: {
          baseUrlSource: "provider",
          clientTypeSource: "provider",
          apiKeySource: credential === undefined ? "provider" : "model",
        },
        ...(credential !== undefined ? { credential } : {}),
      },
    ],
    defaultModel: MODEL,
  };
  const project: ProjectSummary = {
    projectId: "p1",
    name: "P1",
    role,
    ownerUserId: "admin",
    createdAt: "2026-01-01T00:00:00Z",
  };
  const fake = stubFetch((req) => {
    if (req.path === "/api/me") return json(ADMIN_ME);
    if (req.path === "/api/me/prefs") return json({ prefs: {} });
    if (req.path === "/api/projects") return json({ projects: [project] });
    if (req.path === "/api/projects/p1/models") return json(table);
    if (req.path === "/api/projects/p1/models/providers/deepseek") return json(table);
    return apiError(404, "not_found");
  });
  const Where = () => {
    const { pathname, search } = useLocation();
    at = pathname + search;
    return null;
  };
  await mount(
    h(
      MemoryRouter,
      { initialEntries: ["/chat/s1"] },
      h(
        LocaleProvider,
        null,
        h(
          ThemeProvider,
          null,
          h(AuthProvider, null, h(ProjectProvider, null, h(ModelKeyLayer), h(Where))),
        ),
      ),
    ),
  );
  await waitFor(() => fake.requests.some((req) => req.path === "/api/projects"));
  return fake;
}

let said: ReturnType<typeof hearToasts>;

beforeEach(() => {
  said = hearToasts();
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  setActiveStrings(en);
});
afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  setActiveStrings(zh);
  vi.unstubAllGlobals();
});

describe("a model's key, asked for from a conversation", () => {
  it("opens the group's settings over the conversation, and saves the new key", async () => {
    const { requests } = await overChat("owner");
    requestModelSettings({ ...MODEL, what: "key" });
    await waitFor(() => dialogs().length === 1);
    expect(at).toBe("/chat/s1");
    await type(field(en.models.apiKey), "sk-good");
    await click(button(en.common.save));
    await waitFor(() => requests.some((req) => req.method === "PUT"));
    expect(requests.find((req) => req.path.endsWith("/providers/deepseek"))?.body).toEqual({
      apiKey: "sk-good",
    });
    await waitFor(() => dialogs().length === 0);
    expect(at).toBe("/chat/s1");
  });

  it("opens another provider's settings without the key typed for the first", async () => {
    await overChat("owner");
    requestModelSettings({ ...MODEL, what: "key" });
    await waitFor(() => dialogs().length === 1);
    await type(field(en.models.apiKey), "sk-for-deepseek");
    await run(() => requestModelSettings({ provider: "openai", modelId: "gpt-6", what: "key" }));
    await waitFor(() => dialogs()[0]?.textContent?.includes("OpenAI") === true);
    expect(field(en.models.apiKey).value).toBe("");
  });

  it.each<[string, ProjectSummary["role"], ModelInfo["credential"], "key" | "model"]>([
    ["the model has a key of its own", "owner", { apiKeyMasked: "sk-o…1111" }, "key"],
    ["the model's settings are asked for", "owner", undefined, "model"],
  ])("opens the Models page on the model when %s", async (_, role, credential, what) => {
    await overChat(role, credential);
    requestModelSettings({ ...MODEL, what });
    await waitFor(() => at !== "/chat/s1");
    expect(at).toBe(modelEditPath(MODEL.provider, MODEL.modelId));
    expect(dialogs()).toHaveLength(0);
  });

  it.each(["key", "model"] as const)("tells a member who can change it (%s)", async (what) => {
    await overChat("member");
    requestModelSettings({ ...MODEL, what });
    await waitFor(() => said.length > 0);
    expect(said).toEqual([["error", en.errors.modelsOwnerOnly]]);
    expect(at).toBe("/chat/s1");
    expect(dialogs()).toHaveLength(0);
  });
});
