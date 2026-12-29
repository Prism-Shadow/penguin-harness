/** Taking a plugin off one Agent, and out of the library too when an admin asks for it. */
import { useEffect, useId, useRef, useState } from "react";
import {
  Checkbox,
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@prismshadow/penguin-kit";
import type { PluginDataFolder, PluginItem } from "@prismshadow/penguin-library-plugin/types";
import type { DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import * as api from "@prismshadow/penguin-web/internal";
import { S } from "@prismshadow/penguin-web/internal";
import type { UninstallOutcome } from "./agent-plugin-writes";
import { targetName } from "./install-target";
import type { PluginCardProps } from "./plugin-card-props";
import { KeptPluginData } from "./plugin-kept-data";
import { PluginTile } from "./plugin-tile";
import { UninstallRunDialog, type UninstallStep } from "./uninstall-run";

const ICON_PX = 44;

export function AgentUninstallDialog({
  card,
  plugin,
  targetKey,
  title,
  onClose,
  ...presence
}: DialogPresenceProps & {
  card: PluginCardProps;
  plugin: PluginItem;
  targetKey: string;
  title: string;
  onClose: () => void;
}) {
  const { projectId, targets, libraryRemoval } = card;
  const id = useId();
  const agentName = targetName(targets, targetKey);
  const hasApps = (plugin.workbenches?.length ?? 0) > 0;
  /** Null while measured; "legacy" for a server whose uninstall deletes the data anyway. */
  const [keptData, setKeptData] = useState<readonly PluginDataFolder[] | "legacy" | null>(null);
  const [deleteData, setDeleteData] = useState(false);
  /** No other Agent holds it, so an admin may take it out of the library as well. */
  const [libraryAllowed, setLibraryAllowed] = useState(false);
  const [alsoLibrary, setAlsoLibrary] = useState(false);
  /** The re-reads a library removal holds until the dialog closes: the card would move under it. */
  const libraryReload = useRef<(() => void) | null>(null);

  useEffect(() => {
    const target = targets.find((t) => t.key === targetKey);
    if (target === undefined || projectId === null) return;
    const { agentId } = target.agent;
    let live = true;
    if (!hasApps) setKeptData([]);
    else
      api
        .getAgentPluginData(projectId, agentId, plugin.name, target.machine?.machineId ?? null)
        .then(
          (res) => live && setKeptData(res.folders),
          // A 404 is a server older than the rule that an uninstall keeps the data; any other
          // failure leaves the default (keep) unmeasured.
          (e: unknown) =>
            live && setKeptData(e instanceof api.ApiError && e.status === 404 ? "legacy" : []),
        );
    libraryRemoval?.holders().then(
      ({ agents, shipped, shared }) => {
        const others = agents.some((a) => a.projectId !== projectId || a.agentId !== agentId);
        if (live) setLibraryAllowed(!shipped && shared.length === 0 && !others);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
    // Read once per confirmation.
  }, [targetKey]);

  const words = S.plugins.uninstallRun;
  const plan = (): UninstallStep[] => [
    {
      key: `agent:${targetKey}`,
      name: words.agent(agentName),
      run: async (log) => {
        let why: string | null = null;
        const said: { outcome?: UninstallOutcome } = {};
        const ok = await card.onToggleInstall(targetKey, plugin, false, {
          quiet: true,
          deleteData,
          onError: (text) => (why = text),
          onRemoved: (outcome) => (said.outcome = outcome),
        });
        if (!ok) return why ?? S.plugins.guide.agentFailed;
        const done = said.outcome;
        if (done === undefined || done.kind === "nothing-left") {
          log(words.log.nothingLeft(agentName));
          return null;
        }
        log(words.log.agentRemoved(agentName));
        for (const kept of done.keptData) log(words.log.keptData(kept.path));
        if (deleteData) log(words.log.deletedData);
        for (const f of done.failed) log(words.log.partFailed(f.name, f.error));
        if (done.failed.length === 0) return null;
        const parts = done.failed.map((f) => S.agentPlugins.failedPart(f.name, f.error));
        return S.agentPlugins.uninstallPartly(plugin.name, parts.join(S.todo.listSeparator));
      },
    },
    ...(alsoLibrary && libraryAllowed && libraryRemoval !== undefined
      ? libraryRemoval.steps(false, (reload) => (libraryReload.current = reload))
      : []),
  ];

  return (
    <UninstallRunDialog
      {...presence}
      title={title}
      icon={<PluginTile row={card.row} art={card.art ?? null} size={ICON_PX} />}
      iconSize={ICON_PX}
      scope={libraryAllowed && alsoLibrary ? "server" : "agent"}
      plan={plan}
      onClose={() => {
        onClose();
        setDeleteData(false);
        setAlsoLibrary(false);
        libraryReload.current?.();
        libraryReload.current = null;
      }}
      body={
        <>
          <p>
            {S.plugins.uninstallConfirmBody(title, agentName, plugin.mcpServers.length > 0)}
            {/* No data folder measured: what goes and what stays, in words. */}
            {hasApps &&
              Array.isArray(keptData) &&
              keptData.length === 0 &&
              ` ${S.plugins.uninstallWorkbenchRecords}`}
          </p>
          {hasApps && (
            <KeptPluginData
              folders={keptData === "legacy" ? [] : keptData}
              legacy={keptData === "legacy"}
              deleteData={deleteData}
              onDeleteData={setDeleteData}
            />
          )}
          {libraryAllowed && (
            <Field orientation="horizontal">
              <Checkbox id={id} checked={alsoLibrary} onCheckedChange={setAlsoLibrary} />
              <FieldContent>
                <FieldLabel htmlFor={id}>{words.alsoLibrary}</FieldLabel>
                <FieldDescription>{words.alsoLibraryHint}</FieldDescription>
              </FieldContent>
            </Field>
          )}
        </>
      }
    />
  );
}
