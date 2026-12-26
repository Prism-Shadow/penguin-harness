// @vitest-environment jsdom
/**
 * The models page's config dialog (the models feature's models-page.tsx) under the settings commit
 * model, on the real page against a fake of the models API.
 *
 * - A save the server refuses leaves the dialog open with the draft, and the list as it was:
 *   no row shows a change that was never written. A save that lands closes the dialog and the
 *   list shows the change.
 * - The footer's verb is Save on a saved model and Add on a new one; it waits until something
 *   changed and nothing is wrong.
 * - Saved models show input badges only. Fast mode stays editable where supported.
 * - Only a new model offers input switches. Add never probes them, and an untouched audio
 *   switch sends no override. Switching back off explicitly sends false.
 * - Detect tests the draft connection once per click, applies only definitive answers and
 *   ignores replies for an old connection, even while another probe is pending.
 * - With no protocol selected, a custom id uses the same compatible route for Detect and Add.
 *   Changing the route drops completed answers but preserves manual choices.
 * - A wrong field inside the folded Details opens the fold, so Save is never held by an error
 *   out of view.
 * - Closing with edits asks first: "keep editing" keeps the dialog and the draft, "discard"
 *   closes it; an untouched dialog closes at once.
 * - A save that would cancel the row's running promotion asks first; an edit that leaves the
 *   price alone saves at once.
 * - The add-group dialog says a taken group name as it is typed, holds Confirm while it is
 *   taken, and asks before Esc drops a typed name.
 * - Its import holds Detect and Fetch while the base URL is blank and says the URL is required
 *   under the field, whose placeholder asks for one, like every required base URL.
 * - Import uses the detected Google GenAI protocol and normalized URL to fetch the list.
 * - Its import fetches the endpoint's list first, each model once and every one ticked; only the
 *   models left ticked are written, under the new group, beside the rows already there, with
 *   the group's connection written once; the result counts the repeats it left out as skipped,
 *   and not the models left unticked.
 * - The second click of a double-click on Fetch lands on Import and imports nothing; a single
 *   click then imports.
 * - Import is held while nothing is ticked.
 * - A filter hides rows without changing their ticks, and Select none clears only the rows the
 *   filter shows.
 * - The key, the base URL and the protocol are locked while the list is being fetched.
 * - An API key, base URL or protocol that differs from the fetch's hides the list and writes
 *   nothing; put back, the list returns with its ticks and nothing is fetched; a fetch with the
 *   new value sends it.
 * - An endpoint that cannot list models, a listing that fails (with a reason, without one, or as
 *   a failed request), and a listing with nothing usable each say so in the dialog, pointing at
 *   the model-ID box it opens below; they show no list and write nothing (issue #2193).
 * - The typed model ids are added under the new group, each once, with the group's connection
 *   written once; the result counts the repeats as skipped. Add waits for an id.
 * - The box's connection test runs on the first typed id against the endpoint as typed, and
 *   writes nothing.
 * - An edited key keeps what was typed in the box; a listing that then lands hides the box and
 *   offers the list.
 * - A model with no key anywhere names the variable its client reads when the server reports it
 *   set, and otherwise asks for a key; the key field is never left without a placeholder.
 * - The price fields say a model left without prices is not costed.
 * - A chat model's settings offer "Set as default model", however many jobs it could also do; a
 *   tool model's offer "Use model", which chooses it for every job it can do after a confirmation
 *   naming them, then "Stop using model". A model chosen for any job, web search included, wears
 *   In use on its card.
 * - The group speed test reads a tool model's latency and leaves a video model out, saying why.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import type {
  EndpointModelListRequest,
  EndpointModelListResponse,
  ModelInfo,
  ModelProtocolDetectResponse,
  ModelTestRequest,
  ModelsResponse,
  ModelsPatchRequest,
  ModelUpdateEntry,
  ProjectSummary,
} from "@prismshadow/penguin-server/api";
import { providerInfo } from "@prismshadow/penguin-server/model-catalog";
import { toastStore } from "@prismshadow/penguin-ui";
import {
  MULTIMODAL_TOOLS_PACKAGE,
  type ToolBinding,
  type ToolBindingUpdate,
  setActiveStrings,
  zh,
  en,
  UnsavedPrompt,
  AuthProvider,
  LocaleProvider,
  ProjectProvider,
  ThemeProvider,
} from "@prismshadow/penguin-web/internal";
import {
  ModelsPage,
  buildModelFieldPatch,
  toRow,
} from "@prismshadow/penguin-library-model/web/models/models-page";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import {
  button,
  click,
  dialogs,
  field,
  hasButton,
  mount,
  pressEscape,
  run,
  switchNamed,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const PROJECT: ProjectSummary = {
  projectId: "p1",
  name: "P1",
  role: "owner",
  ownerUserId: "admin",
  createdAt: "2026-01-01T00:00:00Z",
};

const model = (m: Partial<ModelInfo> & Pick<ModelInfo, "provider" | "modelId">): ModelInfo => ({
  effective: { baseUrlSource: "model", clientTypeSource: "model", apiKeySource: "none" },
  isDefault: false,
  ...m,
});

/** A custom model with its own endpoint, a list price and a running half-price promotion. */
const ATLAS = model({
  provider: "custom",
  modelId: "atlas-1",
  displayName: "Atlas",
  contextWindow: 128000,
  clientType: "openai-chat",
  pricing: { cacheRead: 0.1, cacheWrite: 0.2, output: 1 },
  discount: 0.5,
  credential: { baseUrl: "https://atlas.example/v1" },
});

/**
 * The models API: GET answers the table, PUT stores what it is sent (the way the server reads
 * a full-table replace) unless told to refuse the next one.
 */
/** A DeepSeek preset with no key in the file: its client reads DEEPSEEK_API_KEY. */
const deepseek = (envKeyMasked?: string) =>
  model({
    provider: "deepseek",
    modelId: "deepseek-flash",
    displayName: "DeepSeek Flash",
    contextWindow: 1000000,
    envKey: "DEEPSEEK_API_KEY",
    ...(envKeyMasked !== undefined ? { envKeyMasked } : {}),
  });

