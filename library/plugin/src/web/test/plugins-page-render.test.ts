/**
 * The Plugins page's pieces, rendered: the header actions, a card's actions by kind and role, a
 * server module's confirm, and the detail dialog's sections by kind.
 *
 * - The header holds the search box, the list / cards switch, an admin's "Import plugin" button
 *   with its words, and one overflow menu that no longer lists import; no grouping or sort
 *   select. A member gets no Import button.
 * - A server module's card offers an admin Install as an icon. Removal lives in the detail.
 *   A member gets its status and no way to change the server.
 * - A library plugin's card offers any member quick start and the Install icon.
 * - An installed server module and an installed plugin with no reachable launch target have a
 *   named check instead of an action, in both views of the market.
 * - A card names its category, except inside that category's own section; a package an admin
 *   installed on the server says so where a shipped one says "built in".
 * - Export offers a library plugin's package and a server module's on this server, and nothing
 *   for a module whose package is not here.
 * - Installing a server module names it and says it goes on the whole server, then says
 *   what happens to running agents.
 * - The detail dialog: a plugin of Skills shows its description and its files; a server module
 *   its description and README, and no files; one not on this server says the README comes
 *   with the install; a plugin that is both shows About, then Files.
 * - A plugin whose package carries no description shows the placeholder on its card and in its
 *   dialog, and the card still opens the dialog, files and all. A shipped package no index
 *   knows still says it ships with the build instead.
 * - A plugin whose package gives a display name shows it on the card and as the dialog's title
 *   (in the UI language). The package appears once in the facts, with or without a display
 *   name. A designated screenshot has one preview, with its caption. A module-only plugin uses
 *   its registry titles on its card, in the dialog and when searching, with the same language fallback.
 * - The dialog lists the package's author and license — a server module's from its index entry —
 *   and links only to what a browser can safely open, in a new tab: an https homepage and a
 *   `git+https://….git` repository link to their pages, a `javascript:` repository is no link,
 *   and a package carrying none of these links nowhere.
 * - A package's URL as package.json writes it (`git+https://….git`, `github:o/r`) becomes the
 *   page it names; anything not http(s) becomes no link.
 * - A plugin's MCP servers: the dialog lists each with its transport and target, a mark naming
 *   the values it needs (by their labels) and one saying it needs a sign-in; a stdio server's
 *   mark names the command it runs on this server.
 * - Installing a plugin with a stdio server asks first, and the question shows the command; an
 *   install of several plugins at once (a bulk update, a new Agent's plugins) names each plugin
 *   that runs one, with its commands.
 * - Under Installed on, an Agent whose copy waits for vault values says which; its owner gets
 *   Set up, a member is told the owner sets them. Only the owner may uninstall: a member reads
 *   "Installed" with no Uninstall behind it. Saving writes the vault with every existing
 *   key kept, the new values added, an empty field left out.
 * - The compatibility notice counts the affected plugins.
 *
 * Rendered to static markup inside the locale provider, as `owner-only-actions.test.ts` renders
 * its cards. Static markup has no layout, so how the header row wraps on a phone is not here.
 */
import { createElement, type FunctionComponent } from "react";
import { ShowcaseLayoutToggle } from "@prismshadow/penguin-ui";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import type { PluginIndexEntry, PluginItem } from "@prismshadow/penguin-server/api";
import {
  ModuleApplyBody,
  PluginCard,
  pluginArchiveUrl,
  type PluginCardProps,
} from "@prismshadow/penguin-library-plugin/web/plugin-card";
import {
  StdioDisclosure,
  StdioInstallBody,
  setUpVaultEntries,
} from "@prismshadow/penguin-library-plugin/web/plugin-mcp";
import {
  PluginDetailSections,
  type PluginDetailHead,
  type ReadmeState,
} from "@prismshadow/penguin-library-plugin/web/plugin-detail";
import { rowMatches, type PluginRow } from "@prismshadow/penguin-library-plugin/web/plugin-groups";
import {
  PluginStatusMark,
  rowTitle,
  webLink,
} from "@prismshadow/penguin-library-plugin/web/plugin-marks";
import type { PluginStatus } from "@prismshadow/penguin-library-plugin/web/plugin-status";
import { PluginsHeaderActions } from "@prismshadow/penguin-library-plugin/web/plugins-page";
import { MarketOverflowMenu } from "@prismshadow/penguin-library-plugin/web/market-overflow-menu";
import { InstalledOnSection } from "@prismshadow/penguin-library-plugin/web/plugin-installed-on";
import { setActiveStrings, en, LocaleProvider } from "@prismshadow/penguin-web/internal";
import { stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

beforeEach(() => {
  stubLocalStorage().setItem("penguin.lang", "en");
  setActiveStrings(en);
});

const inLocale = <P extends object>(child: FunctionComponent<P>, props: P) =>
  renderToStaticMarkup(createElement(LocaleProvider, null, createElement(child, props)));

/** The text a reader sees inside the button with this accessible name; undefined when absent. */
function buttonText(html: string, name: string): string | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`<button[^>]*aria-label="${escaped}"[^>]*>(.*?)</button>`, "s").exec(
    html,
  );
  return match?.[1]?.replace(/<[^>]+>/g, "").trim();
}

