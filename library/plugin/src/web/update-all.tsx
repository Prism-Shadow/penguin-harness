/** Every outdated plugin on every Agent of this server, in one press and one question. */
import { useState } from "react";
import {
  ConfirmDialog,
  Item,
  ItemContent,
  ItemGroup,
  ItemTitle,
  toast,
} from "@prismshadow/penguin-kit";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import type { PluginItem } from "@prismshadow/penguin-library-plugin/types";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import {
  S,
  agentDisplayName,
  apiErrorText,
  bulkOutcome,
  failedList,
  firstFailure,
  toastApiError,
} from "@prismshadow/penguin-web/internal";
import { installOnAgent } from "./agent-plugin-writes";
import { StdioDisclosure } from "./plugin-mcp";

/** What an update writes: one request an Agent, and the distinct plugins among them. */
export interface PluginUpdatePlan {
  perAgent: { agentId: string; names: string[] }[];
  plugins: string[];
}

/**
 * Read off `AgentSummary.pluginUpdates`, the field the navigation's badge counts, so the two
 * cannot differ. `among` leaves out every other plugin: a group's button takes what it shows.
 */
export function pluginUpdatePlan(
  agents: ReadonlyArray<Pick<AgentSummary, "agentId" | "pluginUpdates">>,
  among?: ReadonlySet<string>,
): PluginUpdatePlan {
  const perAgent = agents
    .map(({ agentId, pluginUpdates }) => ({
      agentId,
      names: pluginUpdates
        .map((u) => u.name)
        .filter((name) => among?.has(name) ?? true)
        .sort(),
    }))
    .filter(({ names }) => names.length > 0);
  return { perAgent, plugins: [...new Set(perAgent.flatMap((a) => a.names))].sort() };
}

export function useUpdateAll({
  projectId,
  agents,
  library,
  titleOf,
  reloadAgents,
}: {
  projectId: string | null;
  agents: readonly AgentSummary[];
  library: readonly PluginItem[];
  titleOf: (name: string) => string;
  reloadAgents: () => Promise<unknown>;
}) {
  const [pending, setPending] = useState<PluginUpdatePlan | null>(null);
  const [running, setRunning] = useState(false);

  const run = async ({ perAgent }: PluginUpdatePlan) => {
    if (projectId === null || perAgent.length === 0) return;
    setRunning(true);
    const labels = perAgent.map(({ agentId }) => {
      const agent = agents.find((a) => a.agentId === agentId);
      return agent ? agentDisplayName(agent) : agentId;
    });
    const results = await Promise.allSettled(
      perAgent.map(({ agentId, names }) =>
        installOnAgent({ projectId, agentId, machineId: null }, names),
      ),
    );
    const outcome = bulkOutcome(labels, results);
    if (outcome.allOk) toast.success(S.todo.bulkDone(outcome.ok));
    else {
      const failure = firstFailure(results);
      toastApiError(failure, {
        text: `${S.todo.bulkPartial(outcome.ok, failedList(outcome.failed, S.todo.listSeparator))} — ${apiErrorText(failure)}`,
      });
    }
    // After a partial failure too: some Agent moved.
    await reloadAgents().catch(toastApiError);
    setRunning(false);
    setPending(null);
  };

  const dialog = (
    <DialogPresence when={pending}>
      {(plan, presence) => (
        <ConfirmDialog
          {...presence}
          title={S.todo.pluginsConfirmTitle(plan.plugins.length)}
          className="sm:max-w-lg"
          confirmLabel={S.skills.updateAction}
          busy={running}
          onClose={() => setPending(null)}
          onConfirm={() => void run(plan)}
        >
          <div className="space-y-3 text-foreground">
            <p>{S.todo.pluginsConfirmBody}</p>
            <p className="text-xs text-muted-foreground">{S.todo.willTouch}</p>
            <ItemGroup variant="outline" className="max-h-60">
              {plan.plugins.map((name) => (
                <Item key={name} size="xs">
                  <ItemContent>
                    <ItemTitle className="font-normal">{titleOf(name)}</ItemTitle>
                  </ItemContent>
                </Item>
              ))}
            </ItemGroup>
            {/* The reinstalls write each plugin's stdio servers again: what they run is said first. */}
            <StdioDisclosure plugins={library.filter((p) => plan.plugins.includes(p.name))} />
          </div>
        </ConfirmDialog>
      )}
    </DialogPresence>
  );

  return { ask: setPending, running, dialog };
}
