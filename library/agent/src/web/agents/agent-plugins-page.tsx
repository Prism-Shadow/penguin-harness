/**
 * The Agent settings Plugins tab's Plugins sub-page: the Agent's plugins as `Item` rows, the
 * kit's sub-page-bar block's list (agent-plugin-row.tsx), with the Plugins page's
 * detail dialog (agent-plugin-detail.tsx), status marks, tags (the category named as that page
 * names it, `pluginCategories`), one-line descriptions and search (`rowMatches`).
 *
 * It lists what the Agent carries a part of: whole, behind the library, missing a part, or gone from
 * the library (features/plugins/agent-plugin-groups.ts). Others are added from the plugin market,
 * which the button beside the title opens with this Agent chosen. What the library holds for an
 * Agent and this one lacks is listed here in two cases, each with its Install:
 *
 * - while the search box holds something, which looks through both;
 * - for an Agent on another machine, folded: the market chooses among this server's Agents.
 *
 * A package of server modules alone is the market's.
 *
 * A plugin the Agent carries that also ships server modules reads how its module stands on the
 * Agent's server, from the same answer as the Agent's lists (`modules`), with what the viewer can
 * do about it (features/plugins/plugin-status.ts `agentModuleMark`): on its row while the module
 * does not run there, and always on its detail's line. An available plugin says nothing of it:
 * its install is what brings the module along.
 *
 * Rows are in name order, one per plugin. While the first read is out, placeholder rows stand where
 * the rows will be. The Agent's own parts are not listed here: they are rows on the kind sub-pages.
 *
 * A row's name, or a click anywhere else on the row that is not one of its controls, opens its
 * detail, and the address names it (`&plugin=<name>`), so a detail can be linked to; closing it,
 * or switching sub-page, drops the name. A part's puzzle on another sub-page opens this one with
 * the plugin's row `marked`.
 */
import { useState } from "react";
import type { ReactNode } from "react";
import type {
  AgentPluginsInstallResponse,
  PluginGroupItem,
} from "@prismshadow/penguin-library-plugin/types";
import { Button, InsetGroup, InsetGroupLabel } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import {
  agentModuleMark,
  installsOf,
  pluginCategories,
  pluginRows,
  rowMatches,
  AgentPluginGroup,
  AgentPluginGroups,
  AgentTarget,
  PluginRow,
  packageUpdate,
  useLocalPluginIndex,
} from "@prismshadow/penguin-web/internal-hub";
import { agentPluginTitle, useAgentPluginActions } from "./agent-plugin-actions";
import { AgentPluginRow, type AgentModule } from "./agent-plugin-row";
import { AgentPluginDetail } from "./agent-plugin-detail";
import type { PluginsSubPage } from "./plugins-subpages";
import { Loading } from "./kit-parts";
import { PartAction } from "./part-action";
import { FoldSection, ListEmpty, PartGroup } from "./part-row";
import { PlusIcon, PuzzleIcon, SearchXIcon } from "lucide-react";