/** The words of every button in the markup, as a reader sees them. */
function buttonWords(html: string): string[] {
  return [...html.matchAll(/<button[^>]*>(.*?)<\/button>/gs)].map((m) => text(m[1]!).trim());
}

/** The text of the markup as a reader sees it: tags turned into spaces, entities decoded. */
const text = (html: string) =>
  html
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

const header = (
  menu: Partial<Parameters<typeof MarketOverflowMenu>[0]> = {},
  onImport?: () => void,
) =>
  inLocale(PluginsHeaderActions, {
    query: "",
    onQuery: () => undefined,
    ...(onImport !== undefined ? { onImport } : {}),
    toggle: createElement(ShowcaseLayoutToggle, {
      value: "list",
      onChange: () => undefined,
      labels: {
        group: en.plugins.layoutLabel,
        cards: en.plugins.cardsLayout,
        list: en.plugins.listLayout,
      },
    }),
    menu: createElement(MarketOverflowMenu, {
      machines: null,
      incompatible: { hidden: 0, on: true, onToggle: () => undefined },
      batch: null,
      ...menu,
    }),
  });

describe("the plugins page header", () => {
  it("holds the search box, the list / cards switch, an admin's Import plugin and one overflow menu", () => {
    const html = header({ onOpenSources: () => undefined }, () => undefined);
    expect(html).toContain(`aria-label="${en.plugins.searchPlaceholder}"`);
    expect(html).not.toContain(`aria-label="${en.plugins.groupByLabel}"`);
    expect(html).not.toContain(`aria-label="${en.plugins.sortLabel}"`);
    // The switch's two icons, Import with its words, and the menu's trigger.
    expect([...html.matchAll(/<button/g)]).toHaveLength(4);
    expect(html).toContain(`aria-label="${en.plugins.listLayout}"`);
    expect(html).toContain(`aria-label="${en.plugins.cardsLayout}"`);
    expect(html).toContain(`aria-label="${en.plugins.market.more}"`);
    expect(buttonWords(html)).toContain(en.plugins.importPlugin);
  });

  it("offers a member no Import, and no overflow menu with nothing in it", () => {
    const html = header();
    expect(buttonWords(html)).not.toContain(en.plugins.importPlugin);
    expect(html).not.toContain(`aria-label="${en.plugins.market.more}"`);
  });
});

const BWRAP: PluginIndexEntry = {
  name: "@penguinharness/sandbox-bwrap",
  version: "0.2.3",
  description: "Bubblewrap sandbox backend.",
  descriptionZh: "Bubblewrap 沙箱后端。",
  shortDescription: "Linux: confine file writes.",
  authors: ["Prism Shadow"],
  license: "Apache-2.0",
  categories: ["sandbox"],
};

const moduleRow = (state: "none" | "active", shipped = true): PluginRow => ({
  key: "module:@penguinharness/sandbox-bwrap",
  name: "sandbox-bwrap",
  category: "sandbox",
  module: { specifier: BWRAP.name, entry: BWRAP, state, shipped },
});

const LIBRARY: PluginItem = {
  name: "data-analysis",
  description: "Data analysis.",
  version: "0.2.13",
  package: "@penguinharness/data-analysis",
  source: "builtin",
  skills: [{ name: "data-analysis", description: "", version: "2026.10.04.1" }],
  hooks: [],
  mcpServers: [],
};
const libraryRow: PluginRow = {
  key: "library:data-analysis",
  name: "data-analysis",
  category: "office-productivity",
  library: LIBRARY,
};

