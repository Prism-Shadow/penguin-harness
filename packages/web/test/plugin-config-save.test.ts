// @vitest-environment jsdom
/**
 * A settings group of the Settings route's plugin pages (plugin-config-card.tsx) under
 * the settings commit model, and the page's machine switch, against the plugin-config route
 * behind the fetch fake.
 *
 * - A boolean field writes the moment it is flipped, alone, to its own entry; the text typed
 *   beside it stays typed and unsaved.
 * - Turning the card's switch on is reported once the write has landed (the backend offer).
 * - A refused switch write puts the switch back and says why in a toast.
 * - Save and Reset are held while the card is as stored; a cleared number box is a change, sent
 *   as no value.
 * - A number box holding no finite number is named, and holds Save (the browser's own number
 *   box never hands one over, so the rule is checked on the draft directly).
 * - Save sends only the typed fields that changed, and the card is clean afterwards.
 * - Where a group holds others, each in a card of its own, Save and Reset stand in the card that was
 *   edited and are for that card alone; what is typed in another stays typed.
 * - Its options have a heading, except on a page that is about them alone.
 * - A field the server refuses is named under that field, which has the focus, and the card keeps
 *   its draft; of a list, the line the server names has the words under it and the focus.
 * - After a save or a reset, whose buttons go away, the focus is on the field edited last, or on the
 *   list's name when the line edited is gone.
 * - An address that is none is said in the page's language, Chinese or English, with the address.
 * - A card inside a group that is switched off stays while something typed in it is unsaved.
 * - A stored list that has an entry twice is no change.
 * - When the page reads the entries again, a clean card follows them and a dirty one keeps the
 *   typing.
 * - Picking another machine while a card is dirty asks first, and switches only on discard.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Fragment, createElement as h, useState, type ReactNode } from "react";
import type { PluginConfigEntry } from "@prismshadow/penguin-server/api";
import { hasUnsaved } from "@prismshadow/penguin-kit";
import { hearToasts } from "./helpers/toasts";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import {
  PluginCard,
  cardDraftOf,
  unparsedNumbers,
  type GroupLayout,
} from "@prismshadow/penguin-library-setting/web/plugin-config-card";
import { PluginGroupPage } from "@prismshadow/penguin-library-setting/web/plugin-group-page";
import { ConfigMachinePicker } from "@prismshadow/penguin-library-setting/web/plugins-section";
import { apiError, json, stubFetch, type FakeFetch } from "./helpers/fetch";
import "./helpers/kit-beside";

import { button, click, field, mount, run, switchNamed, type, unmountAll } from "./helpers/dom";

const ENTRY: PluginConfigEntry = {
  name: "sandbox",
  configuration: {
    title: "Sandbox",
    switch: "enabled",
    properties: {
      enabled: { type: "boolean", title: "Enable" },
      writableTemp: { type: "boolean", title: "Temporary directory writable" },
      timeout: { type: "number", title: "Timeout" },
      note: { type: "string", title: "Note" },
    },
  },
  values: { enabled: false, writableTemp: false, timeout: 30, note: "first" },
};

/** The plugin-config route: a PUT merges into the entry and answers with every entry. */
function pluginServer(): {
  fetch: FakeFetch;
  refuseNext: (code: string, message: string, details?: Record<string, string>) => void;
} {
  let entry = structuredClone(ENTRY);
  let refusal: { code: string; message: string; details?: Record<string, string> } | null = null;
  const fetch = stubFetch((request) => {
    if (request.path === "/api/admin/plugin-config" && request.method === "PUT") {
      if (refusal !== null) {
        const error = refusal;
        refusal = null;
        return json({ error }, 400);
      }
      const body = request.body as { values: Record<string, unknown> };
      entry = { ...entry, values: { ...entry.values, ...body.values } };
      return json({ plugins: [entry] });
    }
    return apiError(404, "not_found");
  });
  return {
    fetch,
    refuseNext: (code, message, details) => {
      refusal = { code, message, ...(details && { details }) };
    },
  };
}

const puts = (fetch: FakeFetch) =>
  fetch.requests.filter((r) => r.method === "PUT").map((r) => r.body);

/** The page around one card: its entries and busy flag, and a way to hand it a reload. */
const page: { reload: (entries: PluginConfigEntry[]) => void } = { reload: () => {} };

