/**
 * What the Settings search looks through, shared by the sidebar, the phone's list and the search
 * palette: the app's own rows (settings-search.ts), then what is installed — the settings a
 * contributed page names, each plugin with a page, and, for an admin, every option of the plugins'
 * settings groups as its page draws it now. The plugins are read once someone searches, and join
 * the results when they are in.
 */
import { useCallback, useMemo } from "react";
import type { SettingsSectionCode } from "@prismshadow/penguin-web-plugin";
import type {
  PluginConfigEntry,
  PluginConfigField,
} from "@prismshadow/penguin-library-plugin/types";
import {
  en,
  newPlace,
  pageOfPart,
  useCompany,
  useSessionsIfAny,
  useSidebarMaterial,
  zh,
  type PluginIconSource,
  type SettingsCategoryKey,
} from "@prismshadow/penguin-web/internal";
import {
  entryPlugin,
  isSandboxBackend,
  pluginOf,
  pluginPages,
  type PluginPage,
} from "./lib/plugin-pages";
import { drawnFields, fieldAnchor, switchedOff } from "./plugin-config-draft";
import { SANDBOX_GROUP } from "./plugin-config-groups";
import { usePluginPagesIndex, type PluginPagesIndex } from "./plugin-pages-index";
import { contributedVisible, useSettingsModel, type SettingsModel } from "./settings-model";
import { settingsReturnPath } from "./settings-runtime";
import {
  SEARCH_ROWS,
  searchSettings,
  type Named,
  type SearchResult,
  type SearchRow,
} from "./settings-search";

/** The address of a plugin's page: a sandbox backend's is under the sandbox. */
const pluginPlace = (pkg: string): { category: SettingsCategoryKey; sub: readonly string[] } => ({
  category: isSandboxBackend(pkg) ? "access" : "plugins",
  sub: [pkg],
});

/** Plugin sources: the page of the options that belong to no plugin. */
const SOURCES = {
  category: "plugins" as const,
  sub: ["sources"],
  icon: "pluginSources",
  within: { zh: zh.settings.pluginsTitle, en: en.settings.pluginsTitle },
};

/** What a result of a plugin's shows of it: its name, and its icon. */
interface PluginMark {
  within: Named;
  plugin: PluginIconSource;
}

type Contributions = Pick<SettingsModel, "viewer" | "contributed">;

/** The settings contributed pages name, where their page is. */
export function contributedRows(
  { viewer, contributed }: Contributions,
  marks: ReadonlyMap<string, PluginMark> = new Map(),
): SearchRow[] {
  return contributed
    .filter((section) => contributedVisible(section, viewer))
    .flatMap(({ data, code }) =>
      (code.search ?? []).map((entry, i): SearchRow => {
        const named = {
          id: `${data.key}:${entry.page ?? entry.anchor ?? i}`,
          label: entry.label,
          ...(entry.also !== undefined ? { also: entry.also } : {}),
          ...(entry.shown !== undefined ? { when: entry.shown } : {}),
        };
        const anchor = entry.anchor ?? data.key;
        if (data.group === "plugin" && data.plugin !== undefined) {
          return {
            ...named,
            ...pluginPlace(data.plugin),
            anchor,
            plugin: { package: data.plugin },
            ...marks.get(data.plugin),
          };
        }
        if (data.category === undefined) {
          return { ...named, category: "plugins", sub: [data.key], anchor, icon: data.icon };
        }
        const old = data.category as SettingsCategoryKey;
        // Its old page left Settings, the part did not: the row is where the part stands now.
        const left = "outside" in newPlace({ category: old });
        const category = left ? (pageOfPart(old, data.key) as SettingsCategoryKey) : old;
        return entry.page === undefined
          ? { ...named, category, anchor }
          : { ...named, category, sub: [data.key, entry.page] };
      }),
    );
}

