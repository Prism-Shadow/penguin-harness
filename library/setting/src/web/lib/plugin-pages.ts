/**
 * One page per plugin that has options for this viewer, gathered from wherever they come: the
 * Settings pages its web half contributes in the `plugin` group, for everyone or for admins, and,
 * for admins, the settings groups its server module declares. The host names no plugin, and a plugin
 * with nothing this viewer may see has no page. One that only a machine of the Project has gets its
 * page once that machine has answered.
 *
 * The name, version and explanation are the plugin library's; a plugin it does not list (a sandbox
 * backend) is drawn from what the server sends with its settings group.
 */
import type { PluginConfigEntry, PluginItem } from "@prismshadow/penguin-library-plugin/types";
import type { SettingsSectionData } from "@prismshadow/penguin-web-plugin";
import type { IconRef } from "@prismshadow/penguin-server/api";
import { apiUrl, type PluginIconSource } from "@prismshadow/penguin-web/internal";
import { pluginWords } from "../plugin-config-parts";

/** What a plugin page needs of a contributed Settings page: its data, and its name. */
export interface PluginSectionRef<C extends { label: () => string }> {
  data: SettingsSectionData;
  code: C;
}

export interface PluginPage<C extends { label: () => string }> {
  /** `plugin:<package>`, as a sandbox check or an old link names the page. */
  key: string;
  /** The plugin's npm package. */
  package: string;
  /** The page's name, in the interface's language. */
  title: string;
  /** What the plugin is, in one line, in the interface's language where it has it. */
  line?: string;
  /** The plugin library's entry for the package, when it lists one (icon, version, description). */
  library?: PluginItem;
  /** The plugin's icon and version as its settings group carries them: what the library does not list. */
  icon?: IconRef;
  version?: string;
  /** A plugin only a machine has: the machine its picker opens on. */
  machine?: string;
  /** The contributed pages of the personal part, in their order. */
  personal: Array<PluginSectionRef<C>>;
  /** The contributed pages of the server part, in their order (admins only). */
  server: Array<PluginSectionRef<C>>;
  /** The names of this server's settings groups the page draws (admins only). */
  groups: string[];
}

/**
 * A plugin's short description, else its description; in Chinese, either one in Chinese comes before
 * an English one. The library's entry says it, or, for a plugin it does not list (a sandbox
 * backend), the plugin's settings group.
 */
function lineOf(
  locale: "en" | "zh",
  item: PluginItem | undefined,
  group: PluginConfigEntry | undefined,
): string | undefined {
  const inEnglish = item?.shortDescription || item?.description || group?.pluginDescription;
  const inChinese = item?.shortDescriptionZh || item?.descriptionZh || group?.pluginDescriptionZh;
  return (locale === "zh" && inChinese) || inEnglish || undefined;
}

/** A sandbox backend's package: one of the sandbox-* plugins, whose page is under the sandbox. */
export function isSandboxBackend(pkg: string): boolean {
  return /(^|\/)sandbox-[a-z0-9-]+$/.test(pkg);
}

/**
 * The plugin page an entry is drawn on: its package, unless it is drawn inside another listed
 * entry's card (a group a plugin declares with `parent`), which keeps it there.
 */
export function entryPlugin(
  entry: PluginConfigEntry,
  entries: readonly PluginConfigEntry[],
): string | undefined {
  if (entry.plugin === undefined) return undefined;
  if (entry.parent !== undefined && entries.some((e) => e.name === entry.parent)) return undefined;
  return entry.plugin;
}

export interface PluginPagesInput<C extends { label: () => string }> {
  isAdmin: boolean;
  locale: "en" | "zh";
  /** Every contributed Settings page shown now; those outside the `plugin` group are skipped. */
  sections: ReadonlyArray<PluginSectionRef<C>>;
  /** This server's settings groups (an admin's read); empty for anyone else. */
  entries: readonly PluginConfigEntry[];
  /** Each machine's settings groups as it has answered, in the Project's order (an admin's reads). */
  machines?: ReadonlyArray<{ machine: string; entries: readonly PluginConfigEntry[] }>;
  /** The plugin library's plugins. */
  library: readonly PluginItem[];
}

export function pluginPages<C extends { label: () => string }>(
  input: PluginPagesInput<C>,
): Array<PluginPage<C>> {
  const { isAdmin, locale } = input;
  const pages = new Map<string, PluginPage<C>>();
  const pageOf = (pkg: string): PluginPage<C> => {
    let page = pages.get(pkg);
    if (page === undefined) {
      page = {
        key: `plugin:${pkg}`,
        package: pkg,
        title: pkg,
        personal: [],
        server: [],
        groups: [],
      };
      pages.set(pkg, page);
    }
    return page;
  };
  const byOrder = (a: PluginSectionRef<C>, b: PluginSectionRef<C>) => a.data.order - b.data.order;
  for (const section of input.sections) {
    const { group, plugin, visibility } = section.data;
    if (group !== "plugin") continue;
    if (plugin === undefined || plugin === "") {
      console.warn(
        `a Settings page keyed "${section.data.key}" is in the plugin group but names no plugin; it is dropped`,
      );
      continue;
    }
    if (visibility === "admin" && !isAdmin) continue;
    const page = pageOf(plugin);
    (visibility === "admin" ? page.server : page.personal).push(section);
  }
  /** The first group naming each package (this server's, else a machine's) and who sent it. */
  const named = new Map<string, { entry: PluginConfigEntry; machine: string | null }>();
  if (isAdmin) {
    for (const entry of input.entries) {
      const pkg = entryPlugin(entry, input.entries);
      if (pkg === undefined) continue;
      pageOf(pkg).groups.push(entry.name);
      if (!named.has(pkg)) named.set(pkg, { entry, machine: null });
    }
    for (const { machine, entries } of input.machines ?? []) {
      for (const entry of entries) {
        const pkg = entryPlugin(entry, entries);
        // A page this server gives the plugin opens here; the first machine naming it has the rest.
        if (pkg === undefined || pages.has(pkg)) continue;
        pageOf(pkg).machine = machine;
        named.set(pkg, { entry, machine });
      }
    }
  }
  const library = new Map(input.library.map((item) => [item.package, item]));
  for (const page of pages.values()) {
    page.personal.sort(byOrder);
    page.server.sort(byOrder);
    const item = library.get(page.package);
    if (item !== undefined) page.library = item;
    const source = named.get(page.package);
    const first = source?.entry;
    if (first?.pluginIcon !== undefined) {
      page.icon = { ...first.pluginIcon, url: apiUrl(first.pluginIcon.url, source!.machine) };
    }
    if (first?.pluginVersion !== undefined) page.version = first.pluginVersion;
    const line = lineOf(locale, item, first);
    if (line !== undefined) page.line = line;
    const group = first?.configuration;
    const words = pluginWords(locale);
    page.title =
      words(item?.title, item?.titleZh) ??
      words(first?.pluginTitle, first?.pluginTitleZh) ??
      words(group?.title, group?.titleZh) ??
      [...page.personal, ...page.server][0]?.code.label() ??
      page.package;
  }
  const collator = new Intl.Collator(locale === "zh" ? "zh-Hans-CN" : "en");
  return [...pages.values()].sort((a, b) => collator.compare(a.title, b.title));
}

/** What a page's plugin is drawn from: the library's entry, else what its settings group carries. */
export const pluginOf = (page: PluginPage<{ label: () => string }>): PluginIconSource =>
  page.library ?? { package: page.package, icon: page.icon };