const card = (row: PluginRow, isAdmin: boolean, overrides: Partial<PluginCardProps> = {}) =>
  inLocale(PluginCard, {
    row,
    status: row.module?.state === "active" ? "installed" : "available",
    usage: row.library === undefined ? null : { usedBy: [], behind: [] },
    categoryTitle: "Agent Sandbox",
    showCategory: true,
    targets: [],
    installed: new Map(),
    canQuickStart: true,
    isAdmin,
    busy: false,
    blocked: false,
    onQuickStart: () => undefined,
    onToggleInstall: () => Promise.resolve(true),
    onUpdateOutdated: () => Promise.resolve(),
    onModuleApply: () => undefined,
    isOwner: false,
    projectId: null,
    onMcpChanged: () => undefined,
    ...overrides,
  });

describe("a removable workbench plugin", () => {
  it("does not identify bundled or manually installed workbenches as built in", () => {
    for (const source of ["builtin", "installed"] as const) {
      const html = card(
        {
          ...libraryRow,
          library: { ...LIBRARY, source, workbenches: [{ name: "sample", version: "1.0.0" }] },
        },
        true,
      );
      expect(html).not.toContain(en.plugins.builtin);
    }
    expect(card({ ...libraryRow, library: { ...LIBRARY, source: "builtin" } }, true)).toContain(
      en.plugins.builtin,
    );
  });
});

describe("a server module's card", () => {
  const install = `${en.skills.install} sandbox-bwrap`;
  const expectNoRemoval = (html: string) => {
    for (const label of [en.plugins.uninstallRun.fromProject, en.plugins.uninstallRun.fromServer]) {
      expect(buttonText(html, `${label} · sandbox-bwrap`)).toBeUndefined();
    }
  };
  const installTag = (html: string) =>
    new RegExp(`<button[^>]*aria-label="${install}"[^>]*>`).exec(html)?.[0] ?? "";

  it.each([false, true])(
    "offers admins Install for an available module and leaves Uninstall to the detail (bundled: %s)",
    (shipped) => {
      const available = card(moduleRow("none", shipped), true);
      const listed = card(moduleRow("active", shipped), true);
      expect(buttonText(available, install)).toBe("");
      expect(installTag(available)).not.toContain('disabled=""');
      expect(buttonText(listed, install)).toBeUndefined();
      for (const html of [available, listed]) expectNoRemoval(html);
    },
  );

  it.each([false, true])(
    "shows a member the module's status and holds server changes for admins (bundled: %s)",
    (shipped) => {
      const row = moduleRow("none", shipped);
      row.module!.entry = {
        ...BWRAP,
        offline: { version: BWRAP.version, library: false, modules: true },
      };
      const available = card(row, false);
      const listed = card(moduleRow("active", shipped), false);
      expect(installTag(available)).toContain('disabled=""');
      expect(installTag(available)).toContain(
        `data-tooltip="${en.plugins.installModel.adminOnly}"`,
      );
      expect(buttonText(listed, install)).toBeUndefined();
      for (const html of [available, listed]) expectNoRemoval(html);
      expect(text(available)).toContain(en.plugins.status.available);
      expect(text(listed)).toContain(en.plugins.status.installed);
      expect(text(available)).toContain("Linux: confine file writes.");
      expect(text(available)).toContain("v0.2.3");
    },
  );
});

describe("a library plugin's card", () => {
  it("offers any member quick start and installing it on Agents", () => {
    const html = card(libraryRow, false, { categoryTitle: "Office Productivity" });
    expect(buttonText(html, `${en.skills.install} data-analysis`)).toBe("");
    expect(buttonText(html, `${en.skills.quickInvoke} data-analysis`)).toBe(en.skills.quickInvoke);
    expect(text(html)).toContain("v0.2.13");
  });
});

