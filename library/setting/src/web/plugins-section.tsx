/**
 * A page of plugin options (admin only): the settings groups that plugin-config-groups.ts puts on
 * it, each a card (plugin-config-card.tsx). It serves plugin sources, the Agent sandbox and every
 * plugin's own page, and knows nothing about any particular group.
 *
 * Each server keeps its own values, so the page edits one machine at a time: a picker at the top
 * switches between this server and the machines the Project holds a connection to, and every read,
 * save and action goes to the picked one. With an unsaved card it asks first.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { PluginConfigEntry } from "@prismshadow/penguin-library-plugin/types";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  apiErrorText,
  useSessionsIfAny,
  useAgentsToAsk,
  useProjectIfAny,
  toastApiError,
  toastFailure,
  toldFailure,
  pluginSourceConfigRequest,
  requestAiChat,
  type FailedPluginDownload,
} from "@prismshadow/penguin-web/internal";
import { webLocale } from "@prismshadow/penguin-web-plugin";
import {
  THIS_SERVER_KEY,
  backendToOffer,
  dismissBackendPrompt,
  missingBackend,
} from "./lib/sandbox-backend-prompt";
import { SETTINGS_SCOPE } from "./lib/unsaved/scopes";
import { MachinePicker } from "@prismshadow/penguin-web/internal-hub";
import { PluginCard, type GroupLayout } from "./plugin-config-card";
import { pluginWords } from "./plugin-config-parts";
import { cardsOn, type GroupPage } from "./plugin-config-groups";
import { withLiveParts } from "./plugin-config-live";
import { SandboxBackendPrompt } from "./sandbox-backend-prompt";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Button,
  Spinner,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  guardLeave,
  toast,
} from "@prismshadow/penguin-kit";
import { ServerIcon } from "kubai-icons-react/line";
import { PackageIcon, TriangleAlertIcon } from "lucide-react";
import { focusControl } from "./settings-anchor";
import { ConfirmDialog, SettingsCard, SettingsRow, SettingsSection } from "./settings-kit";

/** The page's machine switch, which asks first while a card holds unsaved edits. */
export function ConfigMachinePicker({
  machine,
  machineIds,
  nameOf,
  disabled,
  onPick,
}: {
  machine: string | null;
  machineIds: readonly string[];
  nameOf: (id: string) => string;
  disabled: boolean;
  onPick: (machine: string | null) => void;
}) {
  return (
    <SettingsCard>
      <SettingsRow icon={ServerIcon} label={S.settings.pluginConfigMachine}>
        <MachinePicker
          size="sm"
          aria-label={S.settings.pluginConfigMachine}
          choices={[
            { value: THIS_SERVER_KEY, label: S.plugins.thisServer },
            ...machineIds.map((id) => ({ value: id, label: nameOf(id) })),
          ]}
          value={machine ?? THIS_SERVER_KEY}
          onChange={(v) => {
            if (disabled) return;
            void guardLeave(() => onPick(v === THIS_SERVER_KEY ? null : v), SETTINGS_SCOPE);
          }}
        />
      </SettingsRow>
    </SettingsCard>
  );
}

const NO_MACHINES: readonly string[] = [];
const NO_LABELS: ReadonlyMap<string, string> = new Map();

