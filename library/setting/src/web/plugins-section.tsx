/**
 * Plugin options (admin only, server-global): one card per settings entry
 * — a group a module contributes (the sandbox) or a loaded plugin's declared configuration —
 * drawn from its schema: a string, a secret, a boolean, a number, a choice, a list of lines or
 * a table (a row per preset, say; plugin-config-table.tsx) per field, so the page knows nothing
 * about any particular entry. Fields a group marks `advanced` sit in a fold under the others,
 * collapsed by default (advanced-fold.tsx). A group with a `switch` draws that field alone while
 * it is off, and one that reports a `backend` it lacks offers to install it when the switch is
 * turned on (sandbox-backend-prompt.tsx). An entry naming a
 * `parent` is drawn inside that card (the plugin index's sources inside plugin sources) with a
 * Save of its own; notices the entry reports sit under its title. How a card commits — switches
 * when flipped, everything typed on the card's own Save — is plugin-config-card.tsx. A secret
 * field always starts empty and shows the stored value's mask under it: blank keeps what is
 * stored, typing replaces it, and the clear checkbox drops it. The server validates against the
 * same schema and answers a rejected field by name, which renders under that field.
 *
 * Each server keeps its own values, so the page edits one machine at a time: a picker at the
 * top switches between this server and the machines the Project holds a connection to, and
 * every read, save and action goes to the picked machine through this server's tunnel.
 * Nothing is copied between machines. Picking another machine replaces every card, so with an
 * unsaved card it asks first. A page opens on this server, except a plugin's page that only a
 * machine has (`machine`), which opens on that machine.
 *
 * Values hydrate when the section mounts and every stored response is adopted as the new
 * truth; a card with unsaved edits keeps them against it. The plugin picks a change up through
 * its watch, so nothing here says "restart".
 *
 * The same page serves every page of the Settings dialog's Plugins group, each settings group as
 * a status page (plugin-group-page.tsx): the plugin sources page (`host: "sources"`), the Agent
 * sandbox page (`host: "sandbox"`) and a plugin's own page (`plugin`, plugin-page.tsx). Which page
 * draws which group is plugin-config-groups.ts, so each group is drawn in exactly one place.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { PluginConfigEntry } from "@prismshadow/penguin-library-plugin/types";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  localizedText,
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
  installInOrder,
  missingBackend,
} from "./lib/sandbox-backend-prompt";
import { SETTINGS_SCOPE } from "./lib/unsaved/scopes";
import { MachinePicker } from "@prismshadow/penguin-web/internal-hub";
import { PluginCard, type GroupLayout } from "./plugin-config-card";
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
} from "@prismshadow/penguin-kit";
import { ServerIcon } from "kubai-icons-react/line";
import { PackageIcon, TriangleAlertIcon } from "lucide-react";
import { guardLeave, toastSuccess, toastError } from "@prismshadow/penguin-ui";
import { focusControl } from "./settings-anchor";
import { ConfirmDialog, SettingsCard, SettingsRow, SettingsSection } from "./settings-kit";

/**
 * Brings one card into view once the list has loaded — an opening that names a card (the
 * composer's permission menu names `sandbox`) lands on it rather than on the top of the page.
 * Once per opening: scrolling away afterwards is the person's choice.
 */
function FocusCard({ focus, ready }: { focus: string | undefined; ready: boolean }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const done = useRef(false);
  useEffect(() => {
    if (focus === undefined || !ready || done.current) return;
    const card = anchor.current?.parentElement?.querySelector(
      `[data-plugin-config="${CSS.escape(focus)}"]`,
    );
    if (card) {
      card.scrollIntoView({ block: "start" });
      done.current = true;
    }
  }, [focus, ready]);
  return <span ref={anchor} hidden />;
}