describe("the market row's one action", () => {
  const market = {
    marketCard: true,
    currentAgentId: "alice",
    showPackageUpdates: true,
    onOpenChat: () => undefined,
  };
  const alice = {
    key: "alice",
    agent: { agentId: "alice", name: "Alice" },
    machine: null,
  } as unknown as PluginCardProps["targets"][number];
  /** Each action and the verb leading its English accessible name. */
  const actions = (html: string) =>
    [...html.matchAll(/<button[^>]*data-market-action="([^"]+)"[^>]*>/g)].map(
      ([button, kind]) => `${kind}: ${/aria-label="([^" ]+)/.exec(button)?.[1]}`,
    );
  const installedOnAlice = new Map([
    [
      "alice",
      { skills: new Map([["data-analysis", "2026.10.04.1"]]), hooks: new Map(), mcp: new Map() },
    ],
  ]);

  it("offers Install, and nothing else, for a plugin no Agent has", () => {
    const html = card(libraryRow, false, { ...market, targets: [alice] });
    expect(actions(html)).toEqual(["install: Install"]);
    expect(buttonText(html, en.plugins.market.installNamed("data-analysis"))).toBe("");
    expect(buttonText(html, `${en.skills.quickInvoke} data-analysis`)).toBeUndefined();
  });

  it("offers Open once an Agent carries it, naming the Agent it opens with", () => {
    const html = card(libraryRow, false, {
      ...market,
      targets: [alice],
      installed: installedOnAlice,
      usage: { usedBy: ["alice"], behind: [], lastSeen: [] },
    });
    expect(actions(html)).toEqual([`open: ${en.plugins.openApp}`]);
    expect(buttonText(html, en.plugins.market.openNamed("data-analysis"))).toBe("");
    // No workbench: Open starts a chat with the Agent, and says so.
    expect(html).toContain(en.plugins.market.openChatWith("Alice"));
    expect(text(html)).toContain(en.plugins.usedByAgents(1));
  });

  it.each(["row", "cover"] as const)(
    "shows a named, wordless status in a %s when there is nothing to open",
    (layout) => {
      const running = card(moduleRow("active"), true, { ...market, layout });
      const offline = card(libraryRow, false, {
        ...market,
        layout,
        targets: [{ ...alice, machine: { machineId: "gpu", label: "GPU", live: false } }],
        installed: installedOnAlice,
        usage: { usedBy: ["alice"], behind: [], lastSeen: ["alice"] },
        status: "installed",
      });
      for (const html of [running, offline]) {
        expect(actions(html)).toEqual([]);
        expect(text(html)).not.toContain(en.plugins.market.installed);
        expect(html).toContain(`role="img" aria-label="${en.plugins.market.installed}"`);
      }
      expect(running).toContain(`data-tooltip="${en.plugins.marketServerInstalled}"`);
      expect(offline).toContain(en.plugins.statusHint.lastSeenOn(1).trim());
      expect(actions(card(moduleRow("none"), true, { ...market, layout }))).toEqual([
        "install: Install",
      ]);
    },
  );

  it("holds a member's Install on a server package, saying only an admin changes the server", () => {
    const row = moduleRow("none", false);
    row.module!.entry = {
      ...BWRAP,
      offline: { version: BWRAP.version, library: false, modules: true },
    };
    const html = card(row, false, market);
    const tag = /<button[^>]*data-market-action="install"[^>]*>/.exec(html)?.[0] ?? "";
    expect(tag).toContain('disabled=""');
    expect(tag).toContain(en.plugins.installModel.adminOnly);
  });

  it("shows no action while an Agent's list is still coming, and says an update waits in the meta line", () => {
    expect(actions(card(libraryRow, false, { ...market, pending: true }))).toEqual([]);
    const behind = card(libraryRow, false, {
      ...market,
      targets: [alice],
      installed: installedOnAlice,
      usage: { usedBy: ["alice"], behind: ["alice"], lastSeen: [] },
    });
    expect(text(behind)).toContain(`${en.plugins.market.updatable} · ${en.agent.agentCount(1)}`);
    expect(actions(behind)).toEqual([`open: ${en.plugins.openApp}`]);
  });

  it("says in the meta line that this build cannot fully run it, the reason on hover", () => {
    const base = moduleRow("active");
    const row: PluginRow = {
      ...base,
      module: { ...base.module!, unsatisfied: "needs a newer sandbox" },
    };
    const html = card(row, true, market);
    expect(text(html)).toContain(en.plugins.market.cannotRunHere);
    expect(html).toContain(`data-tooltip="${en.plugins.runsPartly("needs a newer sandbox")}"`);
  });

  it("keeps the same one action on the card view", () => {
    const html = card(libraryRow, false, { ...market, layout: "cover", targets: [alice] });
    expect(actions(html)).toEqual(["install: Install"]);
    expect(buttonText(html, en.plugins.market.installNamed("data-analysis"))).toBe("");
    expect(buttonWords(html)).not.toContain(en.skills.quickInvoke);
  });
});

