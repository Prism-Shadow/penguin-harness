// @vitest-environment jsdom
/**
 * A group's settings dialog (the models feature's provider-settings-dialog.tsx) under the settings
 * commit model, driven the way a user drives it, and what it shows. (provider-settings.test.ts
 * holds what a save sends.)
 *
 * - Save waits while nothing differs from what the group stores: typing a key makes it live,
 *   and typing the stored base URL back makes the form clean again.
 * - A base URL that is not an absolute http(s) URL is said under the field when Save is pressed,
 *   and nothing is sent; after that, it is rechecked as it changes.
 * - Closing with edits asks first, on Esc and on Cancel: "keep editing" keeps the dialog and
 *   the typing, "discard" closes it; an untouched dialog closes at once.
 * - A landed save hands the server's table to the page.
 * - What it shows: the file's values and nothing about the catalog or the models' own values (no
 *   line under the fields), the vendor's model list in a new tab where the catalog names one, a
 *   key placeholder that names a variable the server reports set or says a stored key is kept, a
 *   base URL the group needs asked for, and Penguin Go's fixed protocol named with no menu and
 *   no Detect.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, createElement as h, Fragment } from "react";
import type { ModelsResponse, ProviderConnectionDto } from "@prismshadow/penguin-server/api";
import {
  catalogGroupConnection,
  presetProviderTable,
  providerInfo,
} from "@prismshadow/penguin-server/model-catalog";
import {
  setActiveStrings,
  zh,
  en,
  S,
  UnsavedPrompt,
  userProviderInfo,
} from "@prismshadow/penguin-web/internal";
import { ProviderSettingsDialog } from "@prismshadow/penguin-library-model/web/models/provider-settings-dialog";
import { json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import {
  button,
  click,
  field,
  hasButton,
  mount,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const STORED: ProviderConnectionDto = {
  baseUrl: "https://proxy.example/v1",
  clientType: "openai-chat",
  apiKeyMasked: "sk-g…2222",
};
const ANSWER: ModelsResponse = { providers: { acme: STORED }, models: [] };

async function openSettings() {
  const network = stubFetch(() => json(ANSWER));
  const onClose = vi.fn();
  const onSaved = vi.fn();
  await mount(
    h(
      Fragment,
      null,
      h(ProviderSettingsDialog, {
        projectId: "p1",
        provider: userProviderInfo("acme"),
        group: STORED,
        rows: [],
        detectedEnvKeys: new Set<string>(),
        onClose,
        onSaved,
      }),
      h(UnsavedPrompt),
    ),
  );
  return { network, onClose, onSaved };
}

const promptOpen = () => hasButton(en.common.discard);

/** Esc as a keyboard sends it: from the focused element, which is where the kit's dialog hears it. */
async function escapeFrom(target: Element) {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  await waitFor(() => true);
}
const pressEscape = () => {
  const focused = document.activeElement;
  return escapeFrom(
    focused?.closest('[role="dialog"]') ? focused : document.querySelector('[role="dialog"]')!,
  );
};

