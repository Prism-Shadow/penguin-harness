// @vitest-environment jsdom
/**
 * The Project's Multimodal models page while nothing can serve its rows.
 *
 * - Every row says there is no model; what to do about it, and the way to the Models page, is said
 *   once over all of them. The dialog of the Models page itself says it without the way there.
 * - A tool of another plugin has that plugin's own icon.
 * - A row a model can serve has its picker instead, and with every row served the notice is gone.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import {
  setActiveStrings,
  zh,
  en,
  AuthProvider,
  LocaleProvider,
  MachinesProvider,
  ProjectProvider,
  SessionsProvider,
} from "@prismshadow/penguin-web/internal";
import { ProjectDefaultModelsDialog } from "@prismshadow/penguin-library-model/web/models/default-models";
import { MultimodalModelsSection } from "../projects/project-dialogs/multimodal-models-section";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { PROJECT } from "@prismshadow/penguin-web/test-helpers/project-settings";
import { hasButton, mount, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";

const PLUGIN = "@penguinharness/multimodal-tools";
const PAINTER = { provider: "studio", modelId: "painter" };

/** A tool another plugin declares, and that plugin as the library lists it. */
const READER = {
  key: "ocr",
  title: { en: "Row ocr", zh: "行 ocr" },
  package: "@acme/reader",
  candidates: [],
};
const READER_ICON = "/api/plugins/reader/icon.png";

/** The six bindings the plugin declares; those named can be served by the one model there is. */
const bindings = (served: string[]) =>
  ["t2t", "search", "fetch", "t2i", "t2v", "t2s"].map((key) => ({
    key,
    title: { en: `Row ${key}`, zh: `行 ${key}` },
    package: PLUGIN,
    candidates: served.includes(key) ? [PAINTER] : [],
  }));

const section = () => h(MultimodalModelsSection, { projectId: "p1", owner: true });
const dialog = (onModelsPage: boolean) =>
  h(ProjectDefaultModelsDialog, {
    projectId: "p1",
    userId: null,
    owner: true,
    open: true,
    onClose: () => {},
    onOpenModels: () => {},
    onModelsPage,
  });

async function open(
  served: string[],
  { shown = section(), more = [] }: { shown?: ReturnType<typeof h>; more?: (typeof READER)[] } = {},
) {
  stubFetch(({ path }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/projects") return json({ projects: [PROJECT] });
    if (path === "/api/projects/p1/models") {
      const models = served.length === 0 ? [] : [{ ...PAINTER, name: "Painter", vision: true }];
      return json({ providers: {}, models });
    }
    if (path.includes("tool-bindings")) return json({ bindings: [...bindings(served), ...more] });
    if (path === "/api/plugins")
      return json({
        groups: [
          { plugins: [{ name: "reader", package: READER.package, icon: { url: READER_ICON } }] },
        ],
      });
    return apiError(404, "not_found");
  });
  const page = h(MemoryRouter, null, shown);
  await mount(
    h(
      LocaleProvider,
      null,
      h(
        AuthProvider,
        null,
        h(ProjectProvider, null, h(MachinesProvider, null, h(SessionsProvider, null, page))),
      ),
    ),
  );
  await waitFor(() => times("Row t2v") === 1);
}

const times = (text: string) => document.body.textContent!.split(text).length - 1;

describe("the Multimodal models page", () => {
  beforeAll(() => {
    localStorage.setItem("penguin.lang", "en");
    setActiveStrings(en);
  });
  afterAll(() => {
    localStorage.removeItem("penguin.lang");
    setActiveStrings(zh);
  });
  beforeEach(() => vi.stubGlobal("scrollTo", vi.fn()));
  afterEach(async () => {
    await unmountAll();
    vi.unstubAllGlobals();
  });

  it("says once what the rows without a model need", async () => {
    await open([]);
    expect(times(en.defaultModels.missing)).toBe(1);
    expect(hasButton(en.defaultModels.missingAction)).toBe(true);
    // Six bindings and the vision model, plus the words quoted by the notice itself.
    expect(times(en.defaultModels.none)).toBe(8);
  });

  it.each([
    ["with the way to the Models page", false],
    ["without it over that page itself", true],
  ])("says it in the default models dialog too, %s", async (_, onModelsPage) => {
    await open(["t2i"], { shown: dialog(onModelsPage) });
    expect(times(en.defaultModels.missing)).toBe(1);
    expect(hasButton(en.defaultModels.missingAction)).toBe(!onModelsPage);
  });

  it("marks another plugin's tool with that plugin's own icon", async () => {
    await open([], { more: [READER] });
    const row = [...document.querySelectorAll('[data-slot="item"]')].find((item) =>
      item.textContent!.includes("Row ocr"),
    )!;
    await waitFor(() => row.innerHTML.includes(READER_ICON));
  });

  it("drops the notice once every row can be served", async () => {
    await open(["t2t", "search", "fetch", "t2i", "t2v", "t2s"]);
    expect(times(en.defaultModels.missing)).toBe(0);
    expect(times(en.defaultModels.none)).toBe(0);
  });
});