export function AgentPluginsPage({
  readOnly = false,
  target,
  agentName,
  machineLabel,
  isOwner,
  isAdmin,
  locale,
  library,
  installed,
  catalog,
  query,
  openName,
  marked,
  onOpen,
  onClose,
  onManage,
  onMarket,
  onChanged,
  onReload,
}: {
  readOnly?: boolean;
  target: AgentTarget;
  agentName: string;
  /** The ssh alias of the machine the Agent lives on; undefined on this server. */
  machineLabel: string | undefined;
  isOwner: boolean;
  /** The viewer is the server's administrator. */
  isAdmin: boolean;
  locale: "zh" | "en";
  /** The library of the server the Agent lives on, by category; null until the first read. */
  library: readonly PluginGroupItem[] | null;
  /** The Agent's plugin lists; null until the first read. */
  installed: AgentPluginsInstallResponse | null;
  /** The Agent's plugins, sorted (agent-plugin-groups.ts); null until the first read. */
  catalog: AgentPluginGroups | null;
  /** The search box's text. */
  query: string;
  /** The plugin whose detail the address names; null when none is open. */
  openName: string | null;
  /** The plugin a part's puzzle just pointed at, whose row is marked; null otherwise. */
  marked: string | null;
  onOpen: (plugin: string) => void;
  onClose: () => void;
  /** Goes where a kind of part is managed, which closes the detail. */
  onManage: (to: PluginsSubPage | "tools") => void;
  /** Opens the plugin market for this Agent. */
  onMarket: () => void;
  /** Reads the lists again after a write, and the Agent list whose marks moved. */
  onChanged: () => Promise<void>;
  /** Reads the lists again. */
  onReload: () => void;
}) {
  const [availableOpen, setAvailableOpen] = useState(false);
  const installs = installed === null ? undefined : installsOf(installed);
  const registry = useLocalPluginIndex(isAdmin && target.machineId === null);
  const releaseFor = (entry: AgentPluginGroup) =>
    entry.plugin && entry.status !== "available" && isAdmin && target.machineId === null
      ? packageUpdate(registry.value?.plugins.find((item) => item.name === entry.plugin!.package))
      : null;
  const actions = useAgentPluginActions({
    releaseFor,
    target,
    agentName,
    machineLabel,
    installs,
    locale,
    onChanged,
  });

  if (library === null || catalog === null) {
    // The rows' placeholders, as the kind sub-pages' lists show them.
    return <Loading rows={4} />;
  }

  const rows = new Map<string, PluginRow>(pluginRows(library, []).map((row) => [row.name, row]));
  const categories = new Map(pluginCategories(library, locale).map((c) => [c.id, c.title]));
  const categoryOf = (entry: AgentPluginGroup) =>
    entry.category === null ? undefined : categories.get(entry.category);
  const searching = query.trim() !== "";
  /** A library plugin matches as the Plugins page's search does; one gone from it by its name. */
  const matches = (entry: AgentPluginGroup) => {
    const row = rows.get(entry.name);
    return row === undefined || entry.plugin === null
      ? entry.name.toLowerCase().includes(query.trim().toLowerCase())
      : rowMatches(row, query);
  };
  const carried = catalog.groups.filter(matches);
  const available = readOnly ? [] : catalog.available.filter(matches);
  const onMachine = target.machineId !== null;

  /** The server module of a plugin the Agent carries, when the plugin ships one and the server says. */
  const moduleOf = (entry: AgentPluginGroup): AgentModule | undefined => {
    if (readOnly || entry.plugin?.modules !== true || entry.status === "available")
      return undefined;
    const status = installed?.modules?.find((m) => m.plugin === entry.name);
    if (status === undefined) return undefined;
    return { status, mark: agentModuleMark(status, { isAdmin, onMachine }), onMachine };
  };

  const rowOf = (entry: AgentPluginGroup) => (
    <AgentPluginRow
      key={entry.name}
      entry={entry}
      row={entry.plugin === null ? undefined : rows.get(entry.name)}
      title={agentPluginTitle(entry, locale)}
      categoryTitle={categoryOf(entry)}
      locale={locale}
      installs={installs}
      isOwner={isOwner}
      actions={readOnly ? undefined : actions}
      module={moduleOf(entry)}
      marked={entry.name === marked}
      onOpen={() => onOpen(entry.name)}
    />
  );

  /** The open detail: the plugin the address names, when the page lists it. */
  const open =
    openName === null
      ? undefined
      : (readOnly ? catalog.groups : [...catalog.groups, ...catalog.available]).find(
          (entry) => entry.name === openName,
        );

  let body: ReactNode;
  if (searching) {
    body =
      carried.length + available.length === 0 ? (
        <ListEmpty icon={SearchXIcon}>{S.plugins.noMatch}</ListEmpty>
      ) : (
        <>
          {carried.length > 0 && (
            <InsetGroup>
              <InsetGroupLabel>{S.agentPlugins.installedSection}</InsetGroupLabel>
              <PartGroup label={S.agentPlugins.installedSection}>{carried.map(rowOf)}</PartGroup>
            </InsetGroup>
          )}
          {available.length > 0 && (
            <InsetGroup>
              <InsetGroupLabel>{S.agentPlugins.availableSection}</InsetGroupLabel>
              <PartGroup label={S.agentPlugins.availableSection}>{available.map(rowOf)}</PartGroup>
            </InsetGroup>
          )}
        </>
      );
  } else {
    body = (
      <>
        {carried.length === 0 ? (
          <ListEmpty icon={PuzzleIcon}>{S.agentPlugins.installedEmpty}</ListEmpty>
        ) : (
          <PartGroup label={S.agentPlugins.installedSection}>{carried.map(rowOf)}</PartGroup>
        )}
        {onMachine && available.length > 0 && (
          <FoldSection
            title={S.agentPlugins.availableSection}
            meta={S.plugins.pluginCount(available.length)}
            open={availableOpen}
            onOpenChange={setAvailableOpen}
          >
            <PartGroup label={S.agentPlugins.availableSection}>{available.map(rowOf)}</PartGroup>
          </FoldSection>
        )}
      </>
    );
  }

  return (
    <>
      {!readOnly && (
        <PartAction>
          <Button size="sm" variant="outline" onClick={onMarket}>
            <PlusIcon data-icon="inline-start" aria-hidden />
            {S.agentPlugins.addFromMarket}
          </Button>
        </PartAction>
      )}
      {body}
      {open !== undefined && (
        <AgentPluginDetail
          entry={open}
          row={open.plugin === null ? undefined : rows.get(open.name)}
          title={agentPluginTitle(open, locale)}
          categoryTitle={categoryOf(open) ?? ""}
          target={target}
          agentName={agentName}
          isOwner={isOwner}
          locale={locale}
          actions={readOnly ? undefined : actions}
          module={moduleOf(open)}
          onClose={onClose}
          onManage={readOnly ? undefined : onManage}
          onReload={onReload}
        />
      )}
      {actions.modals}
    </>
  );
}