describe("a group's settings dialog", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("waits for a change before Save goes live, and is clean again once it is typed back", async () => {
    await openSettings();
    expect(button(en.common.save).disabled).toBe(true);
    await type(field(en.models.apiKey), "sk-new-key");
    expect(button(en.common.save).disabled).toBe(false);
    await type(field(en.models.apiKey), "");
    await type(field(en.models.baseUrl), "https://other.example/v1");
    expect(button(en.common.save).disabled).toBe(false);
    await type(field(en.models.baseUrl), "https://proxy.example/v1 ");
    expect(button(en.common.save).disabled).toBe(true);
  });

  it("says why a base URL is refused when Save is pressed, and sends nothing", async () => {
    const { network } = await openSettings();
    await type(field(en.models.baseUrl), "proxy.example/v1");
    expect(document.body.textContent).not.toContain(en.models.baseUrlInvalid);
    expect(button(en.common.save).disabled).toBe(false);
    await click(button(en.common.save));
    expect(document.body.textContent).toContain(en.models.baseUrlInvalid);
    expect(network.requests.filter((r) => r.method !== "GET")).toEqual([]);
    // After the press, the field is rechecked as it changes.
    await type(field(en.models.baseUrl), "https://proxy.example/v2");
    expect(document.body.textContent).not.toContain(en.models.baseUrlInvalid);
  });

  it.each([
    ["Escape", pressEscape],
    ["Cancel", () => click(button(en.common.cancel))],
  ])("asks on %s while edited, and keep editing leaves the typing", async (_, leave) => {
    const { onClose } = await openSettings();
    await type(field(en.models.apiKey), "sk-new-key");
    await leave();
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    expect(onClose).not.toHaveBeenCalled();
    expect(field(en.models.apiKey).value).toBe("sk-new-key");

    await leave();
    await click(button(en.common.discard));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes an untouched dialog at once", async () => {
    const { onClose } = await openSettings();
    await pressEscape();
    expect(promptOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("hands the server's table to the page once the save lands", async () => {
    const { network, onSaved } = await openSettings();
    await type(field(en.models.apiKey), "sk-new-key");
    await click(button(en.common.save));
    await waitFor(() => onSaved.mock.calls.length === 1);
    expect(network.requests.at(-1)!.body).toEqual({ apiKey: "sk-new-key" });
    expect(onSaved).toHaveBeenCalledWith(ANSWER);
  });
});

/** The table a new Project writes for a built-in group, as GET /models reports it. */
function presetGroup(id: string): ProviderConnectionDto {
  const table = presetProviderTable()[id] ?? {};
  return {
    ...(table.base_url !== undefined ? { baseUrl: table.base_url } : {}),
    ...(table.client_type !== undefined ? { clientType: table.client_type } : {}),
  };
}

/** A model as the dialog reads it: what it stores of its own. */
const row = (own: { clientType?: string; baseUrl?: string; key?: boolean } = {}) => ({
  clientType: own.clientType ?? "",
  originalBaseUrl: own.baseUrl ?? "",
  ...(own.key ? { credential: { apiKeyMasked: "sk-o…1111" } } : {}),
});

describe("what the group settings dialog shows", () => {
  afterEach(async () => {
    await unmountAll();
  });

  /** Opens the dialog on a group as stored, and returns the dialog element. */
  const dialog = async (
    id: string,
    group: ProviderConnectionDto | undefined,
    rows: ReturnType<typeof row>[] = [],
    detectedEnvKeys: ReadonlySet<string> = new Set<string>(),
  ): Promise<HTMLElement> => {
    await unmountAll();
    await mount(
      h(ProviderSettingsDialog, {
        projectId: "p1",
        provider: providerInfo(id) ?? userProviderInfo(id),
        group,
        rows,
        detectedEnvKeys,
        onClose: () => {},
        onSaved: () => {},
      }),
    );
    return document.querySelector<HTMLElement>('[role="dialog"]')!;
  };
  const baseUrl = () => field(S.models.baseUrl) as HTMLInputElement;
  const keyPlaceholder = () => (field(S.models.apiKey) as HTMLInputElement).placeholder;

  it("shows the file's values and nothing about the catalog or the models' own values", async () => {
    // The catalog gives OpenRouter its endpoint and Responses; the file holds a proxy on Chat
    // Completions, or no table at all.
    const catalog = catalogGroupConnection("openrouter")!;
    const proxied = {
      baseUrl: "https://proxy.example/or/v1",
      clientType: "openai-chat",
      apiKeyMasked: "sk-or…4444",
    };
    const ownValues = [row({ key: true }), row({ baseUrl: "http://a/v1" }), row()];
    for (const group of [proxied, undefined]) {
      const shown = await dialog("openrouter", group, ownValues);
      expect(shown.textContent).not.toContain(catalog.base_url!);
      expect(shown.textContent).not.toContain(S.models.protocolNames[catalog.client_type!]!);
      expect(baseUrl().value).not.toBe(catalog.base_url);
      // No explanatory line under the fields: no catalog value, no count of overrides.
      expect(shown.querySelector("p")).toBeNull();
    }
    await dialog("openrouter", proxied, ownValues);
    expect(baseUrl().value).toBe(proxied.baseUrl);
  });

  it("links the vendor's model list in a new tab where the catalog names one", async () => {
    for (const id of ["openrouter", "tokendance"]) {
      const shown = await dialog(id, presetGroup(id));
      const list = [...shown.querySelectorAll("a")].find((a) =>
        a.textContent?.includes(S.models.modelList),
      );
      expect(list, id).toBeDefined();
      expect(list!.getAttribute("href"), id).toBe(providerInfo(id)!.modelsUrl);
      expect(list!.getAttribute("target"), id).toBe("_blank");
    }
  });

  it("says a blank base URL uses the default and its protocol, without naming it, where the group may leave it blank", async () => {
    const shown = await dialog("deepseek", undefined);
    expect(baseUrl().placeholder).toBe(S.models.baseUrlAndProtocolDefault);
    expect(shown.innerHTML).not.toContain("api.deepseek.com");
  });

  it("names a variable the server reports set, says a stored key is kept, and otherwise asks for a key", async () => {
    const set = new Set(["DEEPSEEK_API_KEY"]);
    await dialog("deepseek", undefined, [], set);
    expect(keyPlaceholder()).toBe(S.models.apiKeyEnvHint("DEEPSEEK_API_KEY"));
    await dialog("deepseek", undefined);
    expect(keyPlaceholder()).toBe(S.models.apiKeyEnterHint);
    await dialog("deepseek", { apiKeyMasked: "sk-d…1111" }, [], set);
    expect(keyPlaceholder()).toBe(S.models.apiKeyKeepHint);
    // A user-defined group's client reads no variable of its own.
    await dialog("my-group", undefined);
    expect(keyPlaceholder()).toBe(S.models.apiKeyEnterHint);
    // vLLM's client calls the base URL it is handed without a key. With none, it reads
    // VLLM_API_KEY, and calls its default endpoint without one while that is unset.
    await dialog("vllm", presetGroup("vllm"));
    expect(keyPlaceholder()).toBe(S.models.apiKeyKeylessHint);
    const noUrl = { clientType: "openai-chat-vllm-adapter" };
    await dialog("vllm", noUrl);
    expect(keyPlaceholder()).toBe(S.models.apiKeyKeylessHint);
    await dialog("vllm", noUrl, [], new Set(["VLLM_API_KEY"]));
    expect(keyPlaceholder()).toBe(S.models.apiKeyEnvHint("VLLM_API_KEY"));
    // Penguin Go speaks MMSP, but its relay needs the signed-in key.
    await dialog("penguin-go", presetGroup("penguin-go"));
    expect(keyPlaceholder()).toBe(S.models.apiKeyEnterHint);
  });

  it("shows the stored base URL where the group needs one, and asks for one instead of offering to leave it blank", async () => {
    // A user-defined group with a model that stores no base URL of its own.
    await dialog("my-group", { baseUrl: "http://a.example/v1" }, [row()]);
    expect(baseUrl().value).toBe("http://a.example/v1");
    expect(baseUrl().required).toBe(true);
    expect(baseUrl().placeholder).toBe(S.models.baseUrlExample);
    await dialog("my-group", undefined, [row()]);
    expect(baseUrl().required).toBe(true);
    expect(baseUrl().placeholder).toBe(S.models.baseUrlExample);
  });

  it("offers Penguin Go no protocol menu and no Detect, and names its fixed protocol", async () => {
    const go = await dialog("penguin-go", presetGroup("penguin-go"));
    expect(go.querySelector('[aria-haspopup="menu"]')).toBeNull();
    expect(go.textContent).not.toContain(S.models.detectProtocol);
    expect(go.textContent).toContain(S.models.protocolFixedHint("Penguin Go", "MMSP"));
    expect(go.textContent).toContain("/stream");
    // Another built-in group keeps both.
    const other = await dialog("opencode-go", presetGroup("opencode-go"));
    expect(other.querySelector('[aria-haspopup="menu"]')).not.toBeNull();
    expect(other.textContent).toContain(S.models.detectProtocol);
  });

  it("has no model-list link where the catalog names none", async () => {
    expect((await dialog("custom", undefined)).textContent).not.toContain(S.models.modelList);
    const ollama = await dialog("my-ollama", { baseUrl: "http://127.0.0.1:11434/v1" });
    expect(ollama.textContent).not.toContain(S.models.modelList);
  });
});