/**
 * The page's machine switch. Picking another machine replaces every card with that machine's,
 * so while a card holds unsaved edits it asks first — like leaving the page.
 */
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
    // The machine whose settings the page shows, as a card of its own above the group's cards.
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
  focus,
  plugin,
  machine: initialMachine = null,
  host = "sources",
  onOpenSources,
  onCloseDialog,
  onRetry,
  layout,
  waiting = null,
}: {
  focus?: string;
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
  onRetry?: () => Promise<unknown>;
  /** Lays the page's one group out in place of its page. */
  layout?: (group: MachineGroupLayout) => ReactNode;
  /** Drawn until the settings are read. */
  waiting?: ReactNode;
} = {}) {
  const page: GroupPage =
    plugin !== undefined
      ? { kind: "plugin", plugin }
      : host === "sandbox"
        ? { kind: "sandbox" }
        : { kind: "sources" };
  // The language on screen, as the dictionary switch tells it (a remount follows every switch).
  const locale = webLocale();
  const localized = (en: string | undefined, zhText: string | undefined) =>
    en === undefined ? undefined : localizedText(locale, en, zhText);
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
    effect?: string;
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
      toastError(S.plugins.installModel.configureWithAiNoAgent);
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

  /**
   * While any group reports work in progress (an install it started), its notices and actions
   * are read again every few seconds — only those: a draft being typed elsewhere on the page is
   * not replaced, and a group that finished gets its new notices and buttons the same way.
   */
  const inProgress = (entries ?? []).some(
    (e) =>
      (e.notices ?? []).some((n) => n.tone === "progress") ||
      e.report?.version?.state === "preparing",
  );
  useEffect(() => {
    if (!inProgress) return;
    let cancelled = false;
    // The machine whose settings are on screen: an install started over there reports its
    // progress over there.
    const timer = setTimeout(() => {
      void api.adminGetPluginConfig(machine).then(
        (config) => {
          if (cancelled) return;
          setEntries((prev) =>
            (prev ?? []).map((e) => {
              const next = config.plugins.find((p) => p.name === e.name);
              if (next === undefined) return e;
              const { notices: _n, actions: _a, report: _r, ...rest } = e;
              return {
                ...rest,
                ...(next.notices !== undefined ? { notices: next.notices } : {}),
                ...(next.actions !== undefined ? { actions: next.actions } : {}),
                ...(next.report !== undefined ? { report: next.report } : {}),
              };
            }),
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
   * A group action's button: asks first, with the action's own title (see pendingAction) — except
   * the action the group's own report names as its "check again", which only reads and runs at
   * once. Decided here from the stored entry, never from what the button says about itself.
   */
  const askAction = (entry: PluginConfigEntry, id: string) => {
    if (entry.report?.recheck === id) {
      void runAction(entry, id);
      return;
    }
    const action = entry.actions?.find((a) => a.id === id);
    const effect =
      action?.description === undefined
        ? undefined
        : (localized(action.description, action.descriptionZh) ?? action.description);
    setPendingAction({
      entry,
      id,
      title: (action && localized(action.title, action.titleZh)) ?? action?.title ?? id,
      ...(effect !== undefined && effect !== "" ? { effect } : {}),
    });
  };

  /**
   * Runs a group's action: what the deployment must DO once on the machine (the Windows
   * sandbox's local accounts). The result's own words are what the person sees — the module
   * knows what happened, this page does not — and the groups it answers with replace ours,
   * because a setup that worked changes what the card says about itself.
   */
  const runAction = async (entry: PluginConfigEntry, action: string) => {
    const mark = `${entry.name}\0${action}`;
    setBusy(mark);
    try {
      const res = await api.adminRunPluginConfigAction({ name: entry.name, action }, machine);
      setEntries(res.plugins);
      const message = localized(res.message, res.messageZh) ?? res.message;
      if (res.ok) toastSuccess(message);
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
    if (pkgs !== null) {
      setOffered({
        jobId: String(++offerJobSeq.current),
        projectId,
        machine: targetMachine,
        machineName: targetMachine === null ? S.plugins.thisServer : nameOf(targetMachine),
        pkgs,
      });
    }
  };
  const persistDontAsk = (targetMachine: string | null, dontAskAgain: boolean) => {
    if (dontAskAgain) dismissBackendPrompt(targetMachine ?? THIS_SERVER_KEY);
  };
  const closePrompt = (dontAskAgain: boolean) => {
    if (offered !== null) persistDontAsk(offered.machine, dontAskAgain);
    setOffered(null);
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

  const partClass = "flex flex-col gap-6";
  /** The host's plugin sources page, as opposed to the sandbox's or a plugin's own. */
  const sourcesPage = plugin === undefined && host === "sources";

  if (entries === null) {
    return (
      <SettingsSection>
        {(picker !== null || waiting !== null) && (
          <div className={partClass}>
            {picker}
            {waiting}
          </div>
        )}
      </SettingsSection>
    );
  }

  // The cards this page draws; each group lands on exactly one page.
  const cards = cardsOn(page, entries);
  return (
    <SettingsSection>
      {(picker !== null || loadError !== null || cards.length > 0 || sourcesPage) && (
        <div className={partClass}>
          {picker}
          {loadError !== null && (
            <SettingsUnread
              name={machine === null ? S.plugins.thisServer : nameOf(machine)}
              reason={loadError}
              onRetry={() => Promise.all([read(machine), onRetry?.()])}
            />
          )}
          <FocusCard focus={focus} ready={entries.length > 0} />
          {plugin !== undefined &&
            (machine !== null || initialMachine !== null) &&
            loadError === null &&
            cards.length === 0 && (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <PackageIcon />
                  </EmptyMedia>
                  <EmptyDescription>
                    {/* On this server, only a plugin a machine alone has shows nothing here; a machine
                    that names any group's plugin is new enough that this one has none there. */}
                    {machine === null
                      ? S.settings.pluginPage.notOnThisServer
                      : entries.some((e) => e.plugin !== undefined)
                        ? S.settings.pluginPage.noneOnMachine(nameOf(machine))
                        : S.settings.pluginPage.onAdminPage(
                            nameOf(machine),
                            S.settings.pluginsTitle,
                          )}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          {/* A host page with no group to draw says so, where its cards would be. */}
          {sourcesPage && loadError === null && cards.length === 0 && (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <PackageIcon />
                </EmptyMedia>
                <EmptyDescription>{S.settings.pluginSourcesEmpty}</EmptyDescription>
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
        {pendingAction === null
          ? ""
          : pendingAction.effect !== undefined
            ? `${pendingAction.effect} ${S.settings.pluginActionConfirm}`
            : S.settings.pluginActionConfirm}
      </ConfirmDialog>
      <SandboxBackendPrompt
        jobId={offered?.jobId}
        pkgs={offered?.pkgs ?? null}
        machineId={offered?.machine}
        machineName={
          offered?.machineName ?? (machine === null ? S.plugins.thisServer : nameOf(machine))
        }
        runInstall={(pkg, callbacks) => {
          if (offered === null) return Promise.resolve({});
          return runOfferedInstall(offered, pkg, callbacks);
        }}
        onConfirm={({ dontAskAgain }) => {
          if (offered !== null) persistDontAsk(offered.machine, dontAskAgain);
        }}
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
        onClose={(dontAskAgain) => closePrompt(dontAskAgain)}
      />
    </SettingsSection>
  );
}
