// @vitest-environment jsdom
/**
 * The models page's config dialog (the models feature's models-page.tsx) under the settings commit
 * model, on the real page against a fake of the models API.
 *
 * - A save the server refuses leaves the dialog open with the draft, and the list as it was:
 *   no row shows a change that was never written. A save that lands closes the dialog and the
 *   list shows the change.
 * - The footer's verb is Save on a saved model and Add on a new one. Add is always pressable and
 *   Save once something changed; pressing either checks the draft (the kit's Forms pattern):
 *   each wrong field says what to type, and nothing is sent.
 * - Saved models show input badges only. Fast mode stays editable where supported.
 * - Only a new model offers input switches. Add never probes them, and an untouched audio
 *   switch sends no override. Switching back off explicitly sends false.
 * - Detect tests the draft connection once per click, applies only definitive answers and
 *   ignores replies for an old connection, even while another probe is pending.
 * - With no protocol selected, a custom id uses the same compatible route for Detect and Add.
 *   Changing the route drops completed answers but preserves manual choices.
 * - A wrong field inside the folded Details opens the fold on that press, so no error is said
 *   out of view.
 * - Closing with edits asks first: "keep editing" keeps the dialog and the draft, "discard"
 *   closes it; an untouched dialog closes at once.
 * - A save that would cancel the row's running promotion asks first; an edit that leaves the
 *   price alone saves at once.
 * - The add-group dialog checks the name on Confirm (an empty or taken one is said under it, and
 *   rechecked as it changes), and asks before Esc drops a typed name.
 * - Its import holds Detect while the base URL is blank (its tooltip says why); Fetch pressed
 *   then says the URL is required under the field, whose placeholder asks for one.
 * - Import uses the detected Google GenAI protocol and normalized URL to fetch the list.
 * - Its import fetches the endpoint's list first, each model once and every one ticked; only the
 *   models left ticked are written, under the new group, beside the rows already there, with
 *   the group's connection written once; the result counts the repeats it left out as skipped,
 *   and not the models left unticked.
 * - The second click of a double-click on Fetch lands on Import and imports nothing; a single
 *   click then imports.
 * - Import pressed with nothing ticked says so and imports nothing.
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
 * - Given the provider's answer repeats a key, no failed test and no failed listing shows it.
 * - An edited key keeps what was typed in the box; a listing that then lands hides the box and
 *   offers the list.
 * - A model with no key anywhere names the variable its client reads when the server reports it
 *   set, and otherwise asks for a key; the key field is never left without a placeholder.
 * - The price fields say a model left without prices is not costed. The link to a model's price
 *   opens its dialog with Details unfolded and the cursor in the first of them.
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
  ModelsUpdateRequest,
  ProjectSummary,
} from "@prismshadow/penguin-server/api";
import { providerInfo } from "@prismshadow/penguin-server/model-catalog";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";
import {
  MULTIMODAL_TOOLS_PACKAGE,
  type ToolBinding,
  type ToolBindingUpdate,
  notifyModelsChanged,
  setActiveStrings,
  zh,
  en,
  UnsavedPrompt,
  AuthProvider,
  LocaleProvider,
  ProjectProvider,
  ThemeProvider,
} from "@prismshadow/penguin-web/internal";
import { modelEditPath, modelPricePath } from "@prismshadow/penguin-library-model/web/connect-link";
import { ModelsPage } from "@prismshadow/penguin-library-model/web/models/models-page";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import {
  button,
  click,
  dialogs,
  dialogField as field,
  hasButton,
  menuItem,
  mount,
  run,
  switchNamed,
  type,
  unmountAll,
  waitFor,
  waitForMotion,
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
  let reads = 0;
  const puts: ModelsUpdateRequest[] = [];
  /** Every binding change asked for (PATCH models/tool-bindings), as sent. */
  const patches: ToolBindingUpdate[] = [];
  /** Every connection or speed test asked for (POST models/test), by model id. */
  const tests: string[] = [];
  /** What a connection or speed test fails with; null while it succeeds. */
  let testFailure: string | null = null;
  /** The same tests, as sent. */
  const testBodies: ModelTestRequest[] = [];
  /** Every endpoint listing asked for (POST models/list), as sent. */
  const lists: EndpointModelListRequest[] = [];
  /** While set, a listing's answer waits for it. */
  let listGate: Promise<void> | null = null;
  const inputProbes: { path: string; body: unknown }[] = [];
  const inputAnswers: (Response | Promise<Response>)[] = [];
  let detection: ModelProtocolDetectResponse = { probes: [] };
  stubFetch((req) => {
    if (req.path === "/api/projects/p1/models/detect" && req.method === "POST") {
      return json(detection);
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
    if (req.path === "/api/projects/p1/models" && req.method === "GET") {
      reads += 1;
      // A page that reads in a circle would never let its test end: it gets no more answers.
      if (reads > 30) return new Promise<never>(() => {});
      return json(table);
    }
    if (req.path === "/api/projects/p1/models/test" && req.method === "POST") {
      tests.push((req.body as { modelId: string }).modelId);
      testBodies.push(req.body as ModelTestRequest);
      if (testFailure !== null) return json({ ok: false, message: testFailure });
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
    if (req.path === "/api/projects/p1/models" && req.method === "PUT") {
      const body = req.body as ModelsUpdateRequest;
      puts.push(body);
      if (refuse) {
        refuse = false;
        return apiError(400, "invalid_models", "refused by the test");
      }
      table = {
        providers: table.providers,
        models: body.models.map((entry) => {
          const before = table.models.find(
            (m) => m.provider === entry.provider && m.modelId === entry.modelId,
          );
          const keepsPromotion =
            before?.discount !== undefined &&
            entry.renamedFrom === undefined &&
            JSON.stringify(entry.pricing) === JSON.stringify(before.pricing);
          return model({
            provider: entry.provider,
            modelId: entry.modelId,
            ...(entry.displayName !== undefined ? { displayName: entry.displayName } : {}),
            ...(entry.contextWindow !== undefined ? { contextWindow: entry.contextWindow } : {}),
            ...(entry.clientType !== undefined ? { clientType: entry.clientType } : {}),
            ...(entry.pricing !== undefined ? { pricing: entry.pricing } : {}),
            ...(keepsPromotion ? { discount: before.discount } : {}),
            ...(typeof entry.baseUrl === "string"
              ? { credential: { baseUrl: entry.baseUrl } }
              : before?.credential !== undefined
                ? { credential: before.credential }
                : {}),
          });
        }),
      };
      return json(table);
    }
    return apiError(404, "not_found");
  });
  return {
    /** How often the table was asked for. */
    reads: () => reads,
    /** Somebody else changed the table. */
    become: (next: ModelInfo[]) => {
      table = { providers: {}, models: next };
    },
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
    refuseNext: () => {
      refuse = true;
    },
    /** What every later connection or speed test fails with. */
    failTests: (message: string) => {
      testFailure = message;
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
  [...document.querySelectorAll<HTMLButtonElement>("[data-model] button")].find(
    (b) => b.textContent === name,
  );

const mountModelsPage = (at = "/models") =>
  mount(
    h(
      MemoryRouter,
      { initialEntries: [at] },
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

async function openModelsPage(models?: ModelInfo[], listing?: Listing, bindings?: ToolBinding[]) {
  const server = modelsServer(models, listing, bindings);
  await mountModelsPage();
  // A search shows its matches from every provider, one table each.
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

/** Whether a button is held: disabled, or (one that keeps its tooltip reachable) aria-disabled. */
const held = (b: HTMLButtonElement) => b.disabled || b.getAttribute("aria-disabled") === "true";

/** Esc as a keyboard sends it: from the focused element, which is where the kit's dialogs hear it. */
async function pressEscape() {
  const focused = document.activeElement;
  const top = dialogs().at(-1);
  const target = focused !== null && top?.contains(focused) ? focused : (top ?? document.body);
  await run(() =>
    target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
}

/**
 * Picks `protocol` from the base URL field's protocol menu. The menu is pressed as a mouse presses it,
 * `pointerdown` first: it then opens once, a frame later. Without it the `click` opens it at once and
 * the frame opens it a second time, after the row was picked, so the next press closes it.
 */
async function pickProtocol(protocol: string) {
  const menu = protocolMenu();
  const down = new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 });
  Object.defineProperty(down, "pointerType", { value: "mouse" });
  await run(() => menu.dispatchEvent(down));
  await click(menu);
  const row = () =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((r) =>
      r.textContent?.startsWith(en.models.protocolNames[protocol]!),
    );
  await waitForMotion(() => row() !== undefined);
  await click(row()!);
}

/** Leaves the search for one provider of the list, which is unfolded where it is not in view. */
async function openProvider(id: string) {
  await type(searchBox(), "");
  const entry = () => document.querySelector<HTMLElement>(`[data-group="${id}"] button`);
  if (entry() === null) await click(document.querySelector<HTMLElement>('[data-slot="fold"]')!);
  await click(entry()!);
}

/** Runs one of a provider's actions: its "⋯" menu, then the row named `verb`. */
async function groupAction(verb: string, provider: string) {
  await openProvider(provider);
  await click(button(`${en.models.moreActions} ${providerInfo(provider)!.label}`));
  await click(menuItem(verb));
}

/** The add dialog for an endpoint, from its way in the header's menu. */
async function openAddProvider() {
  await click(button(en.models.addProvider));
  await click(menuItem(en.models.addProviderForm));
}

/** The add-group dialog in import mode for group `acme`, its endpoint filled in, the protocol picked. */
async function openImport(listing: Listing) {
  const server = await openModelsPage(undefined, listing);
  // The entry is hidden while searching: the list it would extend is being filtered.
  await type(searchBox(), "");
  await openAddProvider();
  await type(field(en.models.groupNameLabel), "acme");
  await type(field(en.models.apiKey), "sk-acme");
  await type(field(en.models.baseUrl), "https://acme.example/v1");
  await pickProtocol("openai-chat");
  return server;
}

/** The pick list's boxes on screen, each with the model id its row names. */
const pickRows = () =>
  [...document.querySelectorAll<HTMLElement>('[role="dialog"] [data-pick-row]')].map((row) => ({
    box: row.querySelector<HTMLElement>('[role="checkbox"]')!,
    id: row.getAttribute("data-pick-row") ?? "",
  }));
const pickBox = (id: string) => pickRows().find((row) => row.id === id)?.box;
const tickedIds = () =>
  pickRows()
    .filter((row) => row.box.getAttribute("aria-checked") === "true")
    .map((row) => row.id);

async function fetchList(firstId: string) {
  await click(button(en.models.groupImportFetch));
  await waitFor(() => pickBox(firstId) !== undefined);
}

/** The model ids a PUT wrote under `group`, in the order sent. */
const idsIn = (put: ModelsUpdateRequest, group: string) =>
  put.models.filter((m) => m.provider === group).map((m) => m.modelId);

/** What is said in toasts, as its kind and its words. */
let said: ReturnType<typeof hearToasts>;

const promptOpen = () => hasButton(en.common.discard);

describe("the model config dialog", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  beforeEach(() => {
    said = hearToasts();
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
    vi.restoreAllMocks();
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
    await groupAction(en.models.addToGroup, "custom");
    expect(button(en.models.addAction).disabled).toBe(false);
    // Pressed on an empty dialog, Add names the missing id and sends nothing.
    await click(button(en.models.addAction));
    expect(document.body.textContent).toContain(en.models.modelIdRequired);
    expect(server.puts).toHaveLength(0);
    await type(field(en.models.modelId), "nova-2");
    expect(document.body.textContent).not.toContain(en.models.modelIdRequired);
    await type(field(en.models.baseUrl), "https://nova.example/v1");

    server.refuseNext();
    await click(button(en.models.addAction));
    await waitFor(() => server.puts.length === 1);
    expect(dialogs()).toHaveLength(1);
    expect(field(en.models.modelId).value).toBe("nova-2");
    expect(card("nova-2")).toBeUndefined();
    expect(server.inputProbes).toEqual([]);
    expect(server.puts[0]!.models.find((m) => m.modelId === "nova-2")).not.toHaveProperty(
      "audioInput",
    );
  });

  it("shows only badges for saved custom inputs and keeps fast mode editable", async () => {
    const server = await openModelsPage([{ ...ATLAS, vision: true, audio: true }]);
    await editAtlas();
    await click(button(en.models.advanced));
    for (const word of [en.models.visionBadge, en.models.audioBadge]) {
      expect(dialogs()[0]!.textContent).toContain(word);
    }
    for (const kind of ["image", "audio"]) {
      expect(
        card("Atlas")!.closest("[data-model]")!.querySelector(`[data-modality=${kind}]`),
      ).not.toBeNull();
    }
    expect(hasButton(en.models.vision)).toBe(false);
    expect(hasButton(en.models.audioInput)).toBe(false);
    expect(hasButton(en.models.detectVision)).toBe(false);
    expect(hasButton(en.models.detectAudio)).toBe(false);
    expect(held(switchNamed(en.models.fastMode))).toBe(false);
    await type(field(en.models.displayName), "Atlas Prime");
    await click(button(en.common.save));
    await waitFor(() => server.puts.length === 1);
    expect(server.puts[0]!.models[0]).not.toHaveProperty("audioInput");
    expect(server.inputProbes).toEqual([]);
  });

  async function addCustomModel() {
    const server = await openModelsPage();
    await groupAction(en.models.addToGroup, "custom");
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
    expect(server.puts[0]!.models).toContainEqual(
      expect.objectContaining({ modelId: "nova-2", audioInput: false }),
    );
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
    expect(server.puts[0]!.models[0]).not.toHaveProperty("audioInput");
    expect(server.puts[0]!.models).toContainEqual(
      expect.objectContaining({
        modelId: "nova-2",
        clientType: "openai-responses",
        vision: false,
        audioInput: true,
      }),
    );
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
    const added = server.puts[0]!.models.find((m) => m.modelId === "nova-2")!;
    expect(added.clientType).toBe("openai-responses");
    expect(added).not.toHaveProperty("audioInput");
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
    expect(held(detect)).toBe(true);
    await run(() => second.resolve(json({ outcome: "unsupported" })));
    expect(held(detect)).toBe(false);
    expect(button(en.models.addAction).disabled).toBe(false);
  });

  it("opens the folded Details when Add finds a field inside it wrong, and sends nothing", async () => {
    const server = await openModelsPage();
    await groupAction(en.models.addToGroup, "custom");
    const fold = button(en.models.details);
    expect(fold.getAttribute("aria-expanded")).toBe("false");

    // Custom holds no base URL for its models, so a new one needs its own: the field is in view.
    await type(field(en.models.modelId), "nova-2");
    // One price without the other two is wrong, and in the fold.
    await type(field(en.models.priceOutput), "1");
    await click(button(en.models.addAction));
    expect(document.body.textContent).toContain(en.models.baseUrlRequired);
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    expect(server.puts).toHaveLength(0);
  });

  it("opens the fold when Save finds a price by modality wrong", async () => {
    const server = await openModelsPage();
    await editAtlas();
    const fold = button(en.models.advanced);
    await click(fold);
    await click(button(en.models.modalityPricesToggle));
    await type(field(`${en.models.modalityImage} · ${en.models.bucketOutput}`), ".");
    await click(fold);
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    await click(button(en.common.save));
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    expect(document.body.textContent).toContain(en.models.pricingInvalid);
    expect(server.puts).toHaveLength(0);
  });

  it("reads the table once when it changed elsewhere, and the defaults follow it", async () => {
    const server = await openModelsPage();
    await type(searchBox(), "");
    await click(button(en.models.defaultsEntry));
    await waitFor(() => document.querySelector('[data-default-row="chat"]') !== null);
    const before = server.reads();
    server.become([]);
    await run(() => notifyModelsChanged("p1"));
    await waitFor(() => document.body.textContent!.includes(en.defaultModels.nothing));
    await run(() => new Promise((done) => setTimeout(done, 50)));
    expect(server.reads()).toBe(before + 1);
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
    await click(button(en.models.advanced));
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
    expect(server.puts[0]!.models[0]!.pricing).toEqual({
      cacheRead: 0.1,
      cacheWrite: 0.2,
      output: 1,
    });
  });
  it("checks the name on Next, and asks before Esc drops a typed one", async () => {
    await openModelsPage();
    // The entry is hidden while searching: the list it would extend is being filtered.
    await type(document.querySelector(`input[placeholder="${en.models.searchPlaceholder}"]`)!, "");
    await click(button(en.models.addProvider));
    await click(menuItem(en.models.addProviderNames));
    expect(button(en.models.groupNext).disabled).toBe(false);
    await click(button(en.models.groupNext));
    expect(document.body.textContent).toContain(en.models.groupNameRequired);
    expect(dialogs()).toHaveLength(1);
    await type(field(en.models.groupNameLabel), "custom");
    expect(document.body.textContent).toContain(en.models.groupNameExists);
    // Any words do: the field says what the provider will be called, a number behind a taken one.
    await type(field(en.models.groupNameLabel), "Night Shift 网关");
    expect(document.body.textContent).toContain(en.models.groupNameShown("night_shift_wg"));
    await type(field(en.models.groupNameLabel), "Custom");
    expect(document.body.textContent).toContain(en.models.groupNameShown("custom_2"));
    await type(field(en.models.groupNameLabel), "acme");
    expect(document.body.textContent).not.toContain(en.models.groupNameExists);

    await pressEscape();
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    expect(field(en.models.groupNameLabel).value).toBe("acme");
  });

  it("opens at the price from a link to it", async () => {
    modelsServer();
    await mountModelsPage(modelPricePath("custom", "atlas-1"));
    await waitFor(() => dialogs().length === 1);
    expect(document.activeElement).toBe(field(en.models.priceCacheRead));
  });

  it("opens on the key from a refused request, and on the facts from the table", async () => {
    modelsServer();
    await mountModelsPage(modelEditPath("custom", "atlas-1"));
    await waitFor(() => dialogs().length === 1);
    expect(button(en.models.advanced).getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(field(en.models.apiKey));
    await unmountAll();
    await openModelsPage();
    await click(card("Atlas")!);
    await waitFor(() => dialogs().length === 1);
    expect(button(en.models.advanced).getAttribute("aria-expanded")).toBe("false");
  });

  it("says on each price field that a model without prices is not costed", async () => {
    await openModelsPage();
    await groupAction(en.models.addToGroup, "custom");
    await click(button(en.models.details));
    for (const label of [
      en.models.priceCacheRead,
      en.models.priceCacheWrite,
      en.models.priceOutput,
    ]) {
      const rule = document.getElementById(field(label).getAttribute("aria-describedby") ?? "");
      expect(rule?.textContent).toBe(en.models.priceBlankHint);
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
          [en.models.useAsDefault, en.models.useModel, en.models.stopUsing].includes(words),
        );
    const tagsOf = (name: string) => card(name)!.closest("[data-model]")!.textContent ?? "";

    // A tool model bound to web search wears In use, like any other binding.
    await waitFor(() => tagsOf("Seeker Search").includes(en.models.inUse));

    // A tool model: Use model, asked first, naming the jobs it takes.
    await click(card("Parakeet")!);
    await waitFor(() => hasButton(en.models.useModel));
    expect(choiceButtons()).toEqual([en.models.useModel]);
    await click(button(en.models.useModel));
    await waitFor(() => dialogs().length === 2);
    expect(dialogs()[1]!.querySelector('[data-slot="alert-dialog-title"]')?.textContent).toBe(
      en.models.useModel,
    );
    expect(dialogs()[1]!.textContent).toContain("Speech recognition");
    await click(button(en.common.confirm));
    await waitFor(() => dialogs().length === 0);
    expect(server.patches).toEqual([{ key: "s2t", model: ref(parakeet) }]);
    expect(tagsOf("Parakeet")).toContain(en.models.inUse);

    // Chosen for every job it can do, it offers to stop instead.
    await click(card("Parakeet")!);
    await waitFor(() => dialogs().length === 1);
    expect(choiceButtons()).toEqual([en.models.stopUsing]);
    await pressEscape();
    await waitFor(() => dialogs().length === 0);

    // A chat model that could also take text generation sets the chat default only.
    await editAtlas();
    expect(choiceButtons()).toEqual([en.models.useAsDefault]);
    await click(button(`${en.defaultModels.chatModel}: ${en.models.useAsDefault}`));
    await click(button(en.common.confirm));
    await waitFor(() => server.puts.length === 1);
    expect(server.puts[0]!.defaultModel).toEqual(ref(ATLAS));
    expect(server.patches).toHaveLength(1);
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
    const tagsOf = (name: string) => card(name)!.closest("[data-model]")!.textContent ?? "";
    await groupAction(en.models.speedTest, "custom");
    await click(button(en.models.speedTestStart));
    await waitFor(() => tagsOf("Parakeet").includes("820ms") && tagsOf("Atlas").includes("600ms"));

    expect(tagsOf("Reel Camera")).toContain(en.models.speedSkipped);
    expect(server.tests).toEqual(["atlas-1", "parakeet-asr"]);
  });

  it("checks a blank base URL on Fetch, and says so under the field that asks for one", async () => {
    const server = await openModelsPage();
    await type(searchBox(), "");
    await openAddProvider();
    await type(field(en.models.groupNameLabel), "acme");
    const url = field(en.models.baseUrl);
    expect(url.getAttribute("placeholder")).toBe(en.models.baseUrlExample);
    expect(document.body.textContent).not.toContain(en.models.baseUrlRequired);
    expect(held(button(en.models.detectProtocol))).toBe(true);

    // A protocol picked by hand brings Fetch; pressed with no base URL, it says so and asks nothing.
    await pickProtocol("openai-chat");
    expect(button(en.models.groupImportFetch).disabled).toBe(false);
    await click(button(en.models.groupImportFetch));
    expect(document.body.textContent).toContain(en.models.baseUrlRequired);
    expect(server.puts).toHaveLength(0);

    await type(url, "https://acme.example/v1");
    expect(held(button(en.models.detectProtocol))).toBe(false);
    expect(document.body.textContent).not.toContain(en.models.baseUrlRequired);
  });

  it("uses the detected Google GenAI protocol and normalized base URL to fetch models", async () => {
    const server = await openModelsPage(undefined, ["gemini-test"]);
    const baseUrl = "https://acme.example/api/google";
    server.respondToDetection({ detected: "google-genai", baseUrl, probes: [] });
    await type(searchBox(), "");
    await openAddProvider();
    await type(field(en.models.groupNameLabel), "acme");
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
    expect(idsIn(put, "acme")).toEqual(["m-a", "m-c"]);
    // The rows already configured are sent once, as they were.
    expect(idsIn(put, "custom")).toEqual(["atlas-1"]);
    expect(put.models).toHaveLength(3);
    expect(put.providers).toEqual({
      acme: { baseUrl: "https://acme.example/v1", clientType: "openai-chat", apiKey: "sk-acme" },
    });
    await waitFor(() => dialogs().length === 0);
    // Two imported; the repeated m-b is skipped, the unticked m-b is not counted.
    expect(said.map(([, text]) => text)).toContain(en.models.groupImported(2, 1));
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

  it("says so when Import is pressed with nothing ticked, and imports nothing", async () => {
    const server = await openImport(["m-a", "m-b"]);
    await fetchList("m-a");
    await click(button(en.models.groupImportSelectNone));
    expect(tickedIds()).toEqual([]);
    expect(button(en.models.groupImportPicked(0)).disabled).toBe(false);
    await click(button(en.models.groupImportPicked(0)));
    expect(document.body.textContent).toContain(en.models.groupImportPickNone);
    expect(server.puts).toHaveLength(0);

    await click(pickBox("m-b")!);
    expect(document.body.textContent).not.toContain(en.models.groupImportPickNone);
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
    expect(idsIn(put, "acme")).toEqual(["m-x", "m-y"]);
    expect(idsIn(put, "custom")).toEqual(["atlas-1"]);
    expect(put.providers).toEqual({
      acme: { baseUrl: "https://acme.example/v1", clientType: "openai-chat", apiKey: "sk-acme" },
    });
    // Bare rows that follow the group, like imported ones.
    const added = put.models.find((m) => m.modelId === "m-x")!;
    expect(added.baseUrl).toBeUndefined();
    expect(added.clientType).toBeUndefined();
    await waitFor(() => dialogs().length === 0);
    expect(said.map(([, text]) => text)).toContain(en.models.groupManualAdded(2, 1));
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
    await waitFor(() => said.some(([, text]) => text === en.models.groupManualTestOk("m-x", 820)));
    expect(server.puts).toHaveLength(0);
    expect(dialogs()).toHaveLength(1);
  });

  it("shows no key that the provider's answer repeats", async () => {
    const answer = "Token sk-proj-AbCdEfGh1234567890abcdefXYZ is disabled";
    const shown = "Token [redacted] is disabled";
    const toasts = () => said.map(([, text]) => text);

    // The new group's listing, then the test of a typed id.
    let server = await openImport({ ok: false, message: answer });
    server.failTests(answer);
    await click(button(en.models.groupImportFetch));
    await waitFor(() => dialogs()[0]!.textContent!.includes(en.models.groupImportFailed(shown)));
    await type(field(en.models.groupManualIds), "m-x");
    await click(button(en.models.testConnection));
    await waitFor(() => toasts().includes(en.models.groupManualTestFailed("m-x", shown)));
    await unmountAll();

    // A saved model's test, then the group's speed test.
    server = await openModelsPage();
    server.failTests(answer);
    await editAtlas();
    await click(button(en.models.testConnection));
    await waitFor(() => toasts().includes(en.models.testFailed(shown)));
    await pressEscape();
    await waitFor(() => dialogs().length === 0);
    await groupAction(en.models.speedTest, "custom");
    await click(button(en.models.speedTestStart));
    await waitFor(() => document.body.textContent!.includes(en.models.speedFailed));
    expect(document.body.innerHTML).toContain(shown);
    expect(document.body.innerHTML + toasts().join()).not.toContain("sk-proj");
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
});
