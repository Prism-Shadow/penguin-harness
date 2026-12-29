/**
 * The plugin import dialog: one tab per way in.
 *
 * - The dialog opens on the agent tab, with all four tabs offered — the agent tab, the zip, then
 *   npm and the link — and shows only the agent tab's form: one field for the source and the
 *   prompt it builds, and no file picker or package name.
 * - The link tab installs an https link through the Project's plugin route, and the npm tab a
 *   package name, each sent as typed, without the spaces around it.
 * - A value a tab does not take — a package name on the link tab, a link on the npm tab — is
 *   never sent, and the field says why (a value the dialog opened with is checked at once;
 *   one typed, when Install is pressed); a value it takes shows no reason.
 * - A link to a folder inside a repository, pasted on the link tab, is refused at the field with
 *   an "Ask an agent" action and never sent; the action leads to the agent tab holding the link
 *   as its source, so the prompt to send carries it. No other refused value offers the action.
 * - When the install fails on the server, its reason comes back to show under the field, with
 *   the report 「[报告问题]」 opens.
 * - With a machine in view, the link, the npm name and the uploaded file are each sent through
 *   that machine's tunnel (`/server/<id>/api/…`), so the machine installs into its own library,
 *   and the heading names the machine; with none, they go to this server's own route.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import {
  ImportPluginTabs,
  installFromTab,
  uploadPluginArchive,
  type ImportMachine,
  type ImportOpening,
} from "@prismshadow/penguin-library-plugin/web/plugin-import-modal";
import { setActiveStrings, en, LocaleProvider } from "@prismshadow/penguin-web/internal";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

beforeEach(() => {
  stubLocalStorage().setItem("penguin.lang", "en");
  setActiveStrings(en);
});

const PROJECT = "proj-1";
const ROUTE = `/api/projects/${PROJECT}/plugins/installed`;

/** What the server answers an install with: the Project's list, and what landed. */
const installed = (name: string) =>
  json({
    plugins: [],
    shipped: [],
    file: ".project_config.toml",
    machineId: "Self000000000000",
    restartPending: false,
    installed: { name, version: "1.0.0", library: true, modules: [] },
  });

/** Each tab's words and whether it is the selected one, in order. */
const TAB = /<button[^>]*role="tab"[^>]*aria-selected="(true|false)"[^>]*>(.*?)<\/button>/gs;

/** The dialog's body as it first renders: on the agent tab with nothing typed, or where `initial` opens it. */
const render = (initial?: ImportOpening, machine?: ImportMachine) =>
  renderToStaticMarkup(
    createElement(
      LocaleProvider,
      null,
      createElement(ImportPluginTabs, {
        projectId: PROJECT,
        ...(initial !== undefined ? { initial } : {}),
        ...(machine !== undefined ? { machine } : {}),
        onOpenChat: () => undefined,
        onLanded: () => undefined,
      }),
    ),
  );

/** The markup with its tags dropped, as a reader sees the text. */
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The words of the selected tab. */
const selectedTab = (html: string) =>
  [...html.matchAll(TAB)].filter((m) => m[1] === "true").map((m) => words(m[2]!))[0];

/** The active tab's panel: everything from the tabpanel on. */
const panelOf = (html: string) => html.slice(html.indexOf('role="tabpanel"'));

/** Every button in the markup, by its words, and whether it is disabled. */
const buttons = (html: string) =>
  [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/gs)].map((m) => ({
    words: words(m[2]!),
    disabled: m[1]!.includes('disabled=""'),
  }));

describe("the import dialog's tabs", () => {
  it("opens on the agent tab, offering all four, and shows only the agent tab's form", () => {
    const html = render();
    const tabs = [...html.matchAll(TAB)].map((m) => [m[2]!.replace(/<[^>]+>/g, ""), m[1]]);
    expect(tabs).toEqual([
      [en.plugins.importTabs.agent, "true"],
      [en.plugins.importTabs.zip, "false"],
      [en.plugins.importTabs.npm, "false"],
      [en.plugins.importTabs.link, "false"],
    ]);
    const panel = panelOf(html);
    expect(words(panel)).toContain(en.plugins.importSourceLabel);
    expect(panel.match(/<input/g)).toHaveLength(1);
    expect(panel).toContain('aria-expanded="false"');
    expect(panel).not.toContain('type="file"');
    expect(panel).not.toContain(`aria-label="${en.plugins.importNpmLabel}"`);
  });
});

