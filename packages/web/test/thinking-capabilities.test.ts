// @vitest-environment jsdom
/**
 * PRFC-0040 Web UI behavioural specification across the new-chat draft composer (`DraftView`) and
 * the model settings capability editor (`ModelsPage` / `ModelDialog`):
 *
 * - Given a new-chat draft with no Agent or Project thinking default, when the composer renders,
 *   then the thinking picker shows `Default`, picking a level stores it in `DraftCache` without
 *   calling `PUT .../agents/.../config`, `Use default` clears the draft override, and sending
 *   includes `thinkingLevel` on `POST .../sessions` only when an explicit draft choice is set.
 * - Given a draft with a local thinking pick, when the user switches the draft model, then a
 *   positive pick clamps to the target model's `thinkingLevels`, `"none"` clears back to unpinned
 *   when the target lacks `"none"`, and switching to a `[]` model disables the thinking picker.
 * - Given `ModelsPage`'s `ModelDialog`, when an existing model is edited without touching its
 *   thinking checkboxes, then `thinkingLevels` is omitted from `PUT /api/projects/:p/models`;
 *   toggling checkboxes writes canonically ordered `thinkingLevels` (including `[]`), and clicking
 *   `Reset to protocol default` on a row with `configuredThinkingLevels` sends `thinkingLevels: null`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import type {
  ModelInfo,
  ModelsResponse,
  ModelsUpdateRequest,
  ProjectSummary,
} from "@prismshadow/penguin-server/api";
import { toastStore } from "@prismshadow/penguin-ui";
import { draftKey, loadDraft } from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import { ModelsPage } from "@prismshadow/penguin-library-model/web/models/models-page";
import { S } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import { AuthProvider } from "../src/state/auth";
import { LocaleProvider } from "../src/state/locale";
import { ProjectProvider } from "../src/state/project";
import { ThemeProvider } from "../src/state/theme";
import { ADMIN_ME } from "./helpers/admin-settings";
import { whereIs } from "./helpers/agent-app";
import {
  button,
  click,
  dialogs,
  field,
  hasButton,
  mount,
  type,
  unmountAll,
  waitFor,
} from "./helpers/dom";
import { AGENT_ID, PROJECT_ID, draftWorld, mountDraft } from "./helpers/draft-world";
import { apiError, json, stubFetch } from "./helpers/fetch";

vi.mock("../test/socket-stand-in", async (importActual) => {
  const actual = await importActual<typeof import("../src/api/socket")>();
  const { socketWorld } = await import("./helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

const DRAFT_KEY = draftKey(ADMIN_ME.user.userId, PROJECT_ID);

beforeEach(() => toastStore.setState({ items: [] }));
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  sessionStorage.clear();
});

const thinkingTrigger = () => button(S.chat.thinkingLevel);
const modelTrigger = () => button(S.chat.chooseModel);
const sendButton = () => button(S.chat.send);
const composer = () => document.querySelector("textarea")!;

async function pickModel(name: string) {
  await click(modelTrigger());
  await waitFor(() => dialogs().length > 0);
  const row = [...document.querySelectorAll<HTMLButtonElement>('[role="option"] button')].find(
    (el) => el.textContent?.includes(name),
  )!;
  await click(row);
}

const DRAFT_MODELS: ModelsResponse = {
  providers: {},
  defaultModel: { provider: "custom", modelId: "toggle-wide" },
  models: [
    {
      provider: "custom",
      modelId: "toggle-wide",
      displayName: "Toggle Wide",
      contextWindow: 200_000,
      thinkingLevels: ["none", "low", "medium", "high", "xhigh"],
      supportsThinkingOff: true,
      credential: { apiKeyMasked: "sk-•••1" },
      effective: { baseUrlSource: "model", clientTypeSource: "model", apiKeySource: "model" },
      isDefault: true,
    },
    {
      provider: "custom",
      modelId: "mandatory-capped",
      displayName: "Mandatory Capped",
      contextWindow: 200_000,
      thinkingLevels: ["low", "medium", "high"],
      supportsThinkingOff: false,
      credential: { apiKeyMasked: "sk-•••2" },
      effective: { baseUrlSource: "model", clientTypeSource: "model", apiKeySource: "model" },
      isDefault: false,
    },
    {
      provider: "custom",
      modelId: "plain-chat",
      displayName: "Plain Chat",
      contextWindow: 128_000,
      thinkingLevels: [],
      supportsThinkingOff: false,
      credential: { apiKeyMasked: "sk-•••3" },
      effective: { baseUrlSource: "model", clientTypeSource: "model", apiKeySource: "model" },
      isDefault: false,
    },
  ],
};

describe("DraftView local thinking scoping & clamping", () => {
  it("keeps draft thinking picks local (zero PUT agent config), supports Use default, and sends thinkingLevel on Session create", async () => {
    const world = draftWorld({
      models: DRAFT_MODELS,
      extra: (req) => {
        if (
          req.path === `/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/config` &&
          req.method === "GET"
        ) {
          return json({ config: {} });
        }
        return undefined;
      },
    });
    const router = await mountDraft();
    await waitFor(() => composer() !== null && thinkingTrigger().textContent !== "…");

    // Unconfigured Agent + Project displays `Default`.
    expect(thinkingTrigger().textContent).toContain(S.chat.thinkingDefault);

    // Picking `"high"` updates DraftCache and never calls PUT .../agents/.../config.
    await click(thinkingTrigger());
    await click(button("high"));
    expect(thinkingTrigger().textContent).toContain("high");
    expect(loadDraft(DRAFT_KEY).thinkingLevel).toBe("high");
    expect(
      world.fetch.requests.filter(
        (r) => r.method === "PUT" && r.path.includes(`/agents/${AGENT_ID}/config`),
      ),
    ).toEqual([]);

    // `Use default` clears the draft override back to `Default`.
    await click(thinkingTrigger());
    await click(button(S.chat.thinkingResetToDefault));
    expect(thinkingTrigger().textContent).toContain(S.chat.thinkingDefault);
    expect(loadDraft(DRAFT_KEY).thinkingLevel).toBeUndefined();

    // Pick `"none"` and send -> `POST .../sessions` carries `thinkingLevel: "none"`.
    await click(thinkingTrigger());
    await click(button("none"));
    await type(composer(), "Fast check");
    await waitFor(() => hasButton(S.chat.send) && !sendButton().disabled, 40);
    await click(sendButton());
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);

    expect(world.creates()).toHaveLength(1);
    expect((world.creates()[0]!.body as { thinkingLevel?: string }).thinkingLevel).toBe("none");
  });

  it("clamps positive draft picks on model switch, clears incompatible 'none', and disables on [] models", async () => {
    draftWorld({
      models: DRAFT_MODELS,
      extra: (req) => {
        if (
          req.path === `/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/config` &&
          req.method === "GET"
        ) {
          return json({ config: {} });
        }
        return undefined;
      },
    });
    await mountDraft();
    await waitFor(() => composer() !== null && thinkingTrigger().textContent !== "…");

    // Pick `"none"` on `Toggle Wide`, then switch draft model to `Mandatory Capped` (`["low", "medium", "high"]`):
    // `"none"` clears back to unpinned `Default`.
    await click(thinkingTrigger());
    await click(button("none"));
    expect(loadDraft(DRAFT_KEY).thinkingLevel).toBe("none");

    await pickModel("Mandatory Capped");
    await waitFor(() => loadDraft(DRAFT_KEY).thinkingLevel === undefined);
    expect(thinkingTrigger().textContent).toContain(S.chat.thinkingDefault);

    // Switch back to `Toggle Wide`, pick `"xhigh"`, then switch to `Mandatory Capped` -> clamps to `"high"`.
    await pickModel("Toggle Wide");
    await click(thinkingTrigger());
    await click(button("xhigh"));
    expect(loadDraft(DRAFT_KEY).thinkingLevel).toBe("xhigh");

    await pickModel("Mandatory Capped");
    await waitFor(() => loadDraft(DRAFT_KEY).thinkingLevel === "high");
    expect(thinkingTrigger().textContent).toContain("high");

    // Switch to `Plain Chat` (`thinkingLevels: []`) -> thinking control is disabled and draft pick clears.
    await pickModel("Plain Chat");
    await waitFor(() => thinkingTrigger().disabled === true);
    expect(loadDraft(DRAFT_KEY).thinkingLevel).toBeUndefined();
  });
});

describe("ModelsPage ModelDialog thinking capability editor", () => {
  const PROJECT: ProjectSummary = {
    projectId: "p1",
    name: "P1",
    role: "owner",
    ownerUserId: "admin",
    createdAt: "2026-01-01T00:00:00Z",
  };

  function openDialogWorld(initialModels: ModelInfo[]) {
    let table: ModelsResponse = { providers: {}, models: initialModels };
    const puts: ModelsUpdateRequest[] = [];
    stubFetch((req) => {
      if (req.path === "/api/me") return json(ADMIN_ME);
      if (req.path === "/api/projects") return json({ projects: [PROJECT] });
      if (req.path === "/api/projects/p1/agents") return json({ agents: [] });
      if (req.path === "/api/projects/p1/usage/model-totals") return json({ totals: [] });
      if (req.path === "/api/projects/p1/models" && req.method === "GET") return json(table);
      if (req.path === "/api/projects/p1/models" && req.method === "PUT") {
        const body = req.body as ModelsUpdateRequest;
        puts.push(body);
        return json(table);
      }
      return apiError(404, "not_found");
    });
    return { puts };
  }

  const card = (name: string) =>
    [...document.querySelectorAll<HTMLElement>("button span.font-medium")]
      .find((s) => s.textContent === name)
      ?.closest("button") ?? undefined;

  async function mountModels(models: ModelInfo[]) {
    vi.stubGlobal("matchMedia", (media: string) => ({
      matches: false,
      media,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }));
    const server = openDialogWorld(models);
    await mount(
      h(
        MemoryRouter,
        null,
        h(
          LocaleProvider,
          null,
          h(
            ThemeProvider,
            null,
            h(AuthProvider, null, h(ProjectProvider, null, h(ModelsPage), h(UnsavedPrompt))),
          ),
        ),
      ),
    );
    const searchSelector = `input[placeholder="${en.models.searchPlaceholder}"]`;
    await waitFor(() => document.querySelector(searchSelector) !== null);
    await type(document.querySelector<HTMLInputElement>(searchSelector)!, "atlas");
    await waitFor(() => card("Atlas") !== undefined);
    return server;
  }

  it("omits thinkingLevels when untouched, writes canonical thinkingLevels when edited, and sends null on reset", async () => {
    const baseModel: ModelInfo = {
      provider: "custom",
      modelId: "atlas-1",
      displayName: "Atlas",
      contextWindow: 128_000,
      clientType: "openai-responses",
      thinkingLevels: [],
      supportsThinkingOff: false,
      credential: { baseUrl: "https://atlas.example/v1" },
      effective: { baseUrlSource: "model", clientTypeSource: "model", apiKeySource: "none" },
      isDefault: false,
    };

    // 1. Editing display name without touching thinking checkboxes omits `thinkingLevels`.
    const server1 = await mountModels([baseModel]);
    await click(card("Atlas")!);
    await waitFor(() => dialogs().length === 1);
    await type(field(en.models.displayName), "Atlas Renamed");
    await click(button(en.common.save));
    await waitFor(() => server1.puts.length === 1);
    expect("thinkingLevels" in server1.puts[0]!.models[0]!).toBe(false);
    await unmountAll();

    // 2. Opting in on a custom `openai-responses` model (baseline `[]`): toggling `"high"` and
    // `"low"` on inside Details writes canonical `["low", "high"]`.
    const server2 = await mountModels([baseModel]);
    await click(card("Atlas")!);
    await waitFor(() => dialogs().length === 1);
    await click(button(en.models.details));

    const checkboxFor = (tier: string) => {
      const labelText = en.chat.thinkingLevelMenuName(
        en.chat.thinkingLevelNames[tier] ?? tier,
        tier,
      );
      return [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find(
        (cb) => cb.closest("label")?.textContent?.trim() === labelText,
      )!;
    };
    await click(checkboxFor("high"));
    await click(checkboxFor("low"));
    await click(button(en.common.save));
    await waitFor(() => server2.puts.length === 1);
    expect(server2.puts[0]!.models[0]!.thinkingLevels).toEqual(["low", "high"]);
    await unmountAll();

    // 3. On a row with `configuredThinkingLevels`, clicking `Reset to protocol default` sends `thinkingLevels: null`.
    const configuredModel: ModelInfo = {
      ...baseModel,
      thinkingLevels: ["none", "low", "high"],
      configuredThinkingLevels: ["none", "low", "high"],
      supportsThinkingOff: true,
    };
    const server3 = await mountModels([configuredModel]);
    await click(card("Atlas")!);
    await waitFor(() => dialogs().length === 1);
    await click(button(en.models.details));
    await click(button(en.models.thinkingLevelsReset));
    await click(button(en.common.save));
    await waitFor(() => server3.puts.length === 1);
    expect(server3.puts[0]!.models[0]!.thinkingLevels).toBeNull();
  });
});
