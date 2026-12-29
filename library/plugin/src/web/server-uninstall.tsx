/** Taking a plugin off a server: its question, who loses it, and the steps that do it. */
import { useRef, useState } from "react";
import { BotIcon, CircleAlertIcon } from "lucide-react";
import {
  Alert,
  AlertAction,
  AlertTitle,
  Button,
  Item,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import type {
  PluginHoldersResponse,
  PluginMarketResponse,
} from "@prismshadow/penguin-library-plugin/types";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import * as api from "@prismshadow/penguin-web/internal";
import { S, apiErrorText, useLocale } from "@prismshadow/penguin-web/internal";
import type { PluginRow } from "./plugin-groups";
import { ServerKeptPluginData } from "./plugin-kept-data";
import { artOf } from "./plugin-market";
import { rowTitle } from "./plugin-marks";
import { PluginTile } from "./plugin-tile";
import { UninstallRunDialog, type UninstallStep } from "./uninstall-run";

export interface ServerUninstallTarget {
  specifier: string;
  name: string;
  machineId: string;
}

interface Pending extends ServerUninstallTarget {
  row: PluginRow;
  /** Who would lose it; null until the server has said. */
  holders: PluginHoldersResponse | null;
  error: string | null;
  /** Its workbenches' data goes too. */
  deleteData: boolean;
}

const ICON_PX = 44;

export function useServerUninstall({
  projectId,
  selfId,
  nameOf,
  hold,
  market,
  onUninstalled,
}: {
  projectId: string | null;
  selfId: string | undefined;
  nameOf: (machineId: string) => string;
  /** Holds the other rows while the server is written. */
  hold: (specifier: string | null) => void;
  market: PluginMarketResponse | null;
  /** Reads again what moved on `server` (null: this one). */
  onUninstalled: (server: string | null) => void;
}) {
  const { locale } = useLocale();
  const [pending, setPending] = useState<Pending | null>(null);
  const [uninstalling, setUninstalling] = useState(false);
  /** The re-reads a run holds until its dialog closes. */
  const reload = useRef<(() => void) | null>(null);
  const serverOf = (machineId: string) => (machineId === selfId ? null : machineId);

  const ask = (target: ServerUninstallTarget, row: PluginRow) => {
    if (projectId === null) return;
    const asked: Pending = { ...target, row, holders: null, error: null, deleteData: false };
    const answer = (said: Partial<Pending>) =>
      setPending((p) =>
        p?.specifier === target.specifier && p.machineId === target.machineId
          ? { ...p, ...said }
          : p,
      );
    setPending(asked);
    api.getPluginHolders(target.specifier, serverOf(target.machineId)).then(
      (holders) => answer({ holders }),
      (e: unknown) => answer({ error: apiErrorText(e) }),
    );
  };

  /**
   * Off a machine's list first when it is a machine's, so the fleet sync does not put it back; then
   * one request takes it off every Agent there and out of the library.
   */
  const steps = (
    target: ServerUninstallTarget & {
      deleteData: boolean;
      /** The last step's name in the dialog it is part of. */
      stepName?: string;
      /**
       * Holds the re-reads until the dialog closes: they move the row, and with it the dialog,
       * before the run has said how it went.
       */
      reloadLater: (reload: () => void) => void;
    },
  ): UninstallStep[] => {
    const server = serverOf(target.machineId);
    const words = S.plugins.uninstallRun;
    /** One write at a time on the page: the row shows it running, the other rows hold. */
    const holding = async (work: () => Promise<string | null>) => {
      if (projectId === null) return S.plugins.run.blocked;
      setUninstalling(true);
      hold(target.specifier);
      try {
        return await work();
      } catch (e) {
        return apiErrorText(e);
      } finally {
        setUninstalling(false);
        hold(null);
        target.reloadLater(() => onUninstalled(server));
      }
    };
    const offList: UninstallStep[] =
      server === null || projectId === null
        ? []
        : [
            {
              key: "list",
              name: words.machineList(nameOf(server)),
              run: (log) =>
                holding(async () => {
                  await api.uninstallPlugin(projectId, target.specifier, server);
                  log(words.log.listRemoved(nameOf(server)));
                  return null;
                }),
            },
          ];
    return [
      ...offList,
      {
        key: "server",
        name: target.stepName ?? words.server,
        run: (log) =>
          holding(async () => {
            const done = await api.uninstallPluginFromServer(
              target.specifier,
              server,
              target.deleteData,
            );
            const failed: string[] = [];
            for (const a of done.agents) {
              log(words.log.serverAgent(a.agentName, a.projectName));
              for (const f of a.failed ?? []) {
                log(words.log.partFailed(f.name, f.error));
                failed.push(S.agentPlugins.failedPart(`${a.agentName} · ${f.name}`, f.error));
              }
              for (const k of a.keptData ?? []) log(words.log.keptData(k.path));
            }
            if (target.deleteData) log(words.log.deletedData);
            log(words.log.libraryRemoved(target.name));
            return failed.length > 0
              ? S.plugins.installModel.uninstalledPartly(
                  target.name,
                  failed.join(S.todo.listSeparator),
                )
              : null;
          }),
      },
    ];
  };

  const dialog = (
    <DialogPresence when={pending}>
      {(pending, presence) => (
        <UninstallRunDialog
          {...presence}
          title={rowTitle(pending.row, locale)}
          icon={<PluginTile row={pending.row} art={artOf(market, pending.row)} size={ICON_PX} />}
          iconSize={ICON_PX}
          scope="server"
          confirmDisabled={
            pending.holders === null || pending.holders.shipped || pending.holders.shared.length > 0
          }
          plan={() => steps({ ...pending, reloadLater: (later) => (reload.current = later) })}
          onClose={() => {
            reload.current?.();
            reload.current = null;
            setPending(null);
          }}
          body={
            <ServerUninstallBody
              target={pending}
              busy={uninstalling}
              onDeleteData={(deleteData) =>
                setPending((p) => (p === null ? p : { ...p, deleteData }))
              }
              retry={() => ask(pending, pending.row)}
            />
          }
        />
      )}
    </DialogPresence>
  );

  return { ask, steps, uninstalling, dialog };
}

/**
 * Which Agents lose the plugin, and what becomes of its workbenches' data; or why it cannot run
 * (the build ships it, a Project's shared table lists it). The button waits for the answer.
 */
function ServerUninstallBody({
  target,
  retry,
  busy,
  onDeleteData,
}: {
  target: Pending;
  retry: () => void;
  busy: boolean;
  onDeleteData: (next: boolean) => void;
}) {
  const words = S.plugins.installModel;
  const { holders, error } = target;
  if (error !== null) {
    return (
      <Alert variant="destructive">
        <CircleAlertIcon />
        <AlertTitle className="font-normal">{error}</AlertTitle>
        <AlertAction>
          <Button size="sm" variant="outline" onClick={retry}>
            {S.common.retry}
          </Button>
        </AlertAction>
      </Alert>
    );
  }
  if (holders === null) {
    return (
      <div className="flex flex-col gap-3 text-sm">
        <p className="flex items-center gap-2 text-muted-foreground" aria-busy="true">
          <Spinner />
          {words.holdersLoading}
        </p>
      </div>
    );
  }
  if (holders.shipped) {
    return <p className="text-sm text-muted-foreground">{S.plugins.libraryBuiltinHint}</p>;
  }
  if (holders.shared.length > 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {words.sharedRefused(holders.shared.map((p) => p.projectName).join(S.todo.listSeparator))}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="text-muted-foreground">
        {words.uninstallBody(target.name, holders.agents.length)}
      </p>
      {holders.agents.length > 0 && (
        <>
          <HolderList agents={holders.agents} />
          <ServerKeptPluginData
            agents={holders.agents}
            deleteData={target.deleteData}
            onDeleteData={onDeleteData}
            busy={busy}
          />
        </>
      )}
    </div>
  );
}

const NAMED = 5;

/** The Agents by name, each with its Project, up to {@link NAMED}; the rest counted. */
function HolderList({ agents }: { agents: PluginHoldersResponse["agents"] }) {
  const rest = agents.length - NAMED;
  return (
    <ItemGroup variant="muted" data-testid="impact-list">
      {agents.slice(0, NAMED).map((agent) => (
        <Item key={`${agent.projectId}/${agent.agentId}`} size="xs" className="px-2">
          <ItemMedia variant="icon">
            <BotIcon />
          </ItemMedia>
          <ItemContent className="min-w-0 flex-row items-baseline gap-2">
            <ItemTitle>{agent.agentName}</ItemTitle>
            <Tooltip>
              <TooltipTrigger
                render={<span className="truncate text-sm text-muted-foreground" tabIndex={0} />}
              >
                {agent.projectName}
              </TooltipTrigger>
              <TooltipContent>{agent.projectName}</TooltipContent>
            </Tooltip>
          </ItemContent>
        </Item>
      ))}
      {rest > 0 && (
        <p className="px-2 py-1.5 text-sm text-muted-foreground">
          {S.plugins.installModel.moreAgents(rest)}
        </p>
      )}
    </ItemGroup>
  );
}