/**
 * What POST models/list answers: the ids of a listing that succeeds, the whole outcome as the
 * server reports it, or "refused" for a request the server fails outright.
 */
type Listing = string[] | EndpointModelListResponse | "refused";

function modelsServer(
  models: ModelInfo[] = [ATLAS],
  listing: Listing = [],
  /** The plugins' tool bindings; absent, the route is not there. */
  bindings?: ToolBinding[],
) {
  let table: ModelsResponse = { providers: {}, models };
  let refuse = false;
  const puts: ModelsPatchRequest[] = [];
  /** Every binding change asked for (PATCH models/tool-bindings), as sent. */
  const patches: ToolBindingUpdate[] = [];
  /** Every connection or speed test asked for (POST models/test), by model id. */
  const tests: string[] = [];
  /** The same tests, as sent. */
  const testBodies: ModelTestRequest[] = [];
  /** Every endpoint listing asked for (POST models/list), as sent. */
  const lists: EndpointModelListRequest[] = [];
  /** While set, a listing's answer waits for it. */
  let listGate: Promise<void> | null = null;
  let detectGate: Promise<void> | null = null;
  const inputProbes: { path: string; body: unknown }[] = [];
  const inputAnswers: (Response | Promise<Response>)[] = [];
  let detection: ModelProtocolDetectResponse = { probes: [] };
  stubFetch((req) => {
    if (req.path === "/api/projects/p1/models/detect" && req.method === "POST") {
      const answer = json(detection);
      return detectGate === null ? answer : detectGate.then(() => answer);
    }
    if (req.method === "POST" && req.path.startsWith("/api/projects/p1/models/detect-")) {
      inputProbes.push({ path: req.path, body: req.body });
      return inputAnswers.shift() ?? apiError(500, "unexpected_probe");
    }
    if (req.path === "/api/projects/p1/models/list" && req.method === "POST") {
      lists.push(req.body as EndpointModelListRequest);
      if (listing === "refused") return apiError(500, "listing_broke", "the listing broke");
      const answer = json(Array.isArray(listing) ? { ok: true, models: listing } : listing);
      return listGate === null ? answer : listGate.then(() => answer);
    }
    if (req.path === "/api/me") return json(ADMIN_ME);
    if (req.path === "/api/projects") return json({ projects: [PROJECT] });
    if (req.path === "/api/projects/p1/agents") return json({ agents: [] });
    if (req.path === "/api/projects/p1/usage/model-totals") return json({ totals: [] });
    if (req.path === "/api/projects/p1/models" && req.method === "GET") return json(table);
    if (req.path === "/api/projects/p1/models/test" && req.method === "POST") {
      tests.push((req.body as { modelId: string }).modelId);
      testBodies.push(req.body as ModelTestRequest);
      return json({ ok: true, latencyMs: 820, ttftMs: 600 });
    }
    if (bindings && req.path === "/api/projects/p1/models/tool-bindings") {
      if (req.method === "PATCH") {
        const change = req.body as ToolBindingUpdate;
        patches.push(change);
        bindings = bindings.map((b) => {
          if (b.key !== change.key) return b;
          const { model: _bound, ...rest } = b;
          return change.model ? { ...rest, model: change.model } : rest;
        });
      }
      return json({ bindings });
    }
    if (req.path === "/api/projects/p1/models" && req.method === "PATCH") {
      const body = req.body as ModelsPatchRequest;
      puts.push(body);
      if (refuse) {
        refuse = false;
        return apiError(400, "invalid_models", "refused by the test");
      }
      const toModel = (e: Omit<ModelUpdateEntry, "renamedFrom">) =>
        model({
          provider: e.provider,
          modelId: e.modelId,
          ...(e.displayName !== undefined ? { displayName: e.displayName } : {}),
          ...(e.contextWindow !== undefined ? { contextWindow: e.contextWindow } : {}),
          ...(e.clientType !== undefined ? { clientType: e.clientType } : {}),
          ...(e.pricing !== undefined ? { pricing: e.pricing } : {}),
          ...(typeof e.baseUrl === "string" ? { credential: { baseUrl: e.baseUrl } } : {}),
        });
      const next = [...table.models];
      let defaultModel = table.defaultModel;
      if (body.op === "remove") {
        const i = next.findIndex(
          (m) => m.provider === body.ref.provider && m.modelId === body.ref.modelId,
        );
        if (i >= 0) next.splice(i, 1);
      } else if (body.op === "removeGroup") {
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i]!.provider === body.provider) next.splice(i, 1);
        }
      } else if (body.op === "add") {
        next.push(toModel(body.model));
        if (body.defaultMode === "set" || (body.defaultMode === "ifUnset" && !defaultModel)) {
          defaultModel = { provider: body.model.provider, modelId: body.model.modelId };
        }
      } else if (body.op === "createGroup") {
        next.push(...body.models.map(toModel));
      } else if (body.op === "update") {
        const i = next.findIndex(
          (m) => m.provider === body.ref.provider && m.modelId === body.ref.modelId,
        );
        if (i >= 0) {
          const prev = next[i]!;
          const p = body.patch;
          next[i] = {
            ...prev,
            provider: p.provider ?? prev.provider,
            modelId: p.modelId ?? prev.modelId,
            ...(typeof p.displayName === "string" ? { displayName: p.displayName } : {}),
            ...(typeof p.clientType === "string" ? { clientType: p.clientType } : {}),
          };
          if (body.setDefault) {
            defaultModel = { provider: next[i]!.provider, modelId: next[i]!.modelId };
          }
        }
      }
      table = {
        providers: table.providers,
        models: next,
        ...(defaultModel !== undefined ? { defaultModel } : {}),
      };
      return json(table);
    }
    return apiError(404, "not_found");
  });
  return {
    puts,
    patches,
    tests,
    testBodies,
    lists,
    inputProbes,
    inputAnswers,
    respondToDetection: (response: ModelProtocolDetectResponse) => {
      detection = response;
    },
    holdDetection: () => {
      let release!: () => void;
      detectGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => {
        detectGate = null;
        release();
      };
    },
    refuseNext: () => {
      refuse = true;
    },
    /** What every later listing answers. */
    serveListing: (next: Listing) => {
      listing = next;
    },
    /** Holds every listing's answer until the returned release is called. */
    holdListing: () => {
      let release!: () => void;
      listGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => {
        listGate = null;
        release();
      };
    },
  };
}

