/** The install guide of one market row: what its plugin adds, where it can go, and its steps. */
import {
  DEFAULT_AGENT_ID,
  S,
  agentDisplayName,
  useAgentAvatarSrc,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import * as api from "@prismshadow/penguin-web/internal";
import type { PluginItem } from "@prismshadow/penguin-library-plugin/types";
import type { UninstallOutcome } from "./agent-plugin-writes";
import { createBlankAgent } from "./blank-agent";
import { defaultLocation, readInstallHistory, recordInstall } from "./install-history";
import { heldReason, sharedMachine } from "./install-target";
import type { PluginCardProps } from "./plugin-card-props";
import type { ServerStep } from "./plugin-install-flow";
import type { GuideTarget } from "./guide-location";
import { InstallGuide, type GuideAdds } from "./plugin-install-guide";
import { rowDetails, rowShortDescription, rowVersion } from "./plugin-marks";
import { StdioInstallBody } from "./plugin-mcp";
import { PluginSourceLine, pluginSource } from "./plugin-source";
import { installNeedsConfirm } from "./plugin-status";
import { PluginTile } from "./plugin-tile";
import type { AppPrepared, UndoneAgent } from "./use-install-run";

/** The app-store size, the page's largest mark. */
const ICON_PX = 64;

const NO_HISTORY = { plugins: {}, last: null };

export function CardInstallGuide({
  card,
  open,
  title,
  hint,
  serverStep,
  agentContent,
  contentsKnown,
  preServerAgent,
  shippedHybrid,
  onOpenPlugin,
  onRunningChange,
  onClose,
  onClosed,
}: {
  card: PluginCardProps;
  open: boolean;
  title: string;
  /** What the row's status says about itself. */
  hint: string;
  serverStep: ServerStep;
  /** It has something for Agents. */
  agentContent: boolean;
  /** Its package has been read, or the build ships it. */
  contentsKnown: boolean;
  /** Not on the server yet, and known to have something for Agents. */
  preServerAgent: boolean;
  /** Its Agent content installs while its server module waits for the Project. */
  shippedHybrid: boolean;
  /** Opens the plugin on one of the Agents it was just added to. */
  onOpenPlugin: (added: readonly string[]) => void;
  onRunningChange: (running: boolean) => void;
  onClose: () => void;
  onClosed: () => void;
}) {
  const { locale } = useLocale();
  const avatarSrc = useAgentAvatarSrc();
  const { row, targets, installed, projectId, blankAgent } = card;
  const plugin = row.library;
  const entry = row.module?.entry;
  const description = rowShortDescription(row, locale);
  const version = rowVersion(row);
  const publisher = rowDetails(row).author;
  const history = projectId === null ? NO_HISTORY : readInstallHistory(projectId);
  // Unread contents ask where to install too: most market packages have something for Agents, and
  // one left on the server alone would have to be installed a second time.
  const forAgents = agentContent || !contentsKnown;

  /** Unknown while a market package is not downloaded. */
  const adds: GuideAdds | null =
    plugin !== undefined
      ? {
          skills: plugin.skills.length,
          apps: plugin.workbenches?.length ?? 0,
          tools: plugin.mcpServers.length,
          hooks: plugin.hooks.length,
          // The package says whether it runs a server module; an index row is no module.
          module: plugin.modules === true,
        }
      : contentsKnown && !preServerAgent
        ? { skills: 0, apps: 0, tools: 0, hooks: 0, module: row.module !== undefined }
        : null;
  const keywords = entry?.keywords ?? [];
  const contents =
    plugin !== undefined
      ? { modules: plugin.modules === true, workbench: (plugin.workbenches?.length ?? 0) > 0 }
      : {
          modules: entry?.offline?.modules ?? (contentsKnown ? row.module !== undefined : null),
          workbench: keywords.includes("workbench") || keywords.includes("workbenches") || null,
        };

  const guideTargets: GuideTarget[] = targets.map((t) => ({
    key: t.key,
    agentId: t.agent.agentId,
    name: agentDisplayName(t.agent),
    machine: t.machine?.label ?? null,
    avatarSrc: avatarSrc(t.agent.agentId, t.machine?.machineId ?? null),
    installed: card.usage?.usedBy.includes(t.key) ?? false,
    held: heldReason(t, card.unknown, card.failed),
  }));

  /** One quiet write on an Agent: null once done, else why not. The run's step line says it. */
  const write = async (
    key: string,
    item: PluginItem,
    on: boolean,
    onRemoved?: (outcome: UninstallOutcome) => void,
  ): Promise<string | null> => {
    let why: string | null = null;
    const ok = await card
      .onToggleInstall(key, item, on, {
        quiet: true,
        ...(on ? {} : { deleteData: false }),
        onError: (text) => (why = text),
        ...(onRemoved !== undefined ? { onRemoved } : {}),
      })
      .catch((e: unknown) => {
        why = api.apiErrorText(e);
        return false;
      });
    return ok ? null : (why ?? S.plugins.guide.agentFailed);
  };

  const addTo = async (key: string): Promise<string | null> => {
    if (plugin === undefined) return S.plugins.run.libraryTimeout;
    const why = await write(key, plugin, true);
    if (why === null && projectId !== null)
      recordInstall(projectId, plugin.name, [key], Date.now());
    return why;
  };

  /** A cancelled install's undo. Its apps' data stays: an earlier install may have written it. */
  const removeFrom = async (key: string): Promise<UndoneAgent> => {
    if (plugin === undefined) return { error: null, keptData: [] };
    let kept: string[] = [];
    const error = await write(key, plugin, false, (outcome) => {
      if (outcome.kind === "removed") kept = outcome.keptData.map((k) => k.path);
    });
    return { error, keptData: error === null ? kept : [] };
  };

  /** Loads the apps as opening them would; `reload` re-imports one whose load failed. */
  const prepareApps = async (
    keys: readonly string[],
    reload: boolean,
    signal?: AbortSignal,
  ): Promise<AppPrepared[]> => {
    if (plugin === undefined || projectId === null) return [];
    const out: AppPrepared[] = [];
    for (const key of keys) {
      const target = targets.find((t) => t.key === key);
      if (target === undefined) continue;
      const { agentId } = target.agent;
      const machineId = target.machine?.machineId ?? null;
      for (const { name: app } of plugin.workbenches ?? []) {
        // A cancel stops between apps: the load in flight finishes before its Agent is undone.
        if (signal?.aborted === true) return out;
        try {
          const info = reload
            ? (await api.reloadWorkbench(projectId, agentId, app, machineId)).workbench
            : (await api.getWorkbench(projectId, agentId, app, machineId)).workbenches.find(
                (w) => w.id === app,
              );
          out.push({ target: key, app, error: info?.error ?? null });
        } catch (e) {
          out.push({ target: key, app, error: api.apiErrorText(e) });
        }
      }
    }
    return out;
  };

  /** Not for a plugin another machine installs, whose library this server does not hold. */
  const newAgent =
    blankAgent != null && projectId !== null && card.remoteInstall !== true
      ? {
          name: title,
          create: async (): Promise<string> => {
            const name = plugin?.name ?? row.name;
            const agent = await createBlankAgent({
              projectId,
              plugin: name,
              title,
              library: blankAgent.library,
              taken: targets.filter((t) => t.machine === null).map((t) => t.agent.agentId),
            });
            await blankAgent.onCreated(agent);
            recordInstall(projectId, name, [agent.agentId], Date.now());
            // This server's Agent: its install-target key is its id.
            return agent.agentId;
          },
        }
      : null;
  const deleteAgent = async (key: string): Promise<string | null> => {
    if (projectId === null) return null;
    try {
      await api.deleteAgent(projectId, key, null);
    } catch (e) {
      return api.apiErrorText(e);
    }
    await blankAgent?.onDeleted?.(key);
    return null;
  };

  return (
    <InstallGuide
      open={open}
      onClosed={onClosed}
      title={title}
      icon={<PluginTile row={row} art={card.art ?? null} size={ICON_PX} />}
      iconSize={ICON_PX}
      description={
        description === S.plugins.noDescription || description === S.plugins.shippedNoEntry
          ? undefined
          : description
      }
      version={version}
      publisher={publisher}
      machineLabel={row.origin?.label || undefined}
      source={<PluginSourceLine source={pluginSource(row)} />}
      adds={adds}
      forAgents={forAgents}
      contents={contents}
      server={serverStep}
      {...(shippedHybrid
        ? {
            agentPackageAvailable: true,
            moduleStatus:
              row.module?.state === "none" ? S.plugins.installModel.projectServiceOff : hint,
          }
        : serverStep === "unavailable"
          ? { moduleStatus: hint }
          : {})}
      remote={card.remoteInstall === true}
      busy={card.busy}
      blocked={card.blocked}
      progress={card.progress ?? null}
      stage={card.stage ?? null}
      failure={card.failure ?? null}
      serverLog={card.serverLog ?? []}
      onOpenSources={card.onOpenSources}
      onConfigureWithAi={card.onConfigureWithAi}
      onImportFile={card.isAdmin ? card.onImportFile : undefined}
      onServer={() => card.onInstallServer?.()}
      serverRun={card.serverRun ?? null}
      {...(card.onCancelServer !== undefined ? { cancelServer: card.onCancelServer } : {})}
      removeFrom={removeFrom}
      deleteAgent={deleteAgent}
      {...(card.onRemoveFromLibrary !== undefined
        ? { removeFromLibrary: card.onRemoveFromLibrary }
        : {})}
      onAsk={() => card.onAskAdmin?.() ?? Promise.resolve()}
      libraryReady={plugin !== undefined}
      locating={card.locating === true}
      {...(card.agentsUnread !== undefined ? { agentsUnread: card.agentsUnread } : {})}
      {...(card.onRefreshLibrary !== undefined ? { refreshLibrary: card.onRefreshLibrary } : {})}
      targets={guideTargets}
      initialLocation={defaultLocation(
        history,
        guideTargets.filter((t) => !t.installed && t.held === null).map((t) => t.key),
        card.currentAgentId,
        targets.find((t) => t.machine === null && t.agent.agentId === DEFAULT_AGENT_ID)?.key,
      )}
      newAgent={newAgent}
      disclosure={(keys) =>
        plugin !== undefined &&
        keys.some((key) => installNeedsConfirm(plugin, installed.get(key))) ? (
          <StdioInstallBody plugin={plugin} machine={sharedMachine(targets, keys)} />
        ) : null
      }
      addTo={addTo}
      prepareApps={prepareApps}
      onOpenPlugin={forAgents ? onOpenPlugin : null}
      onRunningChange={onRunningChange}
      onClose={onClose}
    />
  );
}