describe("a card's category", () => {
  it("is named on the card, except inside the category's own section", () => {
    const tagged = card(libraryRow, false, { categoryTitle: "Office Productivity" });
    expect(text(tagged)).toContain("Office Productivity");
    const inSection = card(libraryRow, false, {
      categoryTitle: "Office Productivity",
      showCategory: false,
    });
    expect(text(inSection)).not.toContain("Office Productivity");
    // The other tags stay.
    expect(text(inSection)).toContain(en.plugins.builtin);
  });
});

describe("where a plugin comes from", () => {
  it("tags a package an admin installed on the server, where a shipped one is built in", () => {
    const installed = card(
      {
        ...libraryRow,
        library: { ...LIBRARY, package: "@acme/data-analysis", source: "installed" },
      },
      false,
    );
    expect(text(installed)).toContain(en.plugins.installedOnServer);
    expect(text(installed)).not.toContain(en.plugins.builtin);
    const shipped = card(libraryRow, false);
    expect(text(shipped)).toContain(en.plugins.builtin);
    expect(text(shipped)).not.toContain(en.plugins.installedOnServer);
  });
});

describe("exporting a plugin", () => {
  it("offers a library plugin's package and a server module's on this server, and nothing for one not here", () => {
    expect(pluginArchiveUrl(libraryRow)).toBe("/api/plugins/data-analysis/archive");
    expect(pluginArchiveUrl(moduleRow("active"))).toBe(
      "/api/plugins/registry/archive?name=%40penguinharness%2Fsandbox-bwrap",
    );
    // Shipped with the build, so on this server even before anything lists it.
    expect(pluginArchiveUrl(moduleRow("none"))).not.toBeNull();
    expect(pluginArchiveUrl(moduleRow("none", false))).toBeNull();
  });
});

describe("installing a server module", () => {
  it("names it and says it goes on the whole server, then what it costs the runs in progress", () => {
    const html = text(inLocale(ModuleApplyBody, { mode: "install", name: "sandbox-bwrap" }));
    const body = html.indexOf(en.plugins.applyConfirmInstallBody("sandbox-bwrap"));
    const cost = html.indexOf(en.plugins.applyConfirmWarning(true));
    expect(body).toBeGreaterThanOrEqual(0);
    expect(cost).toBeGreaterThan(body);
  });
});

const HEAD: PluginDetailHead = {
  status: createElement(PluginStatusMark, { status: "installed", hint: "" }),
  categoryTitle: "Agent Sandbox",
  usedBy: null,
};
const sections = (row: PluginRow, readme: ReadmeState) =>
  text(
    inLocale(PluginDetailSections, {
      row,
      head: HEAD,
      readme,
      files: row.library !== undefined ? createElement("p", null, "FILE-BROWSER") : null,
      locale: "en",
    }),
  );

describe("the detail dialog", () => {
  it("promotes the selected screenshot with its caption and leaves other shots in the gallery", () => {
    const shot = {
      url: "https://example.org/report.png",
      thumbUrl: "https://example.org/thumb.png",
      caption: "Report view",
    };
    const other = { url: "https://example.org/table.png" };
    const render = (selected: boolean) =>
      inLocale(PluginDetailSections, {
        row: libraryRow,
        head: HEAD,
        readme: { kind: "none" },
        files: null,
        locale: "en",
        art: { screenshots: [other, shot], ...(selected ? { coverShot: shot } : {}) },
      });
    const regular = render(false);
    const regularHeader = regular.split("</header>")[0];
    expect(regularHeader).not.toContain('data-part="cover"');
    expect(regularHeader).not.toContain(shot.url);
    expect(regular).toContain(`src="${shot.thumbUrl}"`);
    expect(regular).toContain(`srcSet="${shot.thumbUrl} 640w, ${shot.url} 1600w"`);
    expect(regular).toContain('sizes="auto, 50vw"');
    const promoted = render(true);
    const [header, body] = promoted.split("</header>");
    expect(header).toContain(`src="${shot.url}"`);
    expect(header).toContain('loading="eager"');
    expect(header).toContain(`srcSet="${shot.thumbUrl} 640w, ${shot.url} 1600w"`);
    expect(text(header!)).toContain(shot.caption);
    expect(body).not.toContain(shot.thumbUrl);
    expect(body).not.toContain(shot.caption);
    expect(body).toContain(`src="${other.url}"`);
  });

  it("shows a plugin of Skills its description and its files, with no README to speak of", () => {
    const html = sections(libraryRow, { kind: "none" });
    expect(html).toContain("Data analysis.");
    expect(html).toContain(en.plugins.detailFiles);
    expect(html).toContain("FILE-BROWSER");
    expect(html).not.toContain(en.plugins.readmeAfterInstall);
  });

  it("shows a server module its description and README, and no files", () => {
    const html = sections(moduleRow("active"), { kind: "text", text: "# Requirements\n\nLinux." });
    expect(html).toContain("Bubblewrap sandbox backend.");
    expect(html).toContain("Requirements");
    // The package name as it reads: the facts row lets a line break after the scope's slash.
    expect(html.replace(/\/ /g, "/")).toContain(BWRAP.name);
    expect(html).not.toContain(en.plugins.detailFiles);
  });

  it("says a module not on this server shows its README once installed", () => {
    const html = sections(moduleRow("none", false), { kind: "after-install" });
    expect(html).toContain("Bubblewrap sandbox backend.");
    expect(html).toContain(en.plugins.readmeAfterInstall);
  });

  it("shows a plugin that is both its About section, then its files", () => {
    const both: PluginRow = { ...libraryRow, module: moduleRow("active").module };
    const html = sections(both, { kind: "text", text: "# Usage" });
    const about = html.indexOf(en.plugins.detailDescription);
    expect(about).toBeGreaterThanOrEqual(0);
    expect(html.indexOf("Usage")).toBeGreaterThan(about);
    expect(html.indexOf(en.plugins.detailFiles)).toBeGreaterThan(html.indexOf("Usage"));
  });
});

