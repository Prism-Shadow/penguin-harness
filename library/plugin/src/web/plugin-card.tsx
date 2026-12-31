/**
 * One plugin of the market: what stands in its group (plugin-market-card.tsx) and the dialogs it
 * opens: its detail, the install guide, an update's and an uninstall's confirmation. A library
 * plugin of Skills and hooks and a server module such as a sandbox backend wear the same.
 *
 * In its group it has one action, by its state (market-action.ts); a right-click and the "…" of
 * its detail have the rest.
 */
import { useEffect, useRef, useState } from "react";
import { PenLineIcon } from "lucide-react";

import * as api from "@prismshadow/penguin-web/internal";
import {
  MENU_KEY,
  useAgentAvatarSrc,
  S,
  apiUrl,
  locatedAppKey,
  downloadArchive,
  useLocale,
  toastApiError,
  createDeferredAction,
} from "@prismshadow/penguin-web/internal";
import { ConfirmDialog } from "@prismshadow/penguin-kit";
import { AgentUninstallDialog } from "./agent-uninstall";
import { CardDetail } from "./card-detail";
import { CardInstallGuide } from "./card-guide";
import { sharedMachine, targetName } from "./install-target";
import type { PluginCardProps } from "./plugin-card-props";
import { packageUpdate } from "./plugin-package-update";
import { MarketPluginCard, type PluginStateBadge } from "./plugin-market-card";
import { marketAction } from "./market-action";
import { openingTarget, readInstallHistory } from "./install-history";
import type { DeferredActionController, RowActionItem } from "@prismshadow/penguin-web/internal";
import { InstallProgress } from "./install-bar";
import { installPlan, installStepWords } from "./install-progress";
import { type ServerStep } from "./plugin-install-flow";
import { PluginTile } from "./plugin-tile";
import { moduleOnThisServer } from "./plugin-readme";
import type { PluginRow } from "./plugin-groups";
import { McpSetUpModal, StdioInstallBody } from "./plugin-mcp";
import {
  PluginStatusMark,
  rowElsewhere,
  rowNote,
  rowShortDescription,
  rowTitle,
  rowVersion,
  statusHint,
} from "./plugin-marks";
import {
  agentInstallable,
  onboardingWorkbench,
  pluginComplete,
  stdioServers,
} from "./plugin-status";
import { PluginUpdateParts } from "./plugin-update-parts";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** Where a row's package downloads as a zip — a library plugin's, or a server module's on this server — or null when its package is not here. */
export function pluginArchiveUrl(row: PluginRow): string | null {
  if (row.library !== undefined) return api.libraryPluginArchiveUrl(row.library.name);
  if (row.module !== undefined && moduleOnThisServer(row.module)) {
    return api.registryPluginArchiveUrl(row.module.specifier);
  }
  return null;
}

export type { PluginCardProps, QuietWrite } from "./plugin-card-props";