/** The card whose name reads `name`, or undefined when the list shows none. */
const card = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button span.font-medium")]
    .find((s) => s.textContent === name)
    ?.closest("button") ?? undefined;

async function openModelsPage(models?: ModelInfo[], listing?: Listing, bindings?: ToolBinding[]) {
  const server = modelsServer(models, listing, bindings);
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
  // Searching force-opens every matching group, so the cards are on screen.
  await waitFor(
    () => document.querySelector(`input[placeholder="${en.models.searchPlaceholder}"]`) !== null,
  );
  await type(document.querySelector(`input[placeholder="${en.models.searchPlaceholder}"]`)!, "a");
  await waitFor(() => card("Atlas") !== undefined);
  return server;
}

async function editAtlas() {
  await click(card("Atlas")!);
  await waitFor(() => dialogs().length === 1);
}

const searchBox = () =>
  document.querySelector<HTMLInputElement>(`input[placeholder="${en.models.searchPlaceholder}"]`)!;

/** The base URL field's protocol menu trigger, whatever it currently names. */
const protocolMenu = () =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
    b.getAttribute("aria-label")?.startsWith(`${en.models.protocol}: `),
  )!;

/** Picks `protocol` from the base URL field's protocol menu. */
async function pickProtocol(protocol: string) {
  await click(protocolMenu());
  const row = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((r) =>
    r.textContent?.startsWith(en.models.protocolNames[protocol]!),
  );
  await click(row!);
}

/** The add-group dialog in import mode for group `acme`, its endpoint filled in, the protocol picked. */
async function openImport(listing: Listing) {
  const server = await openModelsPage(undefined, listing);
  // The entry is hidden while searching: the list it would extend is being filtered.
  await type(searchBox(), "");
  await click(button(`＋ ${en.models.addGroup}`));
  await type(field(en.models.groupNameLabel), "acme");
  await click(button(en.models.groupModeImport));
  await type(field(en.models.apiKey), "sk-acme");
  await type(field(en.models.baseUrl), "https://acme.example/v1");
  await pickProtocol("openai-chat");
  return server;
}

/** The pick list's boxes on screen, each with the model id its row names. */
const pickRows = () =>
  [...document.querySelectorAll<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')].map(
    (box) => ({ box, id: box.closest("label")?.textContent ?? "" }),
  );
const pickBox = (id: string) => pickRows().find((row) => row.id === id)?.box;
const tickedIds = () =>
  pickRows()
    .filter((row) => row.box.checked)
    .map((row) => row.id);

async function fetchList(firstId: string) {
  await click(button(en.models.groupImportFetch));
  await waitFor(() => pickBox(firstId) !== undefined);
}

/** The model ids a PATCH wrote under `group`, in the order sent. */
const idsIn = (put: ModelsPatchRequest, group: string) => {
  const entries = put.op === "createGroup" ? put.models : put.op === "add" ? [put.model] : [];
  return entries.filter((m) => m.provider === group).map((m) => m.modelId);
};

const promptOpen = () => hasButton(en.common.discard);