describe("a plugin with no description", () => {
  const bare: PluginRow = { ...libraryRow, library: { ...LIBRARY, description: "" } };

  it("shows the placeholder on its card, which still opens its dialog, and in the dialog", () => {
    const html = card(bare, false);
    // The placeholder sits in the card's body, the button that opens the dialog.
    expect(buttonWords(html).some((w) => w.includes(en.plugins.noDescription))).toBe(true);
    const dialog = sections(bare, { kind: "none" });
    expect(dialog).toContain(en.plugins.noDescription);
    expect(dialog).toContain("FILE-BROWSER");
  });

  it("leaves a shipped package no index knows saying it ships with the build, not the placeholder", () => {
    const unknown: PluginRow = {
      key: "module:@penguinharness/sandbox-dsh",
      name: "sandbox-dsh",
      category: "sandbox",
      module: {
        specifier: "@penguinharness/sandbox-dsh",
        entry: undefined,
        state: "none",
        shipped: true,
      },
    };
    for (const html of [text(card(unknown, false)), sections(unknown, { kind: "none" })]) {
      expect(html).toContain(en.plugins.shippedNoEntry);
      expect(html).not.toContain(en.plugins.noDescription);
    }
  });
});

describe("a plugin's display name", () => {
  const titled: PluginRow = {
    key: "library:notes",
    name: "notes",
    category: "other",
    library: {
      ...LIBRARY,
      name: "notes",
      title: "Notes Pro",
      titleZh: "笔记专业版",
      package: "@acme/notes",
      source: "installed",
    },
  };

  it("uses the display name on the card and dialog, keeping the package in the facts alone", () => {
    const onCard = text(card(titled, false));
    expect(onCard).toContain("Notes Pro");
    expect(onCard).not.toMatch(/\bnotes\b/);
    expect(rowTitle(titled, "en")).toBe("Notes Pro");
    expect(rowTitle(titled, "zh")).toBe("笔记专业版");
    // Counted as the name reads: the facts row lets a line break after the scope's slash.
    const times = (text: string, part: string) => text.replace(/\/ /g, "/").split(part).length - 1;
    expect(times(sections(titled, { kind: "none" }), "@acme/notes")).toBe(1);
    // Without a display name the plugin's name stands, and no package line joins it: the
    // package is named in the facts column alone.
    expect(rowTitle(libraryRow, "en")).toBe("data-analysis");
    expect(times(sections(libraryRow, { kind: "none" }), LIBRARY.package)).toBe(1);
  });
});

