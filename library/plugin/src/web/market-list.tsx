/** The market's rows, in groups by what the reader can do with them, then by machine. */
import { useLayoutEffect, useRef } from "react";
import {
  Button,
  InsetGroup,
  InsetGroupAction,
  InsetGroupContent,
  InsetGroupHeader,
  InsetGroupLabel,
  Spinner,
} from "@prismshadow/penguin-kit";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { S, dismissTodo } from "@prismshadow/penguin-web/internal";
import { MarketRow } from "./market-card-row";
import { MARKET_GROUPS, offersLast, type MarketGroupId } from "./market-groups";
import type { PluginCardProps } from "./plugin-card-props";
import { machineSections, type PluginRow } from "./plugin-groups";
import { pluginUpdatePlan, type useUpdateAll } from "./update-all";

/** A row's plugin, the same across its market and library forms: its name, and its machine's. */
export const rowIdentity = (row: PluginRow) =>
  row.origin === undefined ? row.name : `${row.origin.machineId}/${row.name}`;

export function MarketList({
  projectId,
  visible,
  groupsOf,
  cardProps,
  cannotRun,
  updatesElsewhere,
  agents,
  updateAll,
  todo,
}: {
  projectId: string | null;
  visible: readonly PluginRow[];
  groupsOf: ReadonlyMap<string, MarketGroupId>;
  cardProps: (row: PluginRow) => PluginCardProps;
  cannotRun: (row: PluginRow) => boolean;
  /** Whether a row's update is one the group's button leaves: its package's, or a machine's. */
  updatesElsewhere: (row: PluginRow) => boolean;
  agents: readonly AgentSummary[];
  updateAll: ReturnType<typeof useUpdateAll>;
  /** The navigation's count of updates. */
  todo: { signature: string } | null | undefined;
}) {
  const latestProps = useRef(new Map<string, PluginCardProps>());
  const nextProps = new Map<string, PluginCardProps>();
  useLayoutEffect(() => {
    latestProps.current = nextProps;
  });
  // Keyed by the plugin, not the row: a market row becomes a library row once the server has it,
  // and the card, with its open detail and the dialog over it, must stay mounted through that.
  const cards = (list: readonly PluginRow[]) => {
    const seen = new Map<string, number>();
    return list.map((row) => {
      const id = rowIdentity(row);
      const n = seen.get(id) ?? 0;
      seen.set(id, n + 1);
      const slot = n === 0 ? id : `${id}#${n}`;
      const props = cardProps(row);
      nextProps.set(slot, props);
      return <MarketRow key={slot} slot={slot} props={props} latest={latestProps} />;
    });
  };

  /** One group with its heading, or nothing while it has no row. */
  const groupOf = (id: MarketGroupId) => {
    const own = visible.filter(
      (row) => row.origin === undefined && groupsOf.get(rowIdentity(row)) === id,
    );
    if (own.length === 0) return null;
    const list = id === "offers" ? offersLast(own, cannotRun) : own;
    // The group's button takes the copies this server's Agents have. A newer server package has its
    // own confirmation, and a machine's Agents their row's button, so with one of those among the
    // rows the button says how many it takes. With one to take, its row's button is this one.
    const together =
      id === "updates" ? pluginUpdatePlan(agents, new Set(list.map((row) => row.name))) : null;
    const leavesSome = list.some(updatesElsewhere);
    return (
      <InsetGroup key={id} data-market-group={id}>
        <InsetGroupHeader>
          <InsetGroupLabel>{S.plugins.market.groups[id]}</InsetGroupLabel>
          <InsetGroupAction className="pe-4">
            {/* It takes the count off the navigation. The updates stay, and so do their buttons. */}
            {id === "updates" && todo && (
              <Button
                size="sm"
                variant="ghost"
                disabled={updateAll.running}
                onClick={() => dismissTodo(projectId, "plugins", todo.signature)}
              >
                {S.todo.dismiss}
              </Button>
            )}
            {together !== null && together.plugins.length > 1 && (
              <Button
                size="sm"
                variant="outline"
                disabled={updateAll.running}
                onClick={() => updateAll.ask(together)}
              >
                {updateAll.running && <Spinner />}
                {leavesSome
                  ? S.plugins.market.updateAgents(together.plugins.length)
                  : S.plugins.market.updateAll}
              </Button>
            )}
          </InsetGroupAction>
        </InsetGroupHeader>
        {id === "featured" ? (
          <div className="@container">
            <div className="grid grid-cols-1 gap-3 @lg:grid-cols-3">{cards(list)}</div>
          </div>
        ) : (
          <InsetGroupContent>{cards(list)}</InsetGroupContent>
        )}
      </InsetGroup>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {MARKET_GROUPS.filter((id) => id !== "elsewhere" && id !== "later").map(groupOf)}
      {/* Another machine's plugins that say something this server's do not, under its name. */}
      {machineSections(visible.filter((row) => row.origin !== undefined)).map((section) => (
        <InsetGroup key={section.machineId ?? ""} data-machine={section.machineId ?? undefined}>
          <InsetGroupLabel>{section.label}</InsetGroupLabel>
          <InsetGroupContent>{cards(section.rows)}</InsetGroupContent>
        </InsetGroup>
      ))}
      {groupOf("elsewhere")}
      {groupOf("later")}
    </div>
  );
}