/** Where plugin settings would stand: why they could not be read, and a way to ask again. */
export function SettingsUnread({
  name,
  reason,
  text,
  onRetry,
}: {
  /** The machine asked. */
  name: string;
  reason: string;
  /** What was asked for, where that is not the machine's plugins: the whole sentence. */
  text?: string;
  /** Resolves with the answer; the notice stays until the settings are there. */
  onRetry: () => Promise<unknown>;
}) {
  const [asking, setAsking] = useState(false);
  const notice = useRef<HTMLDivElement>(null);
  // The settings that take the notice's place take the focus of its button too.
  useLayoutEffect(() => {
    const el = notice.current!;
    return () => {
      const place = el.parentElement;
      if (place === null || !el.contains(document.activeElement)) return;
      queueMicrotask(() => {
        if (!el.isConnected) focusControl(place, place);
      });
    };
  }, []);
  const ask = async () => {
    setAsking(true);
    // The same answer comes back within a frame or two: it is seen to have been asked for.
    await Promise.all([onRetry(), new Promise((done) => setTimeout(done, ASKING_MS))]);
    setAsking(false);
  };
  return (
    <Alert ref={notice} variant="warning">
      <TriangleAlertIcon />
      <AlertDescription>{text ?? S.plugins.machineUnreadable(name, reason)}</AlertDescription>
      <AlertAction>
        <Button
          size="sm"
          variant="outline"
          disabled={asking}
          focusableWhenDisabled
          onClick={() => void ask()}
        >
          {/* The spinner stands over the word, so the button keeps its width. */}
          <span className={asking ? "opacity-0" : undefined}>{S.common.retry}</span>
          {asking && <Spinner className="absolute" />}
        </Button>
      </AlertAction>
    </Alert>
  );
}

/** How long Retry is seen to ask, at least. */
const ASKING_MS = 400;

/** A group a page lays out by itself, on the machine shown. */
export interface MachineGroupLayout extends GroupLayout {
  /** Null for this server. */
  machine: string | null;
  /** Asks to install the sandbox backend this system takes; absent with none to install. */
  installBackend?: (() => void) | undefined;
}