describe("a module-only plugin's display name", () => {
  it("uses and searches the registry titles, falling back to English or the package name", () => {
    const row: PluginRow = {
      key: "module:@acme/runner",
      name: "runner",
      category: "sandbox",
      module: {
        specifier: "@acme/runner",
        state: "none",
        shipped: true,
        entry: {
          name: "@acme/runner",
          version: "1",
          description: "",
          authors: [],
          license: "MIT",
          title: "Task runner",
          titleZh: "任务执行器",
        },
      },
    };
    expect(text(card(row, false))).toContain("Task runner");
    expect(rowTitle(row, "zh")).toBe("任务执行器");
    expect(rowMatches(row, "TASK RUNNER")).toBe(true);
    expect(rowMatches(row, "任务执行器")).toBe(true);
    delete row.module!.entry!.titleZh;
    expect(rowTitle(row, "zh")).toBe("Task runner");
    delete row.module!.entry!.title;
    expect(rowTitle(row, "en")).toBe("runner");
    row.module!.entry = undefined;
    expect(rowTitle(row, "zh")).toBe("runner");
  });
});

describe("the package's own details in the dialog", () => {
  /** Every link in the markup: where it goes, its name, and whether it opens apart from this page. */
  const links = (html: string) =>
    [...html.matchAll(/<a\s([^>]*)>/g)].map((m) => ({
      href: /href="([^"]*)"/.exec(m[1]!)?.[1],
      name: /aria-label="([^"]*)"/.exec(m[1]!)?.[1],
      apart: m[1]!.includes('target="_blank"') && m[1]!.includes('rel="noopener noreferrer"'),
    }));
  const details = (row: PluginRow) =>
    inLocale(PluginDetailSections, {
      row,
      head: HEAD,
      readme: { kind: "none" },
      files: null,
      locale: "en",
    });

  it("shows the author and license, and links only what a browser can safely open, in a new tab", () => {
    const html = details({
      ...libraryRow,
      library: {
        ...LIBRARY,
        author: "Acme Labs",
        license: "MIT",
        homepage: "https://acme.example/notes",
        repository: "javascript:alert(1)",
      },
    });
    // Each in its own row of the facts column, under its label.
    expect(text(html)).toContain(`${en.plugins.fact.author} Acme Labs`);
    expect(text(html)).toContain(`${en.plugins.fact.license} MIT`);
    expect(links(html)).toEqual([
      { href: "https://acme.example/notes", name: en.plugins.detailHomepage, apart: true },
    ]);
    expect(html).not.toContain("javascript:");
    // A repository as npm writes it links to its page.
    const repositoryOnly = details({
      ...libraryRow,
      library: { ...LIBRARY, repository: "git+https://github.com/acme/notes.git" },
    });
    expect(links(repositoryOnly)).toEqual([
      { href: "https://github.com/acme/notes", name: en.plugins.detailRepository, apart: true },
    ]);
    // A server module's come from its index entry; a package with none of them links nowhere.
    const moduleFacts = text(details(moduleRow("none", false)));
    expect(moduleFacts).toContain(`${en.plugins.fact.author} Prism Shadow`);
    expect(moduleFacts).toContain(`${en.plugins.fact.license} Apache-2.0`);
    expect(links(details(libraryRow))).toEqual([]);
  });

  it("turns a URL as package.json writes it into the page it names, and anything else into no link", () => {
    expect(webLink("git+https://github.com/acme/notes.git")).toBe("https://github.com/acme/notes");
    expect(webLink("github:acme/notes")).toBe("https://github.com/acme/notes");
    expect(webLink("http://acme.example/notes")).toBe("http://acme.example/notes");
    for (const unsafe of [
      "javascript:alert(1)",
      "git+ssh://git@github.com/acme/notes.git",
      "file:///srv/notes",
      "acme/notes",
      undefined,
    ]) {
      expect(webLink(unsafe), String(unsafe)).toBeNull();
    }
  });
});