describe("installing from the npm and the link tab", () => {
  it("installs a link from the link tab and a package name from the npm tab through the plugin route", async () => {
    const fetch = stubFetch((request) =>
      installed((request.body as { specifier: string }).specifier),
    );
    const link = await installFromTab(PROJECT, "link", "  https://github.com/acme/notes ");
    const name = await installFromTab(PROJECT, "npm", " @acme/notes@1.0.0");
    expect([link?.kind, name?.kind]).toEqual(["installed", "installed"]);
    expect(fetch.requests.map((r) => [r.method, r.machine, r.path, r.body])).toEqual([
      ["POST", null, ROUTE, { specifier: "https://github.com/acme/notes" }],
      ["POST", null, ROUTE, { specifier: "@acme/notes@1.0.0" }],
    ]);
  });

  it("never sends a package name from the link tab, or a link from the npm tab", async () => {
    const fetch = stubFetch(() => installed("@acme/notes"));
    expect(await installFromTab(PROJECT, "link", "@acme/notes")).toBeNull();
    expect(await installFromTab(PROJECT, "npm", "https://github.com/acme/notes")).toBeNull();
    expect(await installFromTab(PROJECT, "link", "http://example.com/notes.tgz")).toBeNull();
    expect(fetch.requests).toEqual([]);
  });

  it("hands back the server's reason and a report when the install fails", async () => {
    stubFetch(() => apiError(400, "plugin_install_failed", "npm: 404 Not Found - @acme/nope"));
    const result = await installFromTab(PROJECT, "npm", "@acme/nope");
    expect(result).toMatchObject({
      kind: "refused",
      failure: { text: expect.stringContaining("404 Not Found") },
    });
    expect(result?.kind === "refused" ? result.failure.report : null).not.toBeNull();
  });

  it("says at the field why it refuses a value it opened with, without offering an agent, and keeps Install pressable", () => {
    const reasons = [
      en.plugins.importNpmInvalid,
      en.plugins.importLinkInvalid,
      en.plugins.importLinkSubpath,
    ];
    const cases: [ImportOpening, string | null][] = [
      [{ tab: "npm", value: "https://github.com/acme/notes" }, en.plugins.importNpmInvalid],
      [{ tab: "link", value: "http://example.com/notes.tgz" }, en.plugins.importLinkInvalid],
      [{ tab: "link", value: "https://github.com/acme/notes" }, null],
    ];
    for (const [opening, reason] of cases) {
      const panel = panelOf(render(opening));
      expect(
        reasons.filter((r) => words(panel).includes(r)),
        opening.value,
      ).toEqual(reason === null ? [] : [reason]);
      expect(buttons(panel).map((b) => b.words)).not.toContain(en.plugins.importLinkAskAgent);
      // Install stays pressable: pressing it is how a wrong value gets named.
      expect(buttons(panel).find((b) => b.words === en.plugins.install)?.disabled).toBe(false);
    }
  });
});

describe("importing with a machine in view", () => {
  const GPU: ImportMachine = { machineId: "Gpu0000000000000", label: "my-gpu-server" };

  it("sends the link, the npm name and the file through the machine's tunnel, and names the machine", async () => {
    const fetch = stubFetch(() => installed("@penguinharness/use-llamafactory"));
    await installFromTab(PROJECT, "link", "https://github.com/acme/notes", GPU.machineId);
    await installFromTab(PROJECT, "npm", "@acme/notes", GPU.machineId);
    await uploadPluginArchive(PROJECT, "H4sIAAAAAAAAAwMAAAAAAAAAAAA=", false, GPU.machineId);
    expect(fetch.requests.map((r) => [r.method, r.machine, r.path])).toEqual([
      ["POST", GPU.machineId, ROUTE],
      ["POST", GPU.machineId, ROUTE],
      ["POST", GPU.machineId, `${ROUTE}/archive`],
    ]);
    // Never as a machine named in the body: the machine itself installs, links included.
    expect(fetch.requests.map((r) => r.body)).not.toContainEqual(
      expect.objectContaining({ machineId: expect.anything() }),
    );
    expect(words(render(undefined, GPU))).toContain(en.plugins.importDestinationOn(GPU.label));
    expect(words(render())).toContain(en.plugins.importDestination);
  });
});

describe("a repository folder on the link tab", () => {
  const FOLDER = "https://github.com/acme/plugins/tree/main/plugins/notes";

  it("is refused at the field, never sent, and Ask an agent carries it to the agent tab with the value", async () => {
    const linkTab = render({ tab: "link", value: FOLDER });
    expect(selectedTab(linkTab)).toBe(en.plugins.importTabs.link);
    const panel = panelOf(linkTab);
    expect(words(panel)).toContain(en.plugins.importLinkSubpath);
    expect(words(panel)).not.toContain(en.plugins.importLinkInvalid);
    const shown = buttons(panel);
    expect(shown.find((b) => b.words === en.plugins.importLinkAskAgent)?.disabled).toBe(false);
    expect(shown.find((b) => b.words === en.plugins.install)?.disabled).toBe(false);

    const fetch = stubFetch(() => installed("notes"));
    expect(await installFromTab(PROJECT, "link", FOLDER)).toBeNull();
    expect(fetch.requests).toEqual([]);

    // Where Ask an agent leads: the agent tab holding the link, in the prompt there is to send.
    const agentTab = render({ tab: "agent", value: FOLDER });
    expect(selectedTab(agentTab)).toBe(en.plugins.importTabs.agent);
    const prompt = /<pre[^>]*>(.*?)<\/pre>/s.exec(agentTab)?.[1] ?? "";
    expect(prompt).toContain(FOLDER);
    expect(prompt).toContain("plugin-porting");
  });
});