function Page({
  onSwitchedOn = () => {},
  entries: first = [ENTRY],
  headed = true,
  layout,
}: {
  onSwitchedOn?: (e: PluginConfigEntry) => void;
  entries?: PluginConfigEntry[];
  headed?: boolean;
  layout?: (group: GroupLayout) => ReactNode;
}) {
  const [entries, setEntries] = useState<PluginConfigEntry[]>(first);
  const [busy, setBusy] = useState<string | null>(null);
  page.reload = setEntries;
  return h(PluginCard, {
    headed,
    members: entries,
    machine: null,
    busy,
    setBusy,
    locale: "en",
    onStored: (stored) =>
      setEntries((prev) => prev.map((e) => (e.name === stored.name ? stored : e))),
    onStoredAll: setEntries,
    onAction: () => {},
    onSwitchedOn,
    layout,
  });
}

const listEntry = (): PluginConfigEntry => ({
  name: "plugin-index",
  configuration: { properties: { index: { type: "list", title: "Index" } } },
  values: { index: ["https://one.example", "https://two.example"] },
});

const TEMP = "Temporary directory writable";
const checked = (name: string) => switchNamed(name).getAttribute("aria-checked");

/**
 * Picks an entry of the open machine picker (a kit `Select` option) by its words, as a mouse
 * does: a press on it, then its click — the select takes a click only from a press that started
 * on the entry.
 */
async function choose(name: string): Promise<void> {
  const found = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (o) => o.textContent?.trim() === name,
  );
  if (found === undefined) throw new Error(`no option named ${JSON.stringify(name)}`);
  await run(() => found.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  await click(found);
}