describe("a plugin's MCP servers", () => {
  const MAIL: PluginItem = {
    ...LIBRARY,
    name: "mail",
    package: "@acme/mail",
    source: "installed",
    skills: [],
    mcpServers: [
      {
        name: "mail",
        transport: "http",
        target: "https://mail.example.com/mcp",
        setup: [{ key: "MAIL_CLIENT_ID", label: "OAuth client ID" }, { key: "MAIL_CLIENT_SECRET" }],
        oauth: true,
        signIn: true,
      },
      {
        name: "mail-local",
        transport: "stdio",
        target: "node ${PLUGIN_ROOT}/server.mjs",
        setup: [],
        oauth: false,
        signIn: false,
      },
    ],
  };
  const mailRow: PluginRow = {
    key: "library:mail",
    name: "mail",
    category: "other",
    library: MAIL,
  };

  it("lists each in the dialog with its target and marks for the values and the sign-in it needs", () => {
    const html = inLocale(PluginDetailSections, {
      row: mailRow,
      head: HEAD,
      readme: { kind: "none" },
      files: null,
      locale: "en",
    });
    expect(text(html)).toContain(en.plugins.detailMcpServers);
    expect(text(html)).toContain("https://mail.example.com/mcp");
    expect(html).toContain(
      `aria-label="${en.plugins.mcpNeedsSetup(["OAuth client ID", "MAIL_CLIENT_SECRET"])}"`,
    );
    expect(html).toContain(`aria-label="${en.plugins.mcpSignIn}"`);
    expect(html).toContain(
      `aria-label="${en.plugins.mcpRunsCommand("node ${PLUGIN_ROOT}/server.mjs")}"`,
    );
    expect(text(html)).not.toContain(en.plugins.detailFiles);
  });

  it("asks before a stdio server is installed, showing the command it runs here", () => {
    const html = text(
      inLocale(StdioInstallBody, {
        plugin: MAIL,
        lead: en.plugins.installStdioTitle("mail", "General Agent"),
      }),
    );
    expect(html).toContain("Install mail on General Agent?");
    expect(html).toContain(
      en.plugins.installStdioBody("mail-local", "node ${PLUGIN_ROOT}/server.mjs"),
    );
    expect(html).not.toContain("https://mail.example.com/mcp");
  });

  it("names the commands an install of several plugins runs here under each plugin's title, and nothing for plugins without one", () => {
    const html = text(
      inLocale(StdioDisclosure, { plugins: [LIBRARY, { ...MAIL, title: "Mail tools" }] }),
    );
    expect(html).toContain("Mail tools");
    expect(html).toContain(
      en.plugins.installStdioBody("mail-local", "node ${PLUGIN_ROOT}/server.mjs"),
    );
    expect(html).not.toContain("data-analysis");
    expect(inLocale(StdioDisclosure, { plugins: [LIBRARY] })).toBe("");
  });

  it("names the values an Agent's copy waits for in the detail, and offers its owner Set up and Remove", () => {
    const section = (isOwner: boolean) =>
      inLocale(InstalledOnSection, {
        rows: [
          {
            key: "default_agent",
            agentId: "default_agent",
            name: "General Agent",
            machine: null,
            outdated: false,
            mcp: { missingKeys: ["MAIL_CLIENT_SECRET"], signIn: true },
            held: null,
          },
        ],
        isOwner,
        onUpdate: () => undefined,
        onSetUp: () => undefined,
        onUninstall: () => undefined,
      });
    const owner = section(true);
    expect(buttonText(owner, `${en.plugins.setUp} General Agent`)).toBe(en.plugins.setUp);
    expect(owner).toContain(
      `${en.plugins.mcpNeedsSetup(["MAIL_CLIENT_SECRET"])} · ${en.plugins.mcpSetUpWhere}`,
    );
    expect(buttonText(owner, `${en.plugins.uninstallRun.fromAgent} · General Agent`)).toBe(
      en.plugins.uninstallRun.fromAgent,
    );
    const member = section(false);
    expect(buttonText(member, `${en.plugins.setUp} General Agent`)).toBeUndefined();
    // Uninstalling is the owner's alone: a member sees who has it and nothing more.
    expect(
      buttonText(member, `${en.plugins.uninstallRun.fromAgent} · General Agent`),
    ).toBeUndefined();
    expect(text(member)).toContain("General Agent");
    expect(member).toContain(
      `${en.plugins.mcpNeedsSetup(["MAIL_CLIENT_SECRET"])} · ${en.plugins.mcpSetUpByOwner}`,
    );
  });

  it("saves Set up as the whole vault: every existing key kept, new values added, empty fields left out", () => {
    expect(
      setUpVaultEntries(["OPENAI_API_KEY", "MAIL_CLIENT_ID"], {
        MAIL_CLIENT_ID: "replaced-id",
        MAIL_CLIENT_SECRET: "new-secret",
        MAIL_TEAM: "",
      }),
    ).toEqual([
      { key: "OPENAI_API_KEY" },
      { key: "MAIL_CLIENT_ID", value: "replaced-id" },
      { key: "MAIL_CLIENT_SECRET", value: "new-secret" },
    ]);
  });
});