export function PluginsSection({
  plugin,
  machine: initialMachine = null,
  host = "sources",
  onOpenSources,
  onCloseDialog,
  onRetry,
  layout,
  waiting = null,
}: {
  /** On a plugin's page: its package — only its settings groups. */
  plugin?: string;
  /** The machine the page opens on: null for this server (a plugin only a machine has names it). */
  machine?: string | null;
  /** Without `plugin`: which of the host's own pages this is. */
  host?: "sources" | "sandbox";
  /** Navigates to the Plugin Sources settings page for the target machine; returns false if cancelled by unsaved-changes guard. */
  onOpenSources?: (targetMachine: string | null) => boolean | void | Promise<boolean | void>;
  /** Guarded close of the parent Settings dialog; returns false if cancelled by unsaved-changes guard. */
  onCloseDialog?: () => boolean | void | Promise<boolean | void>;
  /** The settings that could not be read are asked for again: what the page read beside them too. */
  onRetry?: (() => Promise<unknown>) | undefined;
  /** Lays the page's one group out in place of its page. */
  layout?: ((group: MachineGroupLayout) => ReactNode) | undefined;
  /** Drawn until the settings are read. */
  waiting?: ReactNode;
} = {}) {
  const page: GroupPage =
    plugin !== undefined
      ? { kind: "plugin", plugin }
      : host === "sandbox"
        ? { kind: "sandbox" }
        : { kind: "sources" };
  // A remount follows every switch of the language.
  const locale = webLocale();
  const say = pluginWords(locale);
  /** Every entry as stored on the machine on screen; each card holds its own draft (PluginCard). */
  const [entries, setEntries] = useState<PluginConfigEntry[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /**
   * A group action awaiting confirmation, with its own title. A plugin cannot mark an action
   * as dangerous, so every one asks before it runs on the machine.
   */
  const [pendingAction, setPendingAction] = useState<{
    entry: PluginConfigEntry;
    id: string;
    title: string;
    /** What the action does, in the plugin's own words, when it gave any. */
    effect: string | undefined;
  } | null>(null);
  // The Project's connected machines; none outside the app's providers (a test, the gallery).
  const sessions = useSessionsIfAny();
  const machineIds = sessions?.machineIds ?? NO_MACHINES;
  const machineLabels = sessions?.machineLabels ?? NO_LABELS;
  /** The machine whose settings the page shows and saves: null for this server. */
  const [machine, setMachine] = useState<string | null>(initialMachine);
  const machineRef = useRef<string | null>(machine);
  machineRef.current = machine;
  useEffect(() => {
    setMachine(initialMachine);
  }, [initialMachine]);
  /** Why the picked machine's settings could not be read, when they could not. */
  const [loadError, setLoadError] = useState<string | null>(null);
  const nameOf = (id: string) => machineLabels.get(id) ?? id;
  const machineName = (id: string | null) => (id === null ? S.plugins.thisServer : nameOf(id));
  const projectCtx = useProjectIfAny();
  const projectId = projectCtx?.currentProject?.projectId ?? null;
  /** The backend package offer, bound to the Project and machine active when it opened. */
  const [offered, setOffered] = useState<{
    jobId: string;
    projectId: string | null;
    machine: string | null;
    machineName: string;
    pkgs: string[];
  } | null>(null);
  const [offeredRunning, setOfferedRunning] = useState(false);
  const offeredRunningRef = useRef(false);
  const offerJobSeq = useRef(0);
  const agentsToAsk = useAgentsToAsk();
  const configureSourcesWithAi = async (failed: readonly FailedPluginDownload[]) => {
    let request;
    try {
      request = pluginSourceConfigRequest(failed, await agentsToAsk(null));
    } catch (err) {
      toastApiError(err, { text: S.listFailed.agents });
      return;
    }
    if (request === null) {
      toast.error(S.plugins.installModel.configureWithAiNoAgent);
      return;
    }
    if (onCloseDialog !== undefined) {
      const allowed = await onCloseDialog();
      if (allowed === false) return;
    }
    setOffered(null);
    requestAiChat(request);
  };

  /** One entry's stored state changed; every other entry stays as it is. */
  const adoptOne = (stored: PluginConfigEntry) =>
    setEntries((prev) => (prev ?? []).map((e) => (e.name === stored.name ? stored : e)));

  const reading = useRef(0);
  /**
   * Reads a machine's settings, which become what every card shows (a card with unsaved edits keeps
   * them); an answer that a later question has overtaken is dropped.
   */
  const read = useCallback(async (from: string | null) => {
    const turn = ++reading.current;
    let list: PluginConfigEntry[] = [];
    let failed: string | null = null;
    try {
      list = (await api.adminGetPluginConfig(from)).plugins;
    } catch (e) {
      // A machine that cannot answer — no connection, or a build without these routes —
      // shows an empty page with the reason, not this server's settings under its name; this
      // server too, so what is missing is said for as long as it is missing.
      failed = apiErrorText(e);
    }
    if (turn !== reading.current) return;
    setEntries(list);
    setLoadError(failed);
  }, []);
  useEffect(() => {
    setEntries(null);
    setLoadError(null);
    // Discard any unconfirmed backend offer from the previous machine so it can never be
    // relabeled or submitted to the newly picked machine.
    setOffered((prev) => (offeredRunningRef.current ? prev : null));
    void read(machine);
    return () => {
      reading.current++;
    };
  }, [machine, read]);

  /** While a group reports work in progress, what the groups say is read again every 2 s. */
  const inProgress = (entries ?? []).some(
    (e) =>
      (e.notices ?? []).some((n) => n.tone === "progress") ||
      e.report?.version?.state === "preparing",
  );
  useEffect(() => {
    if (!inProgress) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void api.adminGetPluginConfig(machine).then(
        (config) => {
          if (cancelled) return;
          setEntries((prev) =>
            withLiveParts(prev ?? [], config.plugins, ["notices", "actions", "report"]),
          );
        },
        () => {
          // A failed read leaves the card as it was; the next change of `entries` does not
          // come, so try again on the same schedule.
          if (!cancelled) setEntries((prev) => (prev === null ? prev : [...prev]));
        },
      );
    }, 2000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [entries, inProgress, machine]);

  /**
   * A group action's button: asks first, except for the group's "check again", which only reads.
   * Decided from the stored entry, never from what the button says about itself.
   */
  const askAction = (entry: PluginConfigEntry, id: string) => {
    if (entry.report?.recheck === id) {
      void runAction(entry, id);
      return;
    }
    const action = entry.actions?.find((a) => a.id === id);
    setPendingAction({
      entry,
      id,
      title: say(action?.title, action?.titleZh) ?? id,
      effect: say(action?.description, action?.descriptionZh),
    });
  };

  /** Runs a group's action and says the result in the plugin's own words. */
  const runAction = async (entry: PluginConfigEntry, action: string) => {
    const mark = `${entry.name}\0${action}`;
    setBusy(mark);
    try {
      const res = await api.adminRunPluginConfigAction({ name: entry.name, action }, machine);
      setEntries(res.plugins);
      const message = say(res.message, res.messageZh);
      if (res.ok) toast.success(message);
      else
        toastFailure(
          toldFailure(message, {
            what: "a plugin's action failed",
            facts: [
              ["Plugin", entry.name],
              ["Action", action],
            ],
            detail: res.message,
          }),
        );
    } catch (e) {
      toastApiError(e);
    } finally {
      // A change can have begun meanwhile: the mark is its own then.
      setBusy((now) => (now === mark ? null : now));
    }
  };

  /**
   * The switch was turned on (and stored): if the machine reports no sandbox backend for its
   * OS, ask whether to install its default ones. The switch stays on whatever the answer.
   */
  const offerBackend = (entry: PluginConfigEntry, asked = false) => {
    if (offeredRunningRef.current) return;
    const targetMachine = machine;
    const pkgs = asked
      ? missingBackend(entry)
      : backendToOffer(entry, targetMachine ?? THIS_SERVER_KEY);
    if (pkgs === null) return;
    setOffered({
      jobId: String(++offerJobSeq.current),
      projectId,
      machine: targetMachine,
      machineName: machineName(targetMachine),
      pkgs,
    });
  };
  const persistDontAsk = (dontAskAgain: boolean) => {
    if (offered !== null && dontAskAgain) dismissBackendPrompt(offered.machine ?? THIS_SERVER_KEY);
  };

  /** Installs one offered sandbox backend package against the offer's captured Project and machine. */
  const runOfferedInstall = async (
    offer: NonNullable<typeof offered>,
    pkg: string,
    {
      onProgress,
      onStage,
      onRun,
      signal,
    }: {
      onProgress: (received: number, total: number | null) => void;
      onStage: (stage: api.InstallStage) => void;
      onRun?: (run: { cancellable: boolean }) => void;
      signal?: AbortSignal;
    },
  ): Promise<{
    loadError?: string | undefined;
    queued?: boolean | undefined;
    loading?: boolean | undefined;
  }> => {
    if (offer.projectId === null) {
      throw new Error(S.settings.sandboxBackendPrompt.noProject);
    }
    const to = offer.machine ?? (await api.getInstalledPlugins(offer.projectId, null)).machineId;
    const res = await api.installPluginStream(
      offer.projectId,
      pkg,
      to,
      onProgress,
      onStage,
      undefined,
      {
        run: api.newInstallRun(),
        ...(onRun !== undefined ? { onRun } : {}),
        ...(signal !== undefined ? { signal } : {}),
      },
    );
    if (offer.machine !== null) {
      return { queued: true };
    }
    const row = res.plugins.find((p) => p.specifier === pkg);
    return { loadError: row?.error, loading: res.loading === true };
  };

  const refreshAfterOffered = async (targetMachine: string | null) => {
    try {
      const config = await api.adminGetPluginConfig(targetMachine);
      if (machineRef.current !== targetMachine) return;
      setEntries((prev) => withLiveParts(prev ?? [], config.plugins));
    } catch (e) {
      if (machineRef.current === targetMachine) toastApiError(e);
    }
  };

  // Only when there is another machine to pick: a single server has nothing to switch to.
  const picker =
    machineIds.length > 0 ? (
      <ConfigMachinePicker
        machine={machine}
        machineIds={machineIds}
        nameOf={nameOf}
        disabled={busy !== null || offeredRunning}
        onPick={setMachine}
      />
    ) : null;

  /** The host's plugin sources page, as opposed to the sandbox's or a plugin's own. */
  const sourcesPage = plugin === undefined && host === "sources";

  if (entries === null) {
    return (
      <SettingsSection>
        {(picker !== null || waiting !== null) && (
          <div className="flex flex-col gap-6">
            {picker}
            {waiting}
          </div>
        )}
      </SettingsSection>
    );
  }

  // The cards this page draws; each group lands on exactly one page.
  const cards = cardsOn(page, entries);
  /** Said where the cards would be, on a page that should have some. */
  const empty = sourcesPage
    ? S.settings.pluginSourcesEmpty
    : plugin === undefined || (machine === null && initialMachine === null)
      ? null
      : machine === null
        ? S.settings.pluginPage.notOnThisServer
        : // One that names any group's plugin is new enough that this one has none there.
          entries.some((e) => e.plugin !== undefined)
          ? S.settings.pluginPage.noneOnMachine(nameOf(machine))
          : S.settings.pluginPage.onAdminPage(nameOf(machine), S.settings.pluginsTitle);
  return (
    <SettingsSection>
      {(picker !== null || loadError !== null || cards.length > 0 || sourcesPage) && (
        <div className="flex flex-col gap-6">
          {picker}
          {loadError !== null && (
            <SettingsUnread
              name={machineName(machine)}
              reason={loadError}
              onRetry={() => Promise.all([read(machine), onRetry?.()])}
            />
          )}
          {empty !== null && loadError === null && cards.length === 0 && (
            <Empty variant="outline">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <PackageIcon />
                </EmptyMedia>
                <EmptyDescription>{empty}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          {cards.map((card) => (
            <PluginCard
              key={card.name}
              layout={
                layout === undefined
                  ? undefined
                  : (group) =>
                      layout({
                        ...group,
                        machine,
                        installBackend:
                          missingBackend(card) === null
                            ? undefined
                            : () => offerBackend(card, true),
                      })
              }
              titled={cards.length > 1}
              headed={!sourcesPage || cards.length > 1}
              members={[card, ...entries.filter((e) => e.parent === card.name)]}
              machine={machine}
              busy={busy}
              setBusy={setBusy}
              locale={locale}
              onStored={adoptOne}
              onStoredAll={setEntries}
              onAction={askAction}
              onSwitchedOn={(entry) => offerBackend(entry)}
            />
          ))}
        </div>
      )}
      <ConfirmDialog
        open={pendingAction !== null}
        // The question names the action and the machine; the button repeats the action.
        title={
          pendingAction !== null
            ? S.settings.pluginActionTitle(
                pendingAction.title,
                machine === null ? null : nameOf(machine),
              )
            : ""
        }
        tone="default"
        onClose={() => setPendingAction(null)}
        onConfirm={() => {
          if (pendingAction !== null) void runAction(pendingAction.entry, pendingAction.id);
          setPendingAction(null);
        }}
        confirmLabel={pendingAction?.title ?? ""}
        cancelLabel={S.common.cancel}
      >
        {[pendingAction?.effect, S.settings.pluginActionConfirm].filter(Boolean).join(" ")}
      </ConfirmDialog>
      <SandboxBackendPrompt
        jobId={offered?.jobId}
        pkgs={offered?.pkgs ?? null}
        machineId={offered?.machine}
        machineName={offered?.machineName ?? machineName(machine)}
        runInstall={(pkg, callbacks) => {
          if (offered === null) return Promise.resolve({});
          return runOfferedInstall(offered, pkg, callbacks);
        }}
        onConfirm={({ dontAskAgain }) => persistDontAsk(dontAskAgain)}
        onRunningChange={(running) => {
          offeredRunningRef.current = running;
          setOfferedRunning(running);
        }}
        onOpenSources={
          onOpenSources !== undefined && offered !== null
            ? () => {
                const targetMachine = offered.machine;
                void Promise.resolve(onOpenSources(targetMachine)).then((allowed) => {
                  if (allowed !== false) setOffered(null);
                });
              }
            : undefined
        }
        onConfigureWithAi={(failed) => void configureSourcesWithAi(failed)}
        onComplete={() => {
          if (offered !== null) void refreshAfterOffered(offered.machine);
        }}
        onClose={(dontAskAgain) => {
          persistDontAsk(dontAskAgain);
          setOffered(null);
        }}
      />
    </SettingsSection>
  );
}
