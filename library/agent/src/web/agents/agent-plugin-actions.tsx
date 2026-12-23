/**
 * The writes of the Agent settings Plugins sub-page — installing, updating and (the Project
 * owner's) uninstalling one library plugin on this Agent — as one hook the rows and the detail's
 * footer share, with the confirmations each asks first:
 *
 * - Install, any member's: at once, unless the plugin brings a stdio server the Agent does not
 *   carry yet (`installNeedsConfirm`); then it asks, naming each command and where it runs.
 * - Update, any member's: always asks, since it writes the library's copy over the Agent's, local
 *   edits included. The confirmation lists what it rewrites (`PluginUpdateParts`) and, where the
 *   plugin has stdio servers, the commands they run. For a copy newer than the library's the same
 *   reinstall is Use library version: its confirmation says so, and its parts read newer → older.
 * - Uninstall, the owner's: always asks — every part by name, and what stays: the workbenches'
 *   data folders, by path and size, read from the Agent's server when the confirmation opens,
 *   with one unticked box that deletes them too (`KeptPluginData`). A server older than that rule
 *   deletes them anyway, and the confirmation says so. One request takes the whole plugin; a part
 *   the server could not remove is named with why, and nothing left to remove counts as done.
 * - The server module of an installed plugin, any member's: at once — enabled, or asked of the
 *   administrator, by the rule an install applies (`askModuleOnAgent`). An install says in its
 *   toast what became of the module too.
 *
 * One write runs at a time: its button shows it running and the others take no press. Nothing
 * moves before the server answers — the row changes section when the lists read again land.
 * A failed write is said in a toast (a machine older than the request needs an update) and its
 * dialog stays open; nothing is read again.
 */
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type {
  PluginDataFolder,
  PluginModuleStatus,
} from "@prismshadow/penguin-library-plugin/types";
import { toastSuccess } from "@prismshadow/penguin-ui";
import {
  BookOpenIcon,
  FishingHookIcon,
  PlugIcon,
  SquareTerminalIcon,
} from "lucide-react";
import { Item, ItemContent, ItemGroup, ItemMedia, ItemTitle } from "@prismshadow/penguin-kit";
import { ConfirmDialog, type IconComponent } from "./kit-parts";
import {
  ApiError,
  api,
  toastInstall,
  S,
  localizedText,
  toastFailure,
  toldFailure,
} from "@prismshadow/penguin-web/internal";
import {
  KeptPluginData,
  PluginUpdateParts,
  StdioInstallBody,
  askModuleOnAgent,
  installNeedsConfirm,
  installOnAgent,
  stdioServers,
  toastModuleAsked,
  TileIcon,
  type TileIconSource,
  toastWriteError,
  uninstallFromAgent,
  AgentInstalls,
  AgentPluginGroup,
  AgentTarget,
  PackageUpdateDialog,
  PackageUpdate,
} from "@prismshadow/penguin-web/internal-hub";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { aheadVersionChange } from "./agent-plugin-version";
/** What a plugin is called on this page: the library's display name, else its name. */
export function agentPluginTitle(entry: AgentPluginGroup, locale: "zh" | "en"): string {
  return entry.plugin === null
    ? entry.name
    : localizedText(locale, entry.plugin.title || entry.name, entry.plugin.titleZh);
}

/**
 * The parts an uninstall removes, as its confirmation lists them: each kind's icon (an app its own)
 * and line.
 */
const partLines = (
  entry: AgentPluginGroup,
): Array<{ line: string; icon?: IconComponent; app?: TileIconSource }> => [
  ...entry.parts.skills.map((s) => ({
    icon: BookOpenIcon,
    line: S.agentPlugins.partSkill(s.name),
  })),
  ...entry.parts.hooks.map((h) => ({
    icon: FishingHookIcon,
    line: S.agentPlugins.partHook(h.name),
  })),
  ...entry.parts.mcpServers.map((m) => ({ icon: PlugIcon, line: S.agentPlugins.partMcp(m.name) })),
  ...entry.parts.workbenches.map((w) => ({
    app: { ...w, workbenchId: w.id, plugin: entry.name },
    line: S.agentPlugins.partWorkbench(w.id),
  })),
];