/** The plugins with a page, and for an admin the options on them. */
export function pluginRows(
  { viewer, contributed }: Contributions,
  index: PluginPagesIndex,
): { rows: SearchRow[]; marks: ReadonlyMap<string, PluginMark> } {
  const input = { isAdmin: viewer.isAdmin, sections: contributed, ...index };
  const pages = pluginPages<SettingsSectionCode>({ ...input, locale: "zh" });
  const english = new Map(
    pluginPages<SettingsSectionCode>({ ...input, locale: "en" }).map((p) => [p.package, p.title]),
  );
  const nameOf = (p: PluginPage<SettingsSectionCode>): Named => ({
    zh: p.title,
    en: english.get(p.package) ?? p.title,
  });
  const marks = new Map(
    pages.map((p): [string, PluginMark] => [p.package, { within: nameOf(p), plugin: pluginOf(p) }]),
  );
  const places = pages.map((page): SearchRow => ({
    id: `plugin:${page.package}`,
    ...pluginPlace(page.package),
    anchor: null,
    label: nameOf(page),
    also: [page.package, "插件", "plugin"],
    plugin: pluginOf(page),
  }));
  const { entries } = index;
  const options = entries.flatMap((entry): SearchRow[] => {
    // A group inside another's card is on that one's page, and off with it.
    const parent = entries.find((e) => e.name === entry.parent);
    const card = parent ?? entry;
    if (parent !== undefined && switchedOff(parent, parent.values)) return [];
    const pkg = entryPlugin(card, entries);
    const place =
      pkg !== undefined
        ? { ...pluginPlace(pkg), plugin: { package: pkg }, ...marks.get(pkg) }
        : card.name === SANDBOX_GROUP
          ? { category: "sandbox" as const }
          : SOURCES;
    return drawnFields(entry, entry.values).map(([name, field]) => ({
      id: `field:${entry.name}.${name}`,
      ...place,
      anchor: fieldAnchor(entry.name, name),
      ...namesOf(entry, name, field),
    }));
  });
  return { rows: [...places, ...options], marks };
}

/**
 * What a setting is found by. The sandbox's switch goes by the sandbox's name: its own ("Enable")
 * says nothing away from the card it heads. While it is off, it stands for the settings it hides:
 * it is what brings them back. A plugin's result names its plugin already.
 */
function namesOf(
  entry: PluginConfigEntry,
  name: string,
  field: PluginConfigField,
): Pick<SearchRow, "label" | "also"> {
  const { name: group, configuration } = entry;
  const own = { en: field.title ?? name, zh: field.titleZh ?? field.title ?? name };
  const { title } = configuration;
  if (group !== SANDBOX_GROUP || name !== configuration.switch || title === undefined)
    return { label: own, also: [name] };
  return {
    label: { en: title, zh: configuration.titleZh ?? title },
    also: [name, own.en, own.zh, ...(switchedOff(entry, entry.values) ? hiddenNames(entry) : [])],
  };
}

/** The names of the settings that a switch hides while it is off. */
const hiddenNames = ({ configuration }: PluginConfigEntry): string[] =>
  Object.entries(configuration.properties)
    .filter(([name]) => name !== configuration.switch)
    .flatMap(([, { title, titleZh }]) => [title, titleZh])
    .filter((name) => name !== undefined);

/** Searches this viewer's settings; `active` once there is something to search for. */
export function useSettingsSearch(active: boolean): (query: string) => SearchResult[] {
  const model = useSettingsModel();
  const { serverEnabled } = useCompany();
  const machineIds = useSessionsIfAny()?.machineIds;
  const sidebarMaterial = useSidebarMaterial();
  const index = usePluginPagesIndex(active, model.viewer.isAdmin, machineIds);
  const rows = useMemo(() => {
    const plugins = index === null ? null : pluginRows(model, index);
    return [...SEARCH_ROWS, ...contributedRows(model, plugins?.marks), ...(plugins?.rows ?? [])];
  }, [model, index]);
  return useCallback(
    (query) =>
      searchSettings(
        query,
        {
          viewer: model.viewer,
          categories: model.categories,
          companyMode: serverEnabled,
          sidebarMaterial,
          brought: model.brought,
        },
        rows,
        settingsReturnPath(),
      ),
    [model, serverEnabled, sidebarMaterial, rows],
  );
}
