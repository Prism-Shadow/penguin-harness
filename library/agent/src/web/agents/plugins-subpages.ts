import { createContext, useContext, type ComponentType } from "react";
import type { AgentPluginGroup, AgentPluginGroups } from "@prismshadow/penguin-library-plugin/web";
import type { AgentSummary } from "@prismshadow/penguin-server/api";

/**
 * The Agent settings Plugins tab's sub-pages and the addresses that open them. Each sub-page is a value of the page's one `?tab=` key: `plugins` opens the
 * tab on its first sub-page, and `skills`, `hooks` and contributed sub-pages — the tabs it once
 * replaced, still in bookmarks and the docs — open it on their own. Anything else is no
 * sub-page, so the tab shows its first.
 *
 * It also says where a part's own files are: a Skill, a hook package or another part is one
 * directory of the Agent State, named as the server's lists name the part, and its browser opens
 * on the file that says what the part is.
 */
import type { IconRef } from "@prismshadow/penguin-library-plugin/types";

/** The Plugins tab's sub-pages, each by the `?tab=` value that opens it; the first is the default. */
export const PLUGINS_SUBPAGES = ["plugins", "skills", "hooks"] as const;
type Extra = Exclude<keyof AgentPluginGroup["missing"], "skills" | "hooks" | "mcpServers">;
export type PluginsSubPage = (typeof PLUGINS_SUBPAGES)[number] | Extra;

/** `?tab=` values that select the Plugins tab on a sub-page of their own (resolveTabKey's `aliases`). */
export const SUBPAGE_TABS: Readonly<Record<string, "plugins">> = {
  skills: "plugins",
  hooks: "plugins",
};

/** The sub-page a `?tab=` value names; the default for anything else. */
export function resolvePluginsSubPage(raw: string | null, extra?: Extra): PluginsSubPage {
  if (extra && raw === extra) return extra;
  const found = PLUGINS_SUBPAGES.find((key) => key === raw);
  return found ?? PLUGINS_SUBPAGES[0];
}

/** The query key naming the plugin whose detail is open on the Plugins sub-page. */
export const PLUGIN_PARAM = "plugin";

/** The plugin a part came from, as a row names it. */
export interface PartSource {
  name: string;
  title: string;
  icon?: IconRef;
  /** The plugin's full-colour icon, shown before `icon`. */
  colorIcon?: IconRef;
}

/** The contributor supplies its folder and the files that identify a part. */
export interface PartRef {
  folder: string;
  lead: readonly string[];
  name: string;
  title: string;
}

export interface SectionProps {
  agentId: string;
  projectId: string;
  machineId: string | null;
  active: boolean;
  system: boolean;
  isOwner: boolean;
  stateDir: string;
  importing: boolean;
  closeImport: () => void;
  changed: () => Promise<void>;
  showPlugin: (name: string) => void;
  data: SectionData;
  update: (change: (current: SectionData) => SectionData) => void;
  sources: ReadonlyMap<string, PartSource>;
}
export interface SectionData {
  items: AgentPluginGroups["own"][Extra];
  enabled: boolean | undefined;
}
export interface AgentPluginSection {
  key: Extra;
  Page: ComponentType<SectionProps>;
  load: (projectId: string, agentId: string, machineId: string | null) => Promise<SectionData>;
  subscribe: (notify: (projectId: string, agentId?: string) => void) => () => void;
  importTitle: string;
  systemDescription: string;
  glyph: string;
  count: (agent: AgentSummary) => number;
  countLabel: (n: number) => string;
  title: (item: AgentPluginGroups["own"][Extra][number], locale: "zh" | "en") => string;
  partLabel: (id: string) => string;
}
export const PluginSectionContext = createContext<AgentPluginSection | null>(null);
export const usePluginSection = () => useContext(PluginSectionContext);