describe("the model config dialog", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  beforeEach(() => {
    toastStore.setState({ items: [] });
    localStorage.setItem("penguin.lang", "en");
    // What jsdom does not implement and the page reads: the pointer query, and the observer
    // an input with a unit inside it sizes its padding by.
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
  });

  it("keeps the dialog open with the draft when the save is refused, and the list as it was", async () => {
    const server = await openModelsPage();
    await editAtlas();
    await type(field(en.models.displayName), "Atlas Prime");
    server.refuseNext();
    await click(button(en.common.save));
    await waitFor(() => server.puts.length === 1);

    expect(dialogs()).toHaveLength(1);
    expect(field(en.models.displayName).value).toBe("Atlas Prime");
    expect(card("Atlas Prime")).toBeUndefined();
    expect(card("Atlas")).toBeDefined();

    await click(button(en.common.save));
    await waitFor(() => dialogs().length === 0);
    expect(card("Atlas Prime")).toBeDefined();
  });

  it("adds nothing to the list when adding a model is refused, and says Add", async () => {
    const server = await openModelsPage();
    await click(button(`${en.models.addToGroup} ${providerInfo("custom")!.label}`));
    expect(button(en.models.addAction).disabled).toBe(true);
    await type(field(en.models.modelId), "nova-2");
    await type(field(en.models.baseUrl), "https://nova.example/v1");
    expect(button(en.models.addAction).disabled).toBe(false);

    server.refuseNext();
    await click(button(en.models.addAction));
    await waitFor(() => server.puts.length === 1);
    expect(dialogs()).toHaveLength(1);
    expect(field(en.models.modelId).value).toBe("nova-2");
    expect(card("nova-2")).toBeUndefined();
    expect(server.inputProbes).toEqual([]);
    const put = server.puts[0]!;
    expect(put.op).toBe("add");
    if (put.op === "add") expect(put.model).not.toHaveProperty("audioInput");
  });

  it("shows only badges for saved custom inputs and keeps fast mode editable", async () => {
    const server = await openModelsPage([{ ...ATLAS, vision: true, audio: true }]);
    await editAtlas();
    await click(button(en.models.details));
    for (const badge of [en.models.visionBadge, en.models.audioBadge]) {
      expect(card("Atlas")!.closest('[data-slot="card"]')!.textContent).toContain(badge);
      expect(dialogs()[0]!.textContent).toContain(badge);
    }
    expect(hasButton(en.models.vision)).toBe(false);
    expect(hasButton(en.models.audioInput)).toBe(false);
    expect(hasButton(en.models.detectVision)).toBe(false);
    expect(hasButton(en.models.detectAudio)).toBe(false);
    expect(switchNamed(en.models.fastMode).disabled).toBe(false);
    await type(field(en.models.displayName), "Atlas Prime");
    await click(button(en.common.save));
    await waitFor(() => server.puts.length === 1);
    expect(server.puts[0]).toEqual({
      op: "update",
      ref: { provider: "custom", modelId: "atlas-1" },
      patch: { displayName: "Atlas Prime" },
    });
    expect(server.inputProbes).toEqual([]);
  });

  async function addCustomModel() {
    const server = await openModelsPage();
    await click(button(`${en.models.addToGroup} ${providerInfo("custom")!.label}`));
    await type(field(en.models.modelId), "nova-2");
    await type(field(en.models.baseUrl), "https://nova.example/v1");
    return server;
  }

  it("adds a model with audio explicitly off without making a paid request", async () => {
    const server = await addCustomModel();
    const audio = switchNamed(en.models.audioInput);
    expect(audio.getAttribute("aria-checked")).toBe("false");
    await click(audio);
    await click(audio);
    await click(button(en.models.addAction));
    await waitFor(() => server.puts.length === 1);
    expect(server.inputProbes).toEqual([]);
    expect(server.puts[0]).toMatchObject({
      op: "add",
      model: expect.objectContaining({ modelId: "nova-2", audioInput: false }),
    });
  });

  it("probes and adds an unknown custom id on the same compatible route", async () => {
    const server = await addCustomModel();
    server.respondToDetection({ detected: "openai-responses", probes: [] });
    await type(field(en.models.apiKey), "sk-nova");
    const body = {
      provider: "custom",
      modelId: "nova-2",
      baseUrl: "https://nova.example/v1",
      clientType: "openai-responses",
      apiKey: "sk-nova",
    };
    server.inputAnswers.push(json({ outcome: "supported" }), json({ outcome: "unsupported" }));
    await click(switchNamed(en.models.vision));
    await click(button(en.models.detectAudio));
    expect(switchNamed(en.models.audioInput).getAttribute("aria-checked")).toBe("true");
    expect(switchNamed(en.models.vision).getAttribute("aria-checked")).toBe("true");
    await click(button(en.models.detectVision));
    expect(switchNamed(en.models.vision).getAttribute("aria-checked")).toBe("false");
    await click(button(en.models.addAction));
    await waitFor(() => server.puts.length === 1);
    expect(server.inputProbes).toEqual([
      { path: "/api/projects/p1/models/detect-audio", body },
      { path: "/api/projects/p1/models/detect-vision", body },
    ]);
    expect(server.puts[0]).toMatchObject({
      op: "add",
      model: expect.objectContaining({
        modelId: "nova-2",
        clientType: "openai-responses",
        vision: false,
        audioInput: true,
      }),
    });
  });

  it("drops a detected answer on a protocol change but preserves a manual choice", async () => {
    const server = await addCustomModel();
    server.inputAnswers.push(json({ outcome: "supported" }));
    await click(switchNamed(en.models.vision));
    await click(button(en.models.detectAudio));
    expect(switchNamed(en.models.audioInput).getAttribute("aria-checked")).toBe("true");
    await pickProtocol("openai-responses");
    expect(switchNamed(en.models.audioInput).getAttribute("aria-checked")).toBe("false");
    expect(switchNamed(en.models.vision).getAttribute("aria-checked")).toBe("true");
    await click(button(en.models.addAction));
    await waitFor(() => server.puts.length === 1);
    const put = server.puts[0]!;
    expect(put.op).toBe("add");
    if (put.op === "add") {
      expect(put.model.clientType).toBe("openai-responses");
      expect(put.model).not.toHaveProperty("audioInput");
    }
  });

  it("keeps manual input choices when detection fails or the request is refused", async () => {
    const server = await addCustomModel();
    server.inputAnswers.push(json({ outcome: "failed" }), apiError(400, "invalid_model"));
    await click(switchNamed(en.models.audioInput));
    await click(button(en.models.detectAudio));
    expect(switchNamed(en.models.audioInput).getAttribute("aria-checked")).toBe("true");
    await click(switchNamed(en.models.vision));
    await click(button(en.models.detectVision));
    expect(switchNamed(en.models.vision).getAttribute("aria-checked")).toBe("true");
    expect(server.inputProbes).toHaveLength(2);
  });

  it("blocks duplicate requests and ignores a late result after the key changes", async () => {
    const server = await addCustomModel();
    const first = Promise.withResolvers<Response>();
    const second = Promise.withResolvers<Response>();
    server.inputAnswers.push(first.promise, second.promise);
    const detect = button(en.models.detectAudio);
    await click(detect);
    await click(detect);
    expect(server.inputProbes).toHaveLength(1);
    expect(button(en.models.addAction).disabled).toBe(true);
    await type(field(en.models.apiKey), "sk-new");
    await click(detect);
    expect(server.inputProbes).toHaveLength(2);
    await run(() => first.resolve(json({ outcome: "supported" })));
    expect(switchNamed(en.models.audioInput).getAttribute("aria-checked")).toBe("false");
    expect(detect.disabled).toBe(true);
    await run(() => second.resolve(json({ outcome: "unsupported" })));
    expect(detect.disabled).toBe(false);
    expect(button(en.models.addAction).disabled).toBe(false);
  });

  it("opens the folded Details when a field inside it is what holds Add", async () => {
    await openModelsPage();
    await click(button(`${en.models.addToGroup} ${providerInfo("custom")!.label}`));
    const fold = button(en.models.details);
    expect(fold.getAttribute("aria-expanded")).toBe("false");

    // Custom holds no base URL for its models, so a new one needs its own: the field is folded.
    await type(field(en.models.modelId), "nova-2");
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    expect(document.body.textContent).toContain(en.models.baseUrlRequired);
    expect(button(en.models.addAction).disabled).toBe(true);
  });

  it("asks before Esc or Cancel drop an edit, and closes an untouched dialog at once", async () => {
    await openModelsPage();
    await editAtlas();
    await click(button(en.common.cancel));
    expect(promptOpen()).toBe(false);
    expect(dialogs()).toEqual([]);

    await editAtlas();
    expect(button(en.common.save).disabled).toBe(true);
    await type(field(en.models.displayName), "Atlas Prime");
    await pressEscape();
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    expect(field(en.models.displayName).value).toBe("Atlas Prime");

    await click(button(en.common.cancel));
    await click(button(en.common.discard));
    expect(dialogs()).toEqual([]);
    expect(card("Atlas")).toBeDefined();
  });

  it("asks before a save that cancels the running promotion, and saves a name at once", async () => {
    const server = await openModelsPage();
    await editAtlas();
    await click(button(en.models.details));
    await type(field(en.models.priceOutput), "2");
    await click(button(en.common.save));
    expect(dialogs()).toHaveLength(2);
    expect(server.puts).toHaveLength(0);
    // Keep the promotion: the price goes back, and a name alone writes without a question.
    await pressEscape();
    await type(field(en.models.priceOutput), "1");
    await type(field(en.models.displayName), "Atlas Prime");
    await click(button(en.common.save));
    await waitFor(() => server.puts.length === 1);
    expect(server.puts[0]).toEqual({
      op: "update",
      ref: { provider: "custom", modelId: "atlas-1" },
      patch: { displayName: "Atlas Prime" },
    });
  });
  it("says a taken group name as it is typed, and asks before Esc drops a typed one", async () => {
    await openModelsPage();
    // The entry is hidden while searching: the list it would extend is being filtered.
    await type(document.querySelector(`input[placeholder="${en.models.searchPlaceholder}"]`)!, "");
    await click(button(`＋ ${en.models.addGroup}`));
    expect(button(en.common.confirm).disabled).toBe(true);
    await type(field(en.models.groupNameLabel), "custom");
    expect(document.body.textContent).toContain(en.models.groupNameExists);
    expect(button(en.common.confirm).disabled).toBe(true);
    await type(field(en.models.groupNameLabel), "acme");
    expect(button(en.common.confirm).disabled).toBe(false);

    await pressEscape();
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    expect(field(en.models.groupNameLabel).value).toBe("acme");
  });

  it("says on each price field that a model without prices is not costed", async () => {
    await openModelsPage();
    await click(button(`${en.models.addToGroup} ${providerInfo("custom")!.label}`));
    await click(button(en.models.details));
    for (const label of [
      en.models.priceCacheRead,
      en.models.priceCacheWrite,
      en.models.priceOutput,
    ]) {
      expect(field(label).getAttribute("placeholder")).toBe(en.models.priceBlankHint);
    }
  });

  it("asks for a key where the variable the model's client reads is not set", async () => {
    await openModelsPage([ATLAS, deepseek()]);
    await click(card("DeepSeek Flash")!);
    await waitFor(() => dialogs().length === 1);
    expect(field(en.models.apiKey).getAttribute("placeholder")).toBe(en.models.apiKeyEnterHint);
  });

  it("names the variable the model's client reads where the server reports it set", async () => {
    await openModelsPage([ATLAS, deepseek("sk-d…0000")]);
    await click(card("DeepSeek Flash")!);
    await waitFor(() => dialogs().length === 1);
    expect(field(en.models.apiKey).getAttribute("placeholder")).toBe(
      en.models.apiKeyEnvHint("DEEPSEEK_API_KEY"),
    );
  });

  it("offers Set as default model for a chat model, Use model then Stop using model for a tool model", async () => {
    const parakeet = model({
      provider: "custom",
      modelId: "parakeet-asr",
      displayName: "Parakeet",
      chatEligible: false,
      clientType: "openai-transcription",
      credential: { baseUrl: "https://atlas.example/v1" },
    });
    const seeker = model({
      provider: "custom",
      modelId: "seeker-search",
      displayName: "Seeker Search",
      chatEligible: false,
      credential: { baseUrl: "https://atlas.example/v1" },
    });
    const ref = (m: ModelInfo) => ({ provider: m.provider, modelId: m.modelId });
    const binding = (key: string, title: string, candidate: ModelInfo): ToolBinding => ({
      key,
      title: { en: title, zh: title },
      package: MULTIMODAL_TOOLS_PACKAGE,
      candidates: [ref(candidate)],
    });
    const server = await openModelsPage(
      [ATLAS, parakeet, seeker],
      [],
      [
        binding("t2t", "Text generation", ATLAS),
        { ...binding("search", "Web search", seeker), model: ref(seeker) },
        binding("s2t", "Speech recognition", parakeet),
      ],
    );
    /** The open dialog's buttons that choose a model for something, by their words. */
    const choiceButtons = () =>
      [...dialogs()[0]!.querySelectorAll("button")]
        .map((b) => b.textContent?.trim() ?? "")
        .filter((words) =>
          [en.models.setDefault, en.models.useModel, en.models.stopUsing].includes(words),
        );
    const tagsOf = (name: string) => card(name)!.closest('[data-slot="card"]')!.textContent ?? "";

    // A tool model bound to web search wears In use, like any other binding.
    await waitFor(() => tagsOf("Seeker Search").includes(en.models.inUse));

    // A tool model: Use model, asked first, naming the jobs it takes.
    await click(card("Parakeet")!);
    await waitFor(() => hasButton(en.models.useModel));
    expect(choiceButtons()).toEqual([en.models.useModel]);
    await click(button(en.models.useModel));
    await waitFor(() => dialogs().length === 2);
    expect(dialogs()[1]!.getAttribute("aria-label")).toBe(en.models.useModel);
    expect(dialogs()[1]!.textContent).toContain("Speech recognition");
    await click(button(en.common.confirm));
    await waitFor(() => dialogs().length === 0);
    expect(server.patches).toEqual([{ key: "s2t", model: ref(parakeet) }]);
    expect(server.puts).toEqual([]);
    expect(tagsOf("Parakeet")).toContain(en.models.inUse);

    // Changing a search-tool binding also sends only PATCH tool-bindings, never PUT /models.
    await click(card("Seeker Search")!);
    await waitFor(() => hasButton(en.models.stopUsing));
    await click(button(en.models.stopUsing));
    await waitFor(() => dialogs().length === 0);
    expect(server.patches.at(-1)).toEqual({ key: "search", model: null });
    expect(server.puts).toEqual([]);

    // Chosen for every job it can do, it offers to stop instead.
    await click(card("Parakeet")!);
    await waitFor(() => dialogs().length === 1);
    expect(choiceButtons()).toEqual([en.models.stopUsing]);
    await pressEscape();
    await waitFor(() => dialogs().length === 0);

    // A chat model that could also take text generation sets the chat default only.
    await editAtlas();
    expect(choiceButtons()).toEqual([en.models.setDefault]);
    await click(button(en.models.setDefault));
    await click(button(en.common.confirm));
    await waitFor(() => server.puts.length === 1);
    expect(server.puts[0]).toEqual({
      op: "update",
      ref: ref(ATLAS),
      patch: {},
      setDefault: true,
    });
    expect(server.patches).toHaveLength(2);
  });

  it("reads a tool model's latency in the group speed test and leaves a video model out", async () => {
    const parakeet = model({
      provider: "custom",
      modelId: "parakeet-asr",
      displayName: "Parakeet",
      chatEligible: false,
      credential: { baseUrl: "https://atlas.example/v1" },
    });
    const reel = model({
      provider: "custom",
      modelId: "reel-video",
      displayName: "Reel Camera",
      chatEligible: false,
      credential: { baseUrl: "https://atlas.example/v1" },
    });
    const binding = (key: string, candidate: ModelInfo): ToolBinding => ({
      key,
      title: { en: key, zh: key },
      package: MULTIMODAL_TOOLS_PACKAGE,
      candidates: [{ provider: candidate.provider, modelId: candidate.modelId }],
    });
    const server = await openModelsPage(
      [ATLAS, parakeet, reel],
      [],
      [binding("s2t", parakeet), binding("t2v", reel)],
    );
    const tagsOf = (name: string) => card(name)!.closest('[data-slot="card"]')!.textContent ?? "";
    await click(button(`${en.models.speedTest} ${providerInfo("custom")!.label}`));
    await click(button(en.models.speedTestStart));
    await waitFor(() => tagsOf("Parakeet").includes("820ms") && tagsOf("Atlas").includes("600ms"));

    expect(tagsOf("Reel Camera")).toContain(en.models.speedSkipped);
    expect(server.tests).toEqual(["atlas-1", "parakeet-asr"]);
  });

  it("holds an import while its base URL is blank, and says so under a field that asks for one", async () => {
    await openModelsPage();
    await type(searchBox(), "");
    await click(button(`＋ ${en.models.addGroup}`));
    await type(field(en.models.groupNameLabel), "acme");
    await click(button(en.models.groupModeImport));
    const url = field(en.models.baseUrl);
    expect(url.getAttribute("placeholder")).toBe(en.models.baseUrlEnterHint);
    expect(document.body.textContent).toContain(en.models.baseUrlRequired);
    expect(button(en.models.detectProtocol).disabled).toBe(true);

    // A protocol picked by hand brings Fetch, which still waits for the base URL.
    await pickProtocol("openai-chat");
    expect(button(en.models.groupImportFetch).disabled).toBe(true);

    await type(url, "https://acme.example/v1");
    expect(button(en.models.groupImportFetch).disabled).toBe(false);
    expect(button(en.models.detectProtocol).disabled).toBe(false);
    expect(document.body.textContent).not.toContain(en.models.baseUrlRequired);
  });

  it("uses the detected Google GenAI protocol and normalized base URL to fetch models", async () => {
    const server = await openModelsPage(undefined, ["gemini-test"]);
    const baseUrl = "https://acme.example/api/google";
    server.respondToDetection({ detected: "google-genai", baseUrl, probes: [] });
    await type(searchBox(), "");
    await click(button(`＋ ${en.models.addGroup}`));
    await type(field(en.models.groupNameLabel), "acme");
    await click(button(en.models.groupModeImport));
    await type(field(en.models.apiKey), "sk-acme");
    await type(field(en.models.baseUrl), `${baseUrl}/v1beta/models`);
    await click(button(en.models.detectProtocol));
    await waitFor(() => field(en.models.baseUrl).value === baseUrl);
    await fetchList("gemini-test");
    expect(server.lists).toEqual([{ baseUrl, clientType: "google-genai", apiKey: "sk-acme" }]);
  });

  it("imports only the models left ticked, under the new group, with its connection once", async () => {
    const server = await openImport(["m-a", "m-b", "m-b", "m-c"]);
    await fetchList("m-a");
    expect(server.lists).toEqual([
      { baseUrl: "https://acme.example/v1", clientType: "openai-chat", apiKey: "sk-acme" },
    ]);
    // A repeated id is offered once, and every model starts ticked.
    expect(pickRows().map((row) => row.id)).toEqual(["m-a", "m-b", "m-c"]);
    expect(tickedIds()).toEqual(["m-a", "m-b", "m-c"]);
    expect(server.puts).toHaveLength(0);

    await click(pickBox("m-b")!);
    await click(button(en.models.groupImportPicked(2)));
    await waitFor(() => server.puts.length === 1);

    const put = server.puts[0]!;
    expect(put.op).toBe("createGroup");
    expect(idsIn(put, "acme")).toEqual(["m-a", "m-c"]);
    expect(idsIn(put, "custom")).toEqual([]);
    if (put.op === "createGroup") {
      expect(put.models).toHaveLength(2);
      expect(put.connection).toEqual({
        baseUrl: "https://acme.example/v1",
        clientType: "openai-chat",
        apiKey: "sk-acme",
      });
    }
    await waitFor(() => dialogs().length === 0);
    // Two imported; the repeated m-b is skipped, the unticked m-b is not counted.
    expect(toastStore.getState().items.map((t) => t.text)).toContain(en.models.groupImported(2, 1));
  });

  it("imports nothing on the second click of a double-click, and imports on a single click", async () => {
    const server = await openImport(["m-a", "m-b", "m-c"]);
    const action = button(en.models.groupImportFetch);
    await click(action);
    await waitFor(() => pickBox("m-a") !== undefined);
    // The same button now imports; a double-click's second click lands on it.
    expect(action.textContent).toBe(en.models.groupImportPicked(3));
    await run(() =>
      action.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, detail: 2 }),
      ),
    );
    expect(server.puts).toHaveLength(0);
    expect(dialogs()).toHaveLength(1);

    await click(action);
    await waitFor(() => server.puts.length === 1);
    expect(idsIn(server.puts[0]!, "acme")).toEqual(["m-a", "m-b", "m-c"]);
  });

  it("holds Import while nothing is ticked", async () => {
    const server = await openImport(["m-a", "m-b"]);
    await fetchList("m-a");
    await click(button(en.models.groupImportSelectNone));
    expect(tickedIds()).toEqual([]);
    expect(button(en.models.groupImportPicked(0)).disabled).toBe(true);

    await click(pickBox("m-b")!);
    expect(button(en.models.groupImportPicked(1)).disabled).toBe(false);
    expect(server.puts).toHaveLength(0);
  });

  it("keeps the ticks a filter hides, and Select none clears only the rows it shows", async () => {
    const plain = ["m-01", "m-02", "m-03", "m-04", "m-05", "m-06"];
    const fp8 = plain.map((id) => `${id}-fp8`);
    const server = await openImport([...plain, ...fp8]);
    await fetchList("m-01");
    await click(pickBox("m-01")!);

    await type(field(en.models.groupImportFilter), "FP8");
    expect(pickRows().map((row) => row.id)).toEqual(fp8);
    await click(button(en.models.groupImportSelectNone));
    expect(tickedIds()).toEqual([]);

    await type(field(en.models.groupImportFilter), "");
    expect(tickedIds()).toEqual(plain.slice(1));
    await click(button(en.models.groupImportPicked(5)));
    await waitFor(() => server.puts.length === 1);
    expect(idsIn(server.puts[0]!, "acme")).toEqual(plain.slice(1));
  });

  it("locks the key, the base URL and the protocol while the list is being fetched", async () => {
    const server = await openImport(["m-a"]);
    const release = server.holdListing();
    await click(button(en.models.groupImportFetch));
    await waitFor(() => server.lists.length === 1);
    expect(field(en.models.apiKey).disabled).toBe(true);
    expect(field(en.models.baseUrl).disabled).toBe(true);
    expect(protocolMenu().disabled).toBe(true);

    await run(release);
    await waitFor(() => pickBox("m-a") !== undefined);
    expect(field(en.models.apiKey).disabled).toBe(false);
    expect(protocolMenu().disabled).toBe(false);
  });

  it.each([
    {
      edited: "API key",
      edit: () => type(field(en.models.apiKey), "sk-other"),
      restore: () => type(field(en.models.apiKey), "sk-acme"),
      sent: (req: EndpointModelListRequest) => req.apiKey,
      value: "sk-other",
    },
    {
      edited: "base URL",
      edit: () => type(field(en.models.baseUrl), "https://other.example/v1"),
      restore: () => type(field(en.models.baseUrl), "https://acme.example/v1"),
      sent: (req: EndpointModelListRequest) => req.baseUrl,
      value: "https://other.example/v1",
    },
    {
      edited: "protocol",
      edit: () => pickProtocol("openai-responses"),
      restore: () => pickProtocol("openai-chat"),
      sent: (req: EndpointModelListRequest) => req.clientType,
      value: "openai-responses",
    },
  ])(
    "hides the list while the $edited differs from the fetch's, and fetches with the new one",
    async ({ edit, restore, sent, value }) => {
      const server = await openImport(["m-a", "m-b"]);
      await fetchList("m-a");
      await click(pickBox("m-b")!);

      await edit();
      expect(pickBox("m-a")).toBeUndefined();
      expect(hasButton(en.models.groupImportFetch)).toBe(true);

      // Put back, the list returns as it was left, without asking the endpoint again.
      await restore();
      expect(tickedIds()).toEqual(["m-a"]);
      expect(server.lists).toHaveLength(1);

      await edit();
      await fetchList("m-a");
      expect(server.lists.map(sent)[1]).toBe(value);
      expect(server.puts).toHaveLength(0);
    },
  );

  it.each<{ endpoint: string; listing: Listing; said: string }>([
    {
      endpoint: "cannot list models",
      listing: { ok: false, unsupported: true, message: "no models endpoint" },
      said: en.models.groupImportUnsupported,
    },
    {
      endpoint: "fails with a reason",
      listing: { ok: false, message: "401 invalid key" },
      said: en.models.groupImportFailed("401 invalid key"),
    },
    {
      endpoint: "fails without one",
      listing: { ok: false },
      said: en.models.groupImportFailed(null),
    },
    {
      endpoint: "fails as a request",
      listing: "refused",
      said: "the listing broke",
    },
    { endpoint: "lists nothing usable", listing: ["", "  "], said: en.models.groupImportEmpty },
  ])(
    "says so, points at the model-ID box it opens, and writes nothing when the endpoint $endpoint",
    async ({ listing, said }) => {
      const server = await openImport(listing);
      expect(document.querySelector("textarea")).toBeNull();
      await click(button(en.models.groupImportFetch));
      await waitFor(() => dialogs()[0]!.textContent!.includes(said));

      // Every one of these failures names the manual path, and the path is there.
      expect(dialogs()[0]!.textContent).toContain("type the model IDs below");
      expect(field(en.models.groupManualIds).tagName).toBe("TEXTAREA");
      expect(button(en.models.groupManualAdd(0)).disabled).toBe(true);
      expect(pickRows()).toEqual([]);
      expect(button(en.models.groupImportFetch).disabled).toBe(false);
      expect(server.puts).toHaveLength(0);
    },
  );

  /** The import dialog after a listing the endpoint cannot serve: the model-ID box is open. */
  async function openManual() {
    const server = await openImport({ ok: false, message: "404 page not found" });
    await click(button(en.models.groupImportFetch));
    await waitFor(() => document.querySelector("textarea") !== null);
    return server;
  }

  it("adds the typed models under the new group, each once, with its connection once", async () => {
    const server = await openManual();
    await type(field(en.models.groupManualIds), "m-x\nm-y, m-x\n\n");
    await click(button(en.models.groupManualAdd(2)));
    await waitFor(() => server.puts.length === 1);

    const put = server.puts[0]!;
    expect(put.op).toBe("createGroup");
    expect(idsIn(put, "acme")).toEqual(["m-x", "m-y"]);
    expect(idsIn(put, "custom")).toEqual([]);
    if (put.op === "createGroup") {
      expect(put.connection).toEqual({
        baseUrl: "https://acme.example/v1",
        clientType: "openai-chat",
        apiKey: "sk-acme",
      });
      // Bare rows that follow the group, like imported ones.
      const added = put.models.find((m) => m.modelId === "m-x")!;
      expect(added.baseUrl).toBeUndefined();
      expect(added.clientType).toBeUndefined();
    }
    await waitFor(() => dialogs().length === 0);
    expect(toastStore.getState().items.map((t) => t.text)).toContain(
      en.models.groupManualAdded(2, 1),
    );
  });

  it("tests the first typed id against the endpoint as typed, and writes nothing", async () => {
    const server = await openManual();
    await type(field(en.models.groupManualIds), "m-x\nm-y");
    await click(button(en.models.testConnection));
    await waitFor(() => server.testBodies.length === 1);

    expect(server.testBodies[0]).toEqual({
      provider: "acme",
      modelId: "m-x",
      baseUrl: "https://acme.example/v1",
      clientType: "openai-chat",
      apiKey: "sk-acme",
    });
    await waitFor(() =>
      toastStore.getState().items.some((t) => t.text === en.models.groupManualTestOk("m-x", 820)),
    );
    expect(server.puts).toHaveLength(0);
    expect(dialogs()).toHaveLength(1);
  });

  it("keeps the typed ids when the key changes, and a listing that then lands hides the box", async () => {
    const server = await openManual();
    await type(field(en.models.groupManualIds), "m-x");
    await type(field(en.models.apiKey), "sk-other");
    expect(field(en.models.groupManualIds).value).toBe("m-x");

    server.serveListing(["m-a"]);
    await fetchList("m-a");
    expect(document.querySelector("textarea")).toBeNull();
    expect(hasButton(en.models.groupImportPicked(1))).toBe(true);
    expect(server.puts).toHaveLength(0);
  });

  it("buildModelFieldPatch emits only explicitly dirty fields without creation-default leaks", () => {
    const base = toRow(
      model({
        provider: "custom",
        modelId: "m-blank",
        clientType: undefined,
        contextWindow: undefined,
      }),
    );
    expect(
      buildModelFieldPatch(base, { ...base, displayName: "Renamed" }, new Set(["displayName"])),
    ).toEqual({ displayName: "Renamed" });
    expect(
      buildModelFieldPatch(base, { ...base, clientType: "openai-chat" }, new Set(["clientType"])),
    ).toEqual({ clientType: "openai-chat" });
    expect(buildModelFieldPatch(base, { ...base }, new Set(["provider", "clientType"]))).toEqual(
      {},
    );
    const withCtx = toRow(
      model({ provider: "custom", modelId: "m-ctx", contextWindow: 128000, maxTokens: 4096 }),
    );
    expect(
      buildModelFieldPatch(withCtx, { ...withCtx, contextWindow: "" }, new Set(["contextWindow"])),
    ).toEqual({ contextWindow: null });
    expect(
      buildModelFieldPatch(withCtx, { ...withCtx, maxTokens: "04096" }, new Set(["maxTokens"])),
    ).toEqual({});
  });

  it("rotating only the API key on a custom row without protocol (even with trailing-space ID) does not trigger protocol detection or send clientType", async () => {
    const server = await openModelsPage([
      model({
        provider: "custom",
        modelId: "atlas-noproto ",
        displayName: "Atlas",
        clientType: undefined,
        credential: { baseUrl: "https://gw.example/v1" },
      }),
    ]);
    await editAtlas();
    await type(field(en.models.apiKey), "sk-rotated-only");
    await click(button(en.common.save));
    await waitFor(() => server.puts.length === 1);
    const req = server.puts[0]!;
    expect(req.op).toBe("update");
    if (req.op === "update") {
      expect(req.patch).toEqual({ apiKey: "sk-rotated-only" });
    }
  });

  it("ignores a late protocol probe started under another provider after reverting to the opening provider", async () => {
    const server = await openModelsPage([
      model({
        provider: "openrouter",
        modelId: "or-atlas",
        displayName: "Atlas",
        clientType: undefined,
        credential: { baseUrl: "https://gw.example/v1" },
      }),
    ]);
    server.respondToDetection({
      detected: "anthropic-messages",
      baseUrl: "https://other.example/v1",
      probes: [],
    });
    const releaseDetect = server.holdDetection();
    await editAtlas();
    const pickProvider = async (label: string) => {
      await click(
        document.querySelector<HTMLButtonElement>(
          '[role="dialog"] button[aria-haspopup="listbox"]',
        )!,
      );
      const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (o) => o.textContent?.trim() === label,
      )!;
      await click(option);
    };
    // Switch to custom, start a slow Detect probe, then revert back to OpenRouter before it lands.
    await pickProvider(providerInfo("custom")!.label);
    await waitFor(() => hasButton(en.models.detectProtocol));
    await click(button(en.models.detectProtocol));
    await pickProvider(providerInfo("openrouter")!.label);
    await run(async () => {
      releaseDetect();
      await Promise.resolve();
      await Promise.resolve();
    });

    await type(field(en.models.displayName), "Atlas Renamed");
    await click(button(en.common.save));
    await waitFor(() => server.puts.length === 1);
    const req = server.puts[0]!;
    expect(req.op).toBe("update");
    if (req.op === "update") {
      expect(req.patch).toEqual({ displayName: "Atlas Renamed" });
    }
  });
});