describe("a plugin settings card", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  let heard: ReturnType<typeof hearToasts>;
  beforeEach(() => {
    heard = hearToasts();
  });
  afterEach(async () => {
    await unmountAll();
  });

  it("writes a flipped boolean alone, and keeps the text typed beside it unsaved", async () => {
    const server = pluginServer();
    await mount(h(Page));
    await click(switchNamed("Enable"));
    await type(field("Note"), "typed");
    await click(switchNamed(TEMP));
    expect(puts(server.fetch)).toEqual([
      { name: "sandbox", values: { enabled: true } },
      { name: "sandbox", values: { writableTemp: true } },
    ]);
    expect(checked(TEMP)).toBe("true");
    expect(field("Note").value).toBe("typed");
    expect(button("Save").disabled).toBe(false);
  });

  it("reports the card's switch turned on once the write has landed", async () => {
    pluginServer();
    const onSwitchedOn = vi.fn();
    await mount(h(Page, { onSwitchedOn }));
    await click(switchNamed("Enable"));
    expect(onSwitchedOn).toHaveBeenCalledTimes(1);
    expect(onSwitchedOn.mock.calls[0]![0].values.enabled).toBe(true);
  });

  it("puts a refused switch back and says why", async () => {
    const server = pluginServer();
    server.refuseNext("internal", "disk full");
    await mount(h(Page));
    await click(switchNamed("Enable"));
    expect(checked("Enable")).toBe("false");
    expect(heard.map(([kind]) => kind)).toEqual(["error"]);
  });

  it("holds Save and Reset while unchanged, and sends a cleared number box as no value", async () => {
    const server = pluginServer();
    await mount(h(Page));
    await click(switchNamed("Enable"));
    expect(button("Save").disabled).toBe(true);
    expect(button("Reset").disabled).toBe(true);
    await type(field("Timeout"), "");
    await click(button("Save"));
    expect(puts(server.fetch).at(-1)).toEqual({ name: "sandbox", values: { timeout: null } });
  });

  it("names a number box that holds no finite number", () => {
    const entry = { ...ENTRY, values: { ...ENTRY.values, enabled: true } };
    const draft = cardDraftOf([entry]);
    draft.drafts.sandbox = { ...draft.drafts.sandbox, timeout: "abc" };
    expect(unparsedNumbers([entry], draft)).toEqual(["sandbox\0timeout"]);
    draft.drafts.sandbox = { ...draft.drafts.sandbox, timeout: "45" };
    expect(unparsedNumbers([entry], draft)).toEqual([]);
  });

  it("saves only the typed fields that changed, and is clean afterwards", async () => {
    const server = pluginServer();
    await mount(h(Page));
    await click(switchNamed("Enable"));
    await type(field("Timeout"), "45");
    await click(button("Save"));
    expect(puts(server.fetch).at(-1)).toEqual({ name: "sandbox", values: { timeout: 45 } });
    expect(button("Save").disabled).toBe(true);
    expect(hasUnsaved()).toBe(false);
  });

  it("names a refused field under it and keeps the draft", async () => {
    const server = pluginServer();
    await mount(h(Page));
    await click(switchNamed("Enable"));
    server.refuseNext("plugin_config_invalid", '"note" must be shorter');
    await type(field("Note"), "far too long");
    await click(button("Save"));
    expect(field("Note").value).toBe("far too long");
    expect(field("Note").getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(field("Note"));
    expect(hasUnsaved()).toBe(true);
  });

  it("leaves the heading of the options out where the page says what they are", async () => {
    pluginServer();
    const enabled = [{ ...ENTRY, values: { ...ENTRY.values, enabled: true } }];
    const { container } = await mount(h(Page, { entries: enabled }));
    expect(container.textContent).toContain(en.settings.pluginPage.options);
    await unmountAll();
    const bare = await mount(h(Page, { entries: enabled, headed: false }));
    expect(bare.container.textContent).toContain("Note");
    expect(bare.container.textContent).not.toContain(en.settings.pluginPage.options);
  });

  it.each([
    // As an older server says it, naming the field and the line in the message alone.
    ["plugin_config_invalid", undefined, '"index" must be a URL: not a url'],
    [
      "invalid_http_url",
      { field: "index", value: "not a url" },
      en.errors.invalidHttpUrl("not a url"),
    ],
  ])("puts the focus on the refused line of a list (%s)", async (code, details, said) => {
    const message = '"index" must be a URL: not a url';
    stubFetch(() => json({ error: { code, message, details } }, 400));
    await mount(h(Page, { entries: [listEntry()] }));
    await type(field("Index 2"), "not a url");
    await click(button("Save"));
    expect(document.activeElement).toBe(field("Index 2"));
    const alerts = [...document.querySelectorAll('[role="alert"]')];
    expect(alerts.map((a) => a.textContent)).toEqual([said]);
    expect(field("Index 2").getAttribute("aria-describedby")).toBe(alerts[0]!.id);
    expect(field("Index 2").getAttribute("aria-invalid")).toBe("true");
    expect(field("Index 1").getAttribute("aria-invalid")).not.toBe("true");
    await type(field("Index 2"), "https://two.example/x");
    expect(field("Index 2").getAttribute("aria-invalid")).not.toBe("true");
  });

  it("gives the focus back to what was edited, after a save and after a reset", async () => {
    let entry = listEntry();
    stubFetch((request) => {
      const { values } = request.body as { values: Record<string, unknown> };
      entry = { ...entry, values };
      return json({ plugins: [entry] });
    });
    await mount(h(Page, { entries: [entry] }));
    await type(field("Index 2"), "https://three.example");
    await click(button("Save"));
    expect(document.activeElement).toBe(field("Index 2"));

    await type(field("Index 1"), "https://four.example");
    await click(button("Reset"));
    expect(field("Index 1").value).toBe("https://one.example");
    expect(document.activeElement).toBe(field("Index 1"));

    // The line is gone: the list's name has it.
    await click(button(en.settings.pluginListRemove));
    await click(button("Save"));
    expect(document.activeElement!.textContent).toContain("Index");
    expect(document.activeElement!.hasAttribute("data-plugin-field-name")).toBe(true);
  });

  it("gives the focus back to what was typed, not to what a page's own control stored", async () => {
    let entry = { ...ENTRY, values: { ...ENTRY.values, enabled: true } };
    stubFetch((request) => {
      const { values } = request.body as { values: Record<string, unknown> };
      entry = { ...entry, values: { ...entry.values, ...values } };
      return json({ plugins: [entry] });
    });
    const layout = ({ apply, ...group }: GroupLayout) =>
      h(
        Fragment,
        null,
        h("button", { onClick: () => void apply({ note: "chosen" }) }, "Choose"),
        h(PluginGroupPage, group),
      );
    await mount(h(Page, { entries: [entry], layout }));
    await type(field("Timeout"), "40");
    await click(button("Choose"));
    expect(field("Note").value).toBe("chosen");
    await click(button("Save"));
    expect(document.activeElement).toBe(field("Timeout"));
  });

  it.each([
    ["zh", zh, "「ftp://a.example」不是有效的地址"],
    ["en", en, "“ftp://a.example” isn’t a valid address"],
  ])("says in %s that an address is none, under its field", async (_, strings, words) => {
    setActiveStrings(strings);
    try {
      const server = pluginServer();
      await mount(h(Page));
      await click(switchNamed("Enable"));
      server.refuseNext("invalid_http_url", '"note" must be an http(s) URL: ftp://a.example', {
        field: "note",
        value: "ftp://a.example",
      });
      await type(field("Note"), "ftp://a.example");
      await click(button(strings.common.save));
      expect(document.body.textContent).toContain(words);
      expect(document.body.textContent).not.toContain("must be an http(s) URL");
      expect(field("Note").getAttribute("aria-invalid")).toBe("true");
      expect(heard).toEqual([]);
    } finally {
      setActiveStrings(en);
    }
  });

  it("follows a reload while clean, and keeps the typing while dirty", async () => {
    pluginServer();
    await mount(h(Page));
    await click(switchNamed("Enable"));
    const reloaded = (note: string) => [
      { ...ENTRY, values: { ...ENTRY.values, enabled: true, note } },
    ];
    await run(() => page.reload(reloaded("from the server")));
    expect(field("Note").value).toBe("from the server");
    await type(field("Note"), "mine");
    await run(() => page.reload(reloaded("again from the server")));
    expect(field("Note").value).toBe("mine");
    expect(button("Save").disabled).toBe(false);
  });

  it("offers Save and Reset in the card that was edited, for that card alone", async () => {
    const group = (name: string, title: string, parent?: string): PluginConfigEntry => ({
      name,
      ...(parent !== undefined ? { parent } : {}),
      configuration: { properties: { [name]: { type: "string", title } } },
      values: { [name]: "first" },
    });
    let stored = [
      group("registry", "Registry"),
      group("index", "Index", "registry"),
      group("mirrors", "Mirrors", "registry"),
    ];
    const fetch = stubFetch((request) => {
      if (request.method !== "PUT") return apiError(404, "not_found");
      const { name, values } = request.body as { name: string; values: Record<string, unknown> };
      stored = stored.map((e) => (e.name === name ? { ...e, values } : e));
      return json({ plugins: stored });
    });
    await mount(h(Page, { entries: stored }));
    const cardOf = (name: string) => field(name).closest('[data-slot="inset-group-content"]')!;
    const offered = (label: string) =>
      ["Registry", "Index", "Mirrors"].filter((name) =>
        [...cardOf(name).querySelectorAll("button")].some(
          (b) => b.textContent?.trim() === label && !b.disabled,
        ),
      );
    const press = (label: string, name: string) =>
      click([...cardOf(name).querySelectorAll("button")].find((b) => b.textContent === label)!);
    expect(offered("Save")).toEqual([]);
    await type(field("Mirrors"), "second");
    expect(offered("Save")).toEqual(["Mirrors"]);
    await type(field("Registry"), "other");
    expect(offered("Save")).toEqual(["Registry", "Mirrors"]);

    await press("Save", "Mirrors");
    expect(puts(fetch)).toEqual([{ name: "mirrors", values: { mirrors: "second" } }]);
    expect(offered("Save")).toEqual(["Registry"]);
    expect((field("Registry") as HTMLInputElement).value).toBe("other");
    expect(hasUnsaved()).toBe(true);

    await press("Reset", "Registry");
    expect((field("Registry") as HTMLInputElement).value).toBe("first");
    expect((field("Mirrors") as HTMLInputElement).value).toBe("second");
    expect(offered("Reset")).toEqual([]);
    expect(hasUnsaved()).toBe(false);
  });

  it("keeps a card with unsaved typing on screen when its group is switched off", async () => {
    const nested: PluginConfigEntry = {
      name: "backend",
      parent: "sandbox",
      configuration: {
        title: "Backend",
        properties: { path: { type: "string", title: "Path" } },
      },
      values: { path: "first" },
    };
    const on = { ...ENTRY, values: { ...ENTRY.values, enabled: true } };
    let stored = [on, nested];
    const fetch = stubFetch((request) => {
      if (request.method !== "PUT") return apiError(404, "not_found");
      const { name, values } = request.body as { name: string; values: Record<string, unknown> };
      stored = stored.map((e) =>
        e.name === name ? { ...e, values: { ...e.values, ...values } } : e,
      );
      return json({ plugins: stored });
    });
    await mount(h(Page, { entries: stored }));
    const card = () => document.querySelector('[data-plugin-config="backend"]');
    const press = (label: string) =>
      click([...card()!.querySelectorAll("button")].find((b) => b.textContent === label)!);
    await type(field("Path"), "typed");
    await click(switchNamed("Enable"));
    expect((field("Path") as HTMLInputElement).value).toBe("typed");
    await press("Save");
    expect(puts(fetch).at(-1)).toEqual({ name: "backend", values: { path: "typed" } });
    // With nothing left to save it goes, as the group's other options did.
    expect(card()).toBeNull();
    expect(hasUnsaved()).toBe(false);
  });

  it("holds Save for a stored list that has an address twice, until it is edited", async () => {
    const entry: PluginConfigEntry = {
      name: "index",
      configuration: { properties: { sources: { type: "list", title: "Addresses" } } },
      values: { sources: ["https://one.example", "https://one.example"] },
    };
    await mount(h(Page, { entries: [entry] }));
    expect(button("Save").disabled).toBe(true);
    expect(hasUnsaved()).toBe(false);
    await type(document.querySelector("input")!, "https://two.example");
    expect(button("Save").disabled).toBe(false);
  });

  it("draws untitled child entries flat inside the card and adds rows to an empty list", async () => {
    const members: PluginConfigEntry[] = [
      {
        name: "plugin-sources",
        configuration: {
          title: "Plugin Sources",
          properties: {
            npmRegistry: {
              type: "enum",
              title: "npm registry",
              options: [{ value: "official", title: "npm official" }],
            },
          },
        },
        values: { npmRegistry: "official" },
      },
      {
        name: "plugin-index",
        parent: "plugin-sources",
        configuration: {
          properties: {
            sources: {
              type: "list",
              title: "Plugin index",
              description: "Index catalogues",
            },
          },
        },
        values: { sources: ["https://one.example/index.json"] },
      },
      {
        name: "plugin-mirrors",
        parent: "plugin-sources",
        configuration: {
          properties: {
            mirrors: {
              type: "list",
              title: "Plugin mirrors",
              description: "Fallback mirrors",
              items: {
                options: [
                  { value: "npm-registry", title: "npmmirror" },
                  { value: "github-raw", title: "jsDelivr" },
                ],
              },
            },
          },
        },
        values: { mirrors: [] },
      },
    ];
    const fetch = stubFetch((request) => {
      if (request.path === "/api/admin/plugin-config" && request.method === "PUT") {
        const body = request.body as { name: string; values: Record<string, unknown> };
        const updated = members.map((m) =>
          m.name === body.name ? { ...m, values: { ...m.values, ...body.values } } : m,
        );
        return json({ plugins: updated });
      }
      return apiError(404, "not_found");
    });
    function SourcesCard() {
      const [list, setList] = useState<PluginConfigEntry[]>(members);
      const [busy, setBusy] = useState<string | null>(null);
      return h(PluginCard, {
        members: list,
        machine: null,
        busy,
        setBusy,
        locale: "en",
        onStored: (stored) =>
          setList((prev) => prev.map((e) => (e.name === stored.name ? stored : e))),
        onStoredAll: setList,
        onAction: () => {},
        onSwitchedOn: () => {},
      });
    }
    const root = await mount(h(SourcesCard));
    // A page's one group is named by the page's hero, not again: its fields are its Options.
    expect(root.container.textContent).toContain("Options");
    expect(root.container.textContent).toContain("Plugin mirrors");
    expect(root.container.textContent).not.toContain("plugin-index");
    expect(root.container.textContent).not.toContain("plugin-mirrors");
    const addButtons = Array.from(root.container.querySelectorAll("button")).filter(
      (b) => b.textContent?.trim() === "Add",
    );
    expect(addButtons).toHaveLength(2);
    // Adding to the empty mirrors list picks the first available option and enables its Save.
    await click(addButtons[1]!);
    const save = [
      ...root.container.querySelectorAll<HTMLButtonElement>(
        '[data-plugin-config="plugin-mirrors"] button',
      ),
    ].find((b) => b.textContent?.trim() === "Save")!;
    expect(save.disabled).toBe(false);
    await click(save);
    expect(puts(fetch)).toEqual([
      { name: "plugin-mirrors", values: { mirrors: ["npm-registry"] } },
    ]);
  });
});

describe("the Plugins page's machine switch", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("asks while a card is dirty, and switches only on discard", async () => {
    pluginServer();
    const onPick = vi.fn();
    await mount(
      h(
        "div",
        null,
        h(ConfigMachinePicker, {
          machine: null,
          machineIds: ["box-1"],
          nameOf: (id: string) => id,
          disabled: false,
          onPick,
        }),
        h(Page),
        h(UnsavedPrompt),
      ),
    );
    await click(switchNamed("Enable"));
    await type(field("Note"), "typed");
    const pick = async () => {
      await click(button("Machine"));
      await choose("box-1");
    };
    await pick();
    await click(button("Keep editing"));
    expect(onPick).not.toHaveBeenCalled();
    await pick();
    await click(button("Discard changes"));
    expect(onPick).toHaveBeenCalledWith("box-1");
    expect(field("Note").value).toBe("first");
  });
});