export interface AgentPluginActions {
  /** The plugin a write is running on; null when idle. */
  running: string | null;
  releaseFor: (entry: AgentPluginGroup) => PackageUpdate | null;
  install: (entry: AgentPluginGroup) => void;
  update: (entry: AgentPluginGroup) => void;
  uninstall: (entry: AgentPluginGroup) => void;
  /** Enables the plugin's server module, or asks the administrator to. */
  askModule: (entry: AgentPluginGroup, mod: PluginModuleStatus) => void;
  /** The confirmations; render them once, beside the rows. */
  modals: ReactNode;
}

export function useAgentPluginActions({
  target,
  agentName,
  machineLabel,
  installs,
  locale,
  onChanged,
  releaseFor,
}: {
  releaseFor: AgentPluginActions["releaseFor"];
  target: AgentTarget;
  /** As toasts and confirmations name the Agent. */
  agentName: string;
  /** The ssh alias of the machine the Agent lives on, for the stdio sentence; undefined on this server. */
  machineLabel: string | undefined;
  /** What the Agent carries now. */
  installs: AgentInstalls | undefined;
  locale: "zh" | "en";
  /** Reads the lists again after a write. */
  onChanged: () => Promise<void>;
}): AgentPluginActions {
  const [packageChoice, setPackageChoice] = useState<{
    title: string;
    release: PackageUpdate;
  } | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  /** The write waiting for its confirmation. */
  const [pending, setPending] = useState<{
    entry: AgentPluginGroup;
    verb: "install" | "update" | "uninstall";
  } | null>(null);
  /**
   * The uninstall confirmation's data folders, read when it opens: null while on the way, "legacy"
   * for a server whose uninstall deletes them anyway. `deleteData` is its box, unticked each time.
   */
  const [keptData, setKeptData] = useState<readonly PluginDataFolder[] | "legacy" | null>(null);
  const [deleteData, setDeleteData] = useState(false);
  const uninstalling = pending?.verb === "uninstall" ? pending.entry : null;
  useEffect(() => {
    setKeptData(null);
    setDeleteData(false);
    if (uninstalling === null) return;
    if (uninstalling.parts.workbenches.length === 0) {
      setKeptData([]);
      return;
    }
    let live = true;
    api
      .getAgentPluginData(target.projectId, target.agentId, uninstalling.name, target.machineId)
      .then(
        (res) => live && setKeptData(res.folders),
        // A 404 is a server without the route (a machine's may carry another code, or none),
        // whose uninstall keeps nothing; any other failure leaves the default (keep) unmeasured,
        // which the box then cannot offer to delete.
        (e: unknown) =>
          live && setKeptData(e instanceof ApiError && e.status === 404 ? "legacy" : []),
      );
    return () => {
      live = false;
    };
  }, [uninstalling, target.projectId, target.agentId, target.machineId]);

  /** Install or update: the library's copy written onto the Agent, which puts a missing part back too. */
  const runInstall = async (entry: AgentPluginGroup, verb: "install" | "update") => {
    const title = agentPluginTitle(entry, locale);
    setRunning(entry.name);
    try {
      const done = await installOnAgent(target, [entry.name]);
      const said =
        verb === "update"
          ? S.agentPlugins.updatedToast(title, agentName)
          : S.plugins.installedToast(title, agentName);
      toastInstall(`${said}${S.agent.takesEffectSuffix}`, entry.name, done.modules, machineLabel);
      setPending(null);
      await onChanged();
    } catch (e) {
      toastWriteError(e, target.machineId);
    } finally {
      setRunning(null);
    }
  };

  const runUninstall = async (entry: AgentPluginGroup) => {
    const title = agentPluginTitle(entry, locale);
    setRunning(entry.name);
    try {
      const outcome = await uninstallFromAgent(target, entry.name, entry.plugin, deleteData);
      if (outcome.kind === "removed" && outcome.failed.length > 0) {
        const named = outcome.failed.map((f) => S.agentPlugins.failedPart(f.name, f.error));
        toastFailure(
          toldFailure(S.agentPlugins.uninstallPartly(title, named.join(S.todo.listSeparator)), {
            what: "a plugin's parts could not all be removed",
            facts: [["Plugin", entry.name]],
            detail: outcome.failed.map((f) => `${f.name}: ${f.error}`).join("\n"),
          }),
        );
      } else {
        const kept = outcome.kind === "removed" && outcome.keptData.length > 0;
        toastSuccess(
          `${S.plugins.uninstalledToast(title, agentName)}${S.agent.takesEffectSuffix}${kept ? S.agentPlugins.keptDataToast : ""}`,
        );
      }
      setPending(null);
      await onChanged();
    } catch (e) {
      toastWriteError(e, target.machineId);
    } finally {
      setRunning(null);
    }
  };

  const runAsk = async (entry: AgentPluginGroup, mod: PluginModuleStatus) => {
    setRunning(entry.name);
    try {
      toastModuleAsked(agentPluginTitle(entry, locale), await askModuleOnAgent(target, mod));
      await onChanged();
    } catch (e) {
      toastWriteError(e, target.machineId);
    } finally {
      setRunning(null);
    }
  };

  const install = (entry: AgentPluginGroup) => {
    if (running !== null || entry.plugin === null) return;
    if (installNeedsConfirm(entry.plugin, installs)) setPending({ entry, verb: "install" });
    else void runInstall(entry, "install");
  };
  const update = (entry: AgentPluginGroup) => {
    if (running !== null || entry.plugin === null) return;
    const release = releaseFor(entry);
    if (release) setPackageChoice({ title: agentPluginTitle(entry, locale), release });
    else setPending({ entry, verb: "update" });
  };
  const uninstall = (entry: AgentPluginGroup) => {
    if (running !== null) return;
    setPending({ entry, verb: "uninstall" });
  };
  const askModule = (entry: AgentPluginGroup, mod: PluginModuleStatus) => {
    if (running === null) void runAsk(entry, mod);
  };

  const busy = running !== null;
  const close = () => {
    if (!busy) setPending(null);
  };
  const entry = pending?.entry;
  const plugin = entry?.plugin ?? null;
  const title = entry === undefined ? "" : agentPluginTitle(entry, locale);

  const modals = (
    <>
      <DialogPresence when={packageChoice && target.machineId === null ? packageChoice : null}>
        {(packageChoice, presence) => (
          <PackageUpdateDialog
            {...presence}
            projectId={target.projectId}
            title={packageChoice.title}
            release={packageChoice.release}
            onClose={() => setPackageChoice(null)}
          />
        )}
      </DialogPresence>
      <DialogPresence
        when={pending?.verb === "install" && plugin !== null ? { pending, plugin, title } : null}
      >
        {({ pending, plugin, title }, presence) => (
          <ConfirmDialog
            {...presence}
            title={S.plugins.installStdioTitle(title, agentName)}
            tone="primary"
            icon={SquareTerminalIcon}
            confirmLabel={S.skills.install}
            cancelLabel={S.common.cancel}
            busy={busy}
            onClose={close}
            onConfirm={() => void runInstall(pending.entry, "install")}
          >
            <StdioInstallBody
              plugin={plugin}
              lead={S.plugins.installStdioTitle(title, agentName)}
              machine={machineLabel}
            />
          </ConfirmDialog>
        )}
      </DialogPresence>

      <DialogPresence
        when={
          pending?.verb === "update" && plugin !== null
            ? { pending, plugin, title, aheadChange: aheadVersionChange(pending.entry) }
            : null
        }
      >
        {({ pending, plugin, title, aheadChange }, presence) => (
          <ConfirmDialog
            {...presence}
            title={
              pending.entry.status === "ahead"
                ? S.agentPlugins.useLibraryConfirmTitle(title)
                : S.plugins.updateConfirmTitle(title)
            }
            tone="primary"
            // Wide enough for a Skill's name beside its `old → new` versions, read whole.
            className="sm:max-w-lg"
            confirmLabel={
              pending.entry.status === "ahead"
                ? S.agentPlugins.useLibraryVersion
                : S.skills.updateAction
            }
            cancelLabel={S.common.cancel}
            busy={busy}
            onClose={close}
            onConfirm={() => void runInstall(pending.entry, "update")}
          >
            <div className="flex flex-col gap-3">
              {/* A copy newer than the library's is told in plugin versions, never the parts' dated
                  ones: the move back where the copy recorded its own, else the version it brings. */}
              {pending.entry.status === "ahead" && pending.entry.libraryVersion !== null && (
                <p>
                  {aheadChange !== null
                    ? S.agentPlugins.useLibraryConfirmChange(
                        title,
                        aheadChange.from,
                        aheadChange.to,
                      )
                    : S.agentPlugins.useLibraryConfirmVersion(title, pending.entry.libraryVersion)}
                </p>
              )}
              <p>
                {pending.entry.status === "ahead"
                  ? S.agentPlugins.useLibraryConfirmWarning(title)
                  : S.plugins.updateConfirmWarning(title)}
              </p>
              <PluginUpdateParts
                plugin={plugin}
                agents={[{ key: target.agentId, name: agentName, installs }]}
                partVersions={pending.entry.status !== "ahead"}
              />
              {/* The reinstall writes the plugin's stdio servers again: what each runs is said first. */}
              {stdioServers(plugin).length > 0 && (
                <StdioInstallBody plugin={plugin} machine={machineLabel} />
              )}
            </div>
          </ConfirmDialog>
        )}
      </DialogPresence>

      <DialogPresence
        when={
          pending?.verb === "uninstall" && entry !== undefined ? { pending, entry, title } : null
        }
      >
        {({ pending, entry, title }, presence) => (
          <ConfirmDialog
            {...presence}
            title={S.plugins.uninstallConfirmTitle(title)}
            confirmLabel={S.skills.uninstall}
            cancelLabel={S.common.cancel}
            busy={busy}
            onClose={close}
            onConfirm={() => void runUninstall(pending.entry)}
          >
            <div className="flex flex-col gap-3">
              <p>{S.agentPlugins.uninstallBody(title, agentName)}</p>
              {/* What goes, as the kit's delete-impact block lists it. */}
              <ItemGroup aria-label={title} className="rounded-lg border bg-muted/50 p-1">
                {partLines(entry).map(({ icon: Icon, app, line }) => (
                  <Item key={line} size="xs" className="px-2">
                    {Icon !== undefined && (
                      <ItemMedia variant="icon">
                        <Icon aria-hidden />
                      </ItemMedia>
                    )}
                    {app !== undefined && (
                      <ItemMedia className="-mx-0.5">
                        <TileIcon shortcut={app} size={20} />
                      </ItemMedia>
                    )}
                    <ItemContent>
                      <ItemTitle className="font-normal">{line}</ItemTitle>
                    </ItemContent>
                  </Item>
                ))}
              </ItemGroup>
              {entry.parts.workbenches.length > 0 && (
                <KeptPluginData
                  folders={keptData === "legacy" ? [] : keptData}
                  legacy={keptData === "legacy"}
                  deleteData={deleteData}
                  onDeleteData={setDeleteData}
                  disabled={busy}
                />
              )}
            </div>
          </ConfirmDialog>
        )}
      </DialogPresence>
    </>
  );

  return { releaseFor, running, install, update, uninstall, askModule, modals };
}