export function PluginCard(props: PluginCardProps) {
  const { row, status, usage, categoryTitle, targets, installed } = props;
  const { locale } = useLocale();
  const avatarSrc = useAgentAvatarSrc();
  const plugin = row.library;
  const [ownDetailOpen, setOwnDetailOpen] = useState(false);
  const [closingDetail, setClosingDetail] = useState(false);
  const detailCloseRef = useRef<DeferredActionController | null>(null);
  const onDetailOpenChangeRef = useRef(props.onDetailOpenChange);
  onDetailOpenChangeRef.current = props.onDetailOpenChange;
  if (props.detailOpen !== true && closingDetail) setClosingDetail(false);
  useEffect(() => {
    if (props.detailOpen !== true) detailCloseRef.current?.cancel();
  }, [props.detailOpen]);
  useEffect(() => () => detailCloseRef.current?.cancel(), []);
  const detailOpen = (props.detailOpen ?? ownDetailOpen) && !closingDetail;
  const setDetailOpen = (open: boolean) => {
    if (!open && props.onDetailOpenChange !== undefined) {
      setClosingDetail(true);
      if (detailCloseRef.current === null) detailCloseRef.current = createDeferredAction();
      detailCloseRef.current.schedule(() => {
        onDetailOpenChangeRef.current?.(false);
      });
      if (props.detailOpen === undefined) setOwnDetailOpen(false);
      return;
    }
    detailCloseRef.current?.cancel();
    if (open && closingDetail) setClosingDetail(false);
    if (props.onDetailOpenChange !== undefined) props.onDetailOpenChange(open);
    if (props.detailOpen === undefined) setOwnDetailOpen(open);
  };
  // The install guide (plugin-install-guide.tsx). It stays mounted while it installs, closed
  // or not, so the Agents chosen still get the plugin once the server has it.
  const [installOpen, setInstallOpen] = useState(false);
  const [guideRunning, setGuideRunning] = useState(false);
  // Whether the guide's dialog has played its exit since it last opened: it stays mounted until it
  // has (and, while it installs, until the install ends), so it closes with the kit's motion.
  const [guideExited, setGuideExited] = useState(true);
  if (installOpen && guideExited) setGuideExited(false);
  const guideMounted = installOpen || guideRunning || !guideExited;
  // From the server's first step to the Agent's last: an Agent can hold the plugin before its app
  // is ready, so nothing offers Open until the run is over.
  const installing = props.busy || guideRunning;
  const closeInstall = () => setInstallOpen(false);
  // Agents pending an update confirmation (null = none): an update is an overwriting reinstall,
  // so it is confirmed against the list of parts it rewrites before it runs.
  const [pendingUpdate, setPendingUpdate] = useState<string[] | null>(null);
  const [updating, setUpdating] = useState(false);
  // Agent pending an uninstall confirmation (null = none): uninstalling deletes the installed
  // files, local edits included.
  const [pendingUninstall, setPendingUninstall] = useState<string | null>(null);
  // Agent whose Set up form is open (null = none).
  const [setUpAgent, setSetUpAgent] = useState<string | null>(null);
  const targetOf = (key: string) => targets.find((t) => t.key === key);

  const hint = statusHint(row, status, usage);
  // One rule for the card and the sheet: a plugin installed anywhere (a server module in any state
  // but none, or on an Agent) is managed, one this build cannot run too, since the flow is where it
  // is removed. Only a module that is here can read as incompatible.
  const installedAnywhere =
    (row.module !== undefined && row.module.state !== "none") ||
    (props.pending !== true && (usage?.usedBy.length ?? 0) > 0);
  /** Made for another operating system than this machine's: said in place of its line. */
  const elsewhere = installedAnywhere ? undefined : rowElsewhere(row);
  const version = rowVersion(row);
  const description = rowShortDescription(row, locale);
  // What the dialogs below call the plugin: what its card does.
  const title = rowTitle(row, locale);
  const behind = usage?.behind ?? [];
  const currentId = props.currentAgentId;
  const onAgent =
    currentId !== undefined &&
    plugin !== undefined &&
    pluginComplete(plugin, installed.get(currentId));

  // Where the package stands on this server: built in (the build ships it — never uninstalled
  // from the server), on the server (an admin put it there, or a Project lists its module), or
  // not here yet.
  const builtIn =
    row.module?.shipped === true || (plugin !== undefined && plugin.source !== "installed");
  const onServer =
    !builtIn &&
    (plugin?.source === "installed" || (row.module !== undefined && row.module.state !== "none"));
  /** Not on the server yet, and the build's offline archive says it carries Agent content. */
  const preServerAgent =
    plugin === undefined && !builtIn && row.module?.entry?.offline?.library === true;
  /** It has something for Agents: two steps; a plugin of server modules alone has one. */
  const agentContent = (plugin !== undefined && agentInstallable(plugin)) || preServerAgent;
  const contentsKnown = plugin !== undefined || builtIn || row.module?.entry?.offline !== undefined;
  // An Agent can already have a shipped Skill while its Project has yet to list the module.
  const shippedHybrid = plugin?.modules === true && row.module?.shipped === true;
  /** The flow's server step, for this plugin and this reader. */
  function installServerStep(): ServerStep {
    if (shippedHybrid && row.module?.state !== "active") {
      if (row.module?.state !== "none") return "unavailable";
      return props.isAdmin ? "enable" : "held";
    }
    if (plugin !== undefined || onServer || (builtIn && row.module?.state !== "none"))
      return "done";
    if (props.isAdmin) return builtIn ? "enable" : "install";
    return !builtIn && (agentContent || !contentsKnown) ? "ask" : "held";
  }
  const serverStep = installServerStep();
  /** The stages a server install of this plugin has for this reader: the bar's segments. */
  const plan = installPlan({
    server: serverStep === "install" || serverStep === "enable" ? serverStep : "none",
    remote: props.remoteInstall === true,
    modules: row.module?.entry?.offline?.modules ?? null,
    agents:
      agentContent &&
      (serverStep === "done" ||
        serverStep === "install" ||
        serverStep === "enable" ||
        shippedHybrid),
  });
  /** The same bar under the card's words, while the install runs. */
  const compactProgress = props.busy ? (
    <InstallProgress
      plan={plan}
      stage={props.stage}
      progress={props.progress}
      label={S.plugins.installModel.progressLabel(title)}
    />
  ) : undefined;
  /** The targets Open may use: they carry the whole plugin and can be acted on now. */
  const openCandidates =
    plugin === undefined
      ? []
      : targets
          .filter((t) => t.machine?.live !== false && pluginComplete(plugin, installed.get(t.key)))
          .map((t) => t.key);
  /**
   * The Agent Open uses: the latest of `preferred` it may use (the guide's just-added Agents),
   * else the one this browser saw install it most recently, the current Agent, the first.
   */
  const openKey = (preferred: readonly string[] = []): string | null => {
    if (plugin === undefined) return null;
    const fresh = [...preferred].reverse().find((key) => openCandidates.includes(key));
    if (fresh !== undefined) return fresh;
    const history =
      props.projectId === null ? { plugins: {}, last: null } : readInstallHistory(props.projectId);
    return openingTarget(history, plugin.name, openCandidates, currentId);
  };
  /** The app a target opens for this plugin: its onboarding workbench, else its first one there. */
  const appOn = (key: string): string | null => {
    if (plugin === undefined) return null;
    const own = installed.get(key)?.workbenches;
    const mine = (plugin.workbenches ?? []).filter((w) => own?.get(w.name)?.plugin === plugin.name);
    const onboarding = onboardingWorkbench(plugin);
    if (onboarding !== null && mine.some((w) => w.name === onboarding)) return onboarding;
    return mine[0]?.name ?? null;
  };
  /** What Open does with `key`, or null when it can do nothing there. */
  const openAction = (key: string | null): { hint: string; run: () => void } | null => {
    const target = key === null ? undefined : targetOf(key);
    if (plugin === undefined || target === undefined) return null;
    const name = targetName(targets, target.key);
    const app = appOn(target.key);
    if (app !== null && props.onOpenApp !== undefined) {
      const openApp = props.onOpenApp;
      return {
        hint: S.plugins.market.openAppWith(name),
        run: () => openApp(locatedAppKey(target.agent.agentId, app, target.machine?.machineId)),
      };
    }
    if (props.onOpenChat === undefined) return null;
    const openChat = props.onOpenChat;
    return { hint: S.plugins.market.openChatWith(name), run: () => openChat(plugin, target) };
  };
  const opener = installing ? null : openAction(openKey());
  /** Where a running install stands, in the words of a one-line control. */
  const stepNow = installStepWords(
    props.busy ? props.progress : null,
    props.busy ? props.stage : null,
    true,
  );
  const confirmUpdate = async () => {
    if (pendingUpdate === null || plugin === undefined) return;
    setUpdating(true);
    await props.onUpdateOutdated(plugin.name, pendingUpdate);
    setUpdating(false);
    setPendingUpdate(null);
  };

  const archivePath = pluginArchiveUrl(row);
  const archiveUrl =
    archivePath && row.origin?.live !== false ? apiUrl(archivePath, row.origin?.machineId) : null;
  const exportPlugin = async (url: string) => {
    try {
      await downloadArchive(url, row.name);
    } catch (e) {
      toastApiError(e);
    }
  };

  /** The newer package this server can take, an administrator's to press; null for none. */
  const release =
    props.isAdmin && props.showPackageUpdates && row.module?.entry?.localInstall !== undefined
      ? packageUpdate(row.module.entry)
      : null;

  /**
   * What else can be done with the plugin, for the "…" of its detail and the right-click on its
   * row: one more Agent, its options, the package to take away, and last what takes it off.
   */
  const moreItems = (): RowActionItem[] => {
    const words = S.plugins.uninstallRun;
    const mod = row.module;
    const held = props.busy || props.blocked;
    const out: RowActionItem[] = [];
    if (opener !== null && agentContent)
      out.push({
        id: "install-more",
        label: S.plugins.market.installOnAnother,
        icon: null,
        group: "open",
        hotkey: MENU_KEY.new,
        onSelect: () => setInstallOpen(true),
      });
    if (props.onOpenOptions !== undefined)
      out.push({
        id: "options",
        label: S.plugins.options,
        icon: null,
        group: "change",
        hotkey: MENU_KEY.settings,
        onSelect: props.onOpenOptions,
      });
    if (archiveUrl !== null)
      out.push({
        id: "export",
        label: S.plugins.exportPlugin,
        icon: null,
        group: "change",
        onSelect: () => void exportPlugin(archiveUrl),
      });
    // An admin's. A module the build ships leaves this Project alone; a removal another Project
    // still needs says why it cannot run.
    if (props.isAdmin && builtIn && mod !== undefined && mod.state !== "none")
      out.push({
        id: "module-remove",
        label: words.fromProject,
        icon: null,
        group: "remove",
        hotkey: MENU_KEY.remove,
        danger: true,
        ...(mod.removeBlocked !== undefined
          ? { disabled: mod.removeBlocked }
          : held
            ? { disabled: stepNow }
            : mod.shared === true
              ? { hint: S.plugins.sharedHint }
              : {}),
        onSelect: () => props.onModuleApply(false),
      });
    // A package that is no part of the build goes from the server; the page confirms it first,
    // naming the Agents that lose it.
    if (props.isAdmin && onServer && !builtIn && props.onServerUninstall !== undefined)
      out.push({
        id: "server-uninstall",
        label: words.fromServer,
        icon: null,
        group: "remove",
        hotkey: MENU_KEY.remove,
        danger: true,
        ...(held ? { disabled: stepNow } : {}),
        onSelect: props.onServerUninstall,
      });
    return out;
  };

  // What the build cannot run of a server module.
  const note = rowNote(row);
  /** Said only where it can't run here, or not all of it, or isn't there yet. */
  const stateBadge: PluginStateBadge | null =
    props.pending === true
      ? null
      : status === "incompatible"
        ? { label: S.plugins.status.incompatible, tone: "warning", hint: note ?? hint }
        : status === "not-here"
          ? { label: S.plugins.status["not-here"], tone: "secondary", hint }
          : note !== undefined
            ? { label: S.plugins.market.cannotRunHere, tone: "warning", hint: note }
            : null;
  // Keep every DialogPresence mounted from the card's first render so every dialog plays its
  // enter transition on its very first open (DialogPresence renders null while idle, and all
  // expensive detail/guide values stay computed lazily inside the render callbacks).
  const dialogs = (
    <>
      <DialogPresence when={detailOpen}>
        {(_, presence) => (
          <CardDetail
            {...presence}
            card={props}
            hint={hint}
            {...(elsewhere !== undefined ? { elsewhere } : {})}
            badge={stateBadge}
            opener={opener}
            serverStep={serverStep}
            agentContent={agentContent}
            running={installing ? stepNow : null}
            release={release}
            menu={moreItems}
            onInstall={() => setInstallOpen(true)}
            onUpdate={setPendingUpdate}
            onSetUp={setSetUpAgent}
            onUninstall={setPendingUninstall}
            onClose={() => setDetailOpen(false)}
          />
        )}
      </DialogPresence>
      {guideMounted && (
        <CardInstallGuide
          card={props}
          open={installOpen}
          title={title}
          hint={hint}
          serverStep={serverStep}
          agentContent={agentContent}
          contentsKnown={contentsKnown}
          preServerAgent={preServerAgent}
          shippedHybrid={shippedHybrid}
          onOpenPlugin={(added) => {
            const action = openAction(openKey(added));
            if (action === null) return;
            closeInstall();
            action.run();
          }}
          onRunningChange={setGuideRunning}
          onClose={closeInstall}
          onClosed={() => setGuideExited(true)}
        />
      )}
      <DialogPresence
        when={plugin !== undefined && pendingUpdate !== null ? { plugin, pendingUpdate } : null}
      >
        {({ plugin, pendingUpdate }, presence) => (
          <ConfirmDialog
            {...presence}
            // Wide enough for a Skill's name beside its `old → new` versions, read whole.
            className="sm:max-w-lg"
            icon={<PenLineIcon />}
            title={S.plugins.updateConfirmTitle(title)}
            description={S.plugins.updateConfirmWarning(title)}
            confirmLabel={S.skills.updateAction}
            busy={updating}
            onClose={() => setPendingUpdate(null)}
            onConfirm={() => void confirmUpdate()}
          >
            <div className="min-w-0 space-y-3 text-foreground">
              {/* Per Agent, the parts the reinstall overwrites, old → new. */}
              <PluginUpdateParts
                plugin={plugin}
                agents={pendingUpdate.map((key) => ({
                  key,
                  name: targetName(targets, key, true),
                  installs: installed.get(key),
                }))}
              />
              {/* It writes the stdio servers again too, perhaps with a changed command: what each
                  runs here is said before it does. */}
              {stdioServers(plugin).length > 0 && (
                <StdioInstallBody plugin={plugin} machine={sharedMachine(targets, pendingUpdate)} />
              )}
            </div>
          </ConfirmDialog>
        )}
      </DialogPresence>
      <DialogPresence
        when={
          plugin !== undefined && pendingUninstall !== null ? { plugin, pendingUninstall } : null
        }
      >
        {({ plugin, pendingUninstall }, presence) => (
          <AgentUninstallDialog
            {...presence}
            card={props}
            plugin={plugin}
            targetKey={pendingUninstall}
            title={title}
            onClose={() => setPendingUninstall(null)}
          />
        )}
      </DialogPresence>
      <DialogPresence
        when={
          plugin !== undefined && setUpAgent !== null && props.projectId !== null
            ? { plugin, setUpAgent, projectId: props.projectId }
            : null
        }
      >
        {({ plugin, setUpAgent, projectId }, presence) => (
          <McpSetUpModal
            {...presence}
            projectId={projectId}
            agentId={targetOf(setUpAgent)?.agent.agentId ?? setUpAgent}
            machineId={targetOf(setUpAgent)?.machine?.machineId ?? null}
            agentName={targetName(targets, setUpAgent)}
            title={title}
            plugin={plugin}
            onClose={() => setSetUpAgent(null)}
            onSaved={() => props.onMcpChanged(setUpAgent)}
          />
        )}
      </DialogPresence>
    </>
  );

  if (props.surface === "none") return dialogs;
  // One action, by state (market-action.ts): Install opens the guide, Open opens the plugin with
  // the Agent that most recently installed it; everything else lives in the detail.
  // A member asks an admin from the guide; only a package nobody can ask for is held.
  const memberHeld = !props.isAdmin && !agentContent && serverStep === "held";
  const state = marketAction({
    pending: props.pending === true,
    busy: installing,
    agentContent,
    usedBy: usage?.usedBy.length ?? 0,
    moduleRunning:
      row.module !== undefined && (row.module.state === "active" || row.module.state === "pending"),
    memberHeld: memberHeld || serverStep === "unavailable",
  });
  const openGuide = () => {
    if (props.batchMode && props.onToggleBatchSelect) props.onToggleBatchSelect();
    else setInstallOpen(true);
  };
  const batch = props.batchMode === true && props.onToggleBatchSelect !== undefined;
  /** The action as words, whether it acts, and what it does. */
  const main: {
    kind: string;
    label: string;
    disabled: boolean;
    hint?: string;
    onClick: () => void;
  } = batch
    ? {
        kind: "batch",
        label: props.batchSelected
          ? S.plugins.installModel.batch.selected
          : S.plugins.installModel.batch.select,
        disabled: false,
        onClick: openGuide,
      }
    : state.kind === "busy"
      ? {
          kind: "busy",
          label: stepNow,
          disabled: false,
          onClick: () => setInstallOpen(true),
        }
      : behind.length > 0 || release !== null
        ? {
            // Opening it stays in its detail and the row's menu until the newer copy is taken.
            kind: "update",
            label: S.skills.updateAction,
            disabled: props.blocked,
            onClick: () =>
              behind.length > 0 ? setPendingUpdate(behind) : props.onModuleApply(true, release!.to),
          }
        : state.kind === "open"
          ? {
              kind: "open",
              label: S.plugins.openApp,
              disabled: false,
              ...(opener !== null ? { hint: opener.hint } : {}),
              onClick: () => opener?.run(),
            }
          : state.kind === "install"
            ? {
                kind: "install",
                label: S.skills.install,
                disabled: state.held || props.blocked,
                ...(state.held ? { hint: S.plugins.installModel.adminOnly } : {}),
                onClick: openGuide,
              }
            : {
                kind: state.kind,
                label: S.plugins.market.installed,
                disabled: true,
                onClick: () => undefined,
              };
  const named =
    main.kind === "open"
      ? S.plugins.market.openNamed(title)
      : main.kind === "install"
        ? S.plugins.market.installNamed(title)
        : main.kind === "batch"
          ? S.plugins.installModel.batch.selectNamed(title)
          : `${main.label} · ${title}`;
  /** What differs from the others: the versions of an update, its machine. */
  const metaWords = [
    release !== null ? S.plugins.updateVersions(release.from, release.to) : null,
    row.origin?.label ? S.chat.machineTag(row.origin.label) : null,
  ].filter((w): w is string => w !== null);
  const mark =
    !batch &&
    main.kind !== "update" &&
    (state.kind === "installed" || (state.kind === "open" && opener === null));
  return (
    <>
      <MarketPluginCard
        layout={props.layout === "featured" ? "featured" : "row"}
        name={row.name}
        title={title}
        description={elsewhere ?? description}
        state={stateBadge}
        {...(metaWords.length > 0 ? { meta: metaWords.join(" · ") } : {})}
        icon={<PluginTile row={row} art={props.art ?? null} />}
        onOpen={() => setDetailOpen(true)}
        menu={() =>
          main.kind === "update" && opener !== null
            ? [
                {
                  id: "open",
                  label: S.plugins.openApp,
                  icon: null,
                  group: "open",
                  onSelect: opener.run,
                },
                ...moreItems(),
              ]
            : moreItems()
        }
        action={
          elsewhere !== undefined
            ? null
            : state.kind === "pending" && !batch
              ? "pending"
              : mark
                ? {
                    mark: (
                      <PluginStatusMark
                        // On an Agent out of reach there is nothing to open: it is installed.
                        status={state.kind === "installed" ? status : "installed"}
                        hint={hint}
                      />
                    ),
                  }
                : {
                    kind: main.kind,
                    label: main.label,
                    ariaLabel: named,
                    disabled: main.disabled,
                    busy: main.kind === "busy",
                    ...(batch ? { pressed: props.batchSelected === true } : {}),
                    ...(main.hint !== undefined ? { hint: main.hint } : {}),
                    ...(state.kind === "busy" && !batch ? { progress: compactProgress } : {}),
                    onClick: main.onClick,
                  }
        }
      />
      {dialogs}
    </>
  );
}
