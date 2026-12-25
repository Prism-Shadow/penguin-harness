/**
 * Agent settings page "Plugins" tab: what the Agent carries, in four sub-pages switched under the
 * tab strip by one segmented control, each named in the address (`?tab=plugins|skills|hooks|
 * workbenches`, plugins-subpages.ts):
 *
 * - **Plugins** (agent-plugins-page.tsx): the Agent's plugins and the ones the library could still
 *   give it, one compact row each as on the Hooks sub-page — install and update for any member,
 *   uninstall for the Project owner — with a search box and "Open the Plugins page", which opens
 *   that page with this Agent as the current one. A plugin's detail is addressable
 *   (`&plugin=<name>`).
 * - **Skills**: "Enable skills", the alert under it, every Skill on the Agent, then the skills
 *   prompt it governs.
 * - **Hooks**: "Enable hooks", and every hook package.
 * - **Workbenches**: "Enable workbenches", the Agent-wide switch over every workbench's own, and
 *   every workbench.
 *
 * The three kind sub-pages are flat lists: a plugin's parts and the user's own side by side, each
 * part a plugin installed marked after its name with the puzzle that names the plugin and points
 * at it — the Plugins sub-page opens with the plugin's row marked, and no detail opens
 * (agent-skills.tsx, agent-hooks.tsx, agent-workbenches.tsx). A row itself opens the part's own
 * files read-only, from its directory in the Agent State (part-files-dialog.tsx). Each has its
 * own Import at the bar's end. The switches are written at once and are the Project owner's
 * alone (a member sees their state). MCP servers have no sub-page: a plugin's are listed in its
 * detail, and they are edited on the Tools tab.
 *
 * The bar and the fold under it are drawn in every state of the page, so nothing in them moves
 * when an answer lands. One read serves all four sub-pages: the Agent's plugin lists, its
 * workbenches, its config (for the switches) and the library of the server it lives on. Switching
 * sub-page reads nothing again; every change reads them again rather than patching them, and the
 * lists on screen stay until the new ones land. News of a change made elsewhere is coalesced: one
 * read in flight, at most one more after it, however many items of news arrive meanwhile. The
 * answers are handed to the Plugins page's stores too (agent-installs.ts, plugin-reads.ts), so
 * that page shows the same thing next.
 */
import { SystemAgentApps } from "./system-agent-settings";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";
import type { WorkbenchesResponse } from "@prismshadow/penguin-server/api";
import type {
  AgentPluginsInstallResponse,
  PluginGroupItem,
} from "@prismshadow/penguin-library-plugin/types";
import type { WorkbenchInfo } from "@prismshadow/penguin-library-workbench";
import { toastSuccess } from "@prismshadow/penguin-ui";
import {
  Alert,
  AlertDescription,
  Button,
  InsetGroupFootnote,
  SearchInput,
  Segmented,
  SegmentedItem,
} from "@prismshadow/penguin-kit";
import {
  AnvilIcon,
  BookOpenIcon,
  ExternalLinkIcon,
  FishingHookIcon,
  LockIcon,
  UploadIcon,
} from "lucide-react";
import * as api from "@prismshadow/penguin-web/internal";
import {
  useAgentLocation,
  useInstantSetting,
  onPluginsChanged,
  useOnPluginModulesChanged,
  publishMachineAgentsChanged,
  readMachineAgents,
  useAgentsOn,
  S,
  WORKBENCH_UPDATED_EVENT,
  useAuth,
  useLocale,
  useMachines,
  agentDisplayName,
  useProject,
  ReadFailed,
  toldFailure,
  toastFailure,
} from "@prismshadow/penguin-web/internal";
import {
  LIBRARY_KEY,
  agentInstalls,
  agentPluginGroups,
  installsKey,
  pluginLibrary,
  AgentPluginGroups,
  workbenchLoadFailure,
} from "@prismshadow/penguin-web/internal-hub";
import { agentPluginTitle } from "./agent-plugin-actions";
import { AgentPluginsPage } from "./agent-plugins-page";
import { HookImportDialog, useHookRows } from "./agent-hooks";
import { SkillImportDialog, useSkillRows } from "./agent-skills";
import { WorkbenchImportDialog, useWorkbenchRows } from "./agent-workbenches";
import { PartFilesDialog } from "./part-files-dialog";
import {
  PLUGINS_SUBPAGES,
  PLUGIN_PARAM,
  type PartRef,
  type PartSource,
  type PluginsSubPage,
} from "./plugins-subpages";
import {
  SettingsCard,
  SettingsSwitchRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { usePromptInjection } from "./prompt-injection-controls";
import { ListEmpty, PartList, useMarkedRow } from "./part-row";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** Everything the sub-pages list, as the Agent's server last answered. */
interface Lists {
  installed: AgentPluginsInstallResponse;
  workbenches: WorkbenchesResponse;
  /** The library by category: the Plugins sub-page's tags name them. */
  library: PluginGroupItem[];
  /** The Agent State's absolute path on that server: where a part's files are. */
  stateDir: string;
}

/** Which import dialog is open. */
type ImportKind = "skill" | "hook" | "workbench";

/** The plugin each part came from, by kind, keyed as the rows look them up. */
interface Sources {
  skills: ReadonlyMap<string, PartSource>;
  hooks: ReadonlyMap<string, PartSource>;
  workbenches: ReadonlyMap<string, PartSource>;
}

const NO_SOURCES: Sources = { skills: new Map(), hooks: new Map(), workbenches: new Map() };

export function PluginsTab({
  system = false,
  agentId,
  subPage,
  onSubPage,
  onConfigChanged,
}: {
  agentId: string;
  system?: boolean;
  /** The sub-page the address names. */
  subPage: PluginsSubPage;
  /** Writes the sub-page (or the Tools tab) into `?tab=`: the settings page's tab switch. */
  onSubPage: (next: PluginsSubPage | "tools") => void;
  /** The switches and the prompt write the Agent config directly, so the settings page must refetch its own copy — otherwise a later Prompt-tab save from stale data would silently revert them. */
  onConfigChanged?: () => void;
}) {
  const { locale } = useLocale();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { currentProject, reloadAgents, setCurrentAgentId } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const isOwner = !system && currentProject?.role === "owner";
  const isAdmin = useAuth().user?.isAdmin === true;
  /** The machine the Agent lives on (null: this server), and the Agents that server runs. */
  const machineId = useAgentLocation();
  const agent = useAgentsOn(machineId).find((a) => a.agentId === agentId);
  const agentName = agent ? agentDisplayName(agent) : agentId;
  const machines = useMachines();
  /** The machine's ssh alias, where a stdio server's command would run; undefined here. */
  const machineLabel =
    machineId === null
      ? undefined
      : (machines.state?.machines.find((m) => !m.local && m.machineId === machineId)?.alias ??
        machineId);

  const skillsSwitch = usePromptInjection({
    agentId,
    feature: "skills",
    strings: S.skills.injection,
    canEdit: isOwner,
    onConfigChanged,
  });
  const hooksSwitch = usePromptInjection({
    agentId,
    feature: "hooks",
    strings: S.hooks.injection,
    canEdit: isOwner,
    onConfigChanged,
  });
  const applySkills = skillsSwitch.applyConfig;
  const applyHooks = hooksSwitch.applyConfig;

  const [lists, setLists] = useState<Lists | null>(null);
  // Only a read that failed with nothing to show renders inline; actions report in toasts.
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null);
  const [importing, setImporting] = useState<ImportKind | null>(null);
  /** The Plugins sub-page's search: what is on screen, narrowed; not remembered. */
  const [query, setQuery] = useState("");
  /** The part whose files are open, read-only. */
  const [openPart, setOpenPart] = useState<PartRef | null>(null);
  /** The plugin a part's puzzle last pointed at: its row on the Plugins sub-page, for a moment. */
  const { marked: markedPlugin, mark: markPlugin } = useMarkedRow<string>();

  /** The newest read: an answer to an older one is not taken. */
  const asked = useRef(0);
  const load = useCallback(async () => {
    if (!projectId) return;
    const mine = ++asked.current;
    try {
      const [installed, workbenches, config, library] = await Promise.all([
        api.getAgentPlugins(projectId, agentId, machineId),
        api.getWorkbenches(projectId, agentId, machineId),
        api.getAgentConfig(projectId, agentId, machineId),
        api.getPluginLibrary(machineId),
      ]);
      if (asked.current !== mine) return;
      applySkills(config.config);
      applyHooks(config.config);
      agentInstalls.accept(installsKey(projectId, machineId, agentId), installed);
      // The Plugins page reads this server's library alone.
      if (machineId === null) pluginLibrary.accept(LIBRARY_KEY, library);
      setLists({ installed, workbenches, library: library.groups, stateDir: config.stateDir });
      setFailed(null);
    } catch (e) {
      if (asked.current === mine) setFailed({ cause: e });
    }
  }, [projectId, agentId, machineId, applySkills, applyHooks]);

  /**
   * The read the page's news asks for: one in flight and at most one more after it, for the
   * Agent it was asked about. The news comes in bursts — right after a start, listing the
   * workbenches loads every one of them, and each load says so — and a read per item of news
   * would ask the server for every list once per workbench while the first answer is still out.
   */
  const reading = useRef<{ agent: string; done: Promise<void>; owed: boolean } | null>(null);
  const agentKey = JSON.stringify([projectId, machineId, agentId]);
  const current = useRef(agentKey);
  current.current = agentKey;
  const reread = useCallback((): Promise<void> => {
    const inFlight = reading.current;
    if (inFlight !== null && inFlight.agent === agentKey) {
      inFlight.owed = true;
      return inFlight.done;
    }
    const entry = { agent: agentKey, done: Promise.resolve(), owed: false };
    const run = async () => {
      do {
        entry.owed = false;
        await load();
      } while (entry.owed && current.current === agentKey);
    };
    entry.done = run().finally(() => {
      if (reading.current === entry) reading.current = null;
    });
    reading.current = entry;
    return entry.done;
  }, [load, agentKey]);

  useEffect(() => {
    void reread();
    // A workbench reloaded or removed elsewhere (the Agent editing its own, a tab beside a chat).
    const onUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ projectId: string; agentId: string }>).detail;
      if (detail.projectId === projectId && detail.agentId === agentId) void reread();
    };
    window.addEventListener(WORKBENCH_UPDATED_EVENT, onUpdated);
    return () => {
      asked.current++;
      window.removeEventListener(WORKBENCH_UPDATED_EVENT, onUpdated);
    };
  }, [reread, projectId, agentId]);

  // A server module changed on the Agent's server (an install elsewhere, the administrator's
  // decision): the lists, which say how each module stands there, are read again.
  useOnPluginModulesChanged((server) => {
    if (server === machineId) void reread();
  });

  /**
   * After a change: the lists again, and the Agent list whose counts and update marks moved — a
   * machine's from that machine.
   */
  const changed = useCallback(async () => {
    // A plugin brings MCP servers and takes them away: the Tools part starts from the page's config.
    onConfigChanged?.();
    await load();
    if (!projectId) return;
    if (machineId === null) {
      void reloadAgents().catch(() => undefined);
    } else {
      publishMachineAgentsChanged(machineId);
      void readMachineAgents(projectId, machineId).catch(() => undefined);
    }
  }, [load, onConfigChanged, projectId, machineId, reloadAgents]);

  useEffect(
    () =>
      onPluginsChanged((changedProject) => {
        if (machineId === null && changedProject === projectId) void changed();
      }),
    [changed, machineId, projectId],
  );

  const catalog: AgentPluginGroups | null =
    lists === null
      ? null
      : agentPluginGroups(
          lists.library,
          lists.installed,
          lists.workbenches.workbenches,
          agent?.pluginUpdates ?? [],
          agent?.pluginsAhead ?? [],
        );

  /** Which plugin each part came from, for the rows' marks and their removals' notes. */
  const sources: Sources = (() => {
    if (catalog === null) return NO_SOURCES;
    const skills = new Map<string, PartSource>();
    const hooks = new Map<string, PartSource>();
    const workbenches = new Map<string, PartSource>();
    for (const group of catalog.groups) {
      const source: PartSource = {
        name: group.name,
        title: agentPluginTitle(group, locale),
        plugin: group.plugin ?? { package: group.name },
      };
      for (const skill of group.parts.skills) skills.set(skill.name, source);
      for (const hook of group.parts.hooks) hooks.set(hook.name, source);
      for (const workbench of group.parts.workbenches) workbenches.set(workbench.id, source);
    }
    return { skills, hooks, workbenches };
  })();

  /** The plugin whose detail the address names on the Plugins sub-page. */
  const openName = subPage === "plugins" ? searchParams.get(PLUGIN_PARAM) : null;
  /** Opens a plugin's detail: the Plugins sub-page, with the plugin in the address. */
  const openPlugin = useCallback(
    (name: string) =>
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("tab", "plugins");
          next.set(PLUGIN_PARAM, name);
          return next;
        },
        { replace: true },
      ),
    [setSearchParams],
  );
  const closePlugin = useCallback(
    () =>
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete(PLUGIN_PARAM);
          return next;
        },
        { replace: true },
      ),
    [setSearchParams],
  );
  // An address naming a plugin the page does not list opens nothing, and keeps nothing of it.
  const named = searchParams.get(PLUGIN_PARAM);
  const listed =
    catalog === null || named === null
      ? true
      : [...catalog.groups, ...catalog.available].some((entry) => entry.name === named);
  useEffect(() => {
    if (!listed) closePlugin();
  }, [listed, closePlugin]);

  /** A part's puzzle: the Plugins sub-page, its search cleared, the plugin's row marked. No detail opens. */
  const showPlugin = (name: string) => {
    setOpenPart(null);
    setQuery("");
    markPlugin(name);
    onSubPage("plugins");
  };

  const skillRows = useSkillRows({
    readOnly: system,
    agentId,
    agentName,
    onChanged: changed,
    sourceOf: (name) => sources.skills.get(name),
    onOpenFiles: setOpenPart,
    onShowPlugin: showPlugin,
  });
  const hookRows = useHookRows({
    agentId,
    agentName,
    onChanged: changed,
    sourceOf: (name) => sources.hooks.get(name),
    onOpenFiles: setOpenPart,
    onShowPlugin: showPlugin,
  });
  const allEnabled = lists?.workbenches.enabled;
  const workbenchRows = useWorkbenchRows({
    agentId,
    onChanged: changed,
    onSwitched: (workbench: WorkbenchInfo) =>
      setLists((prev) =>
        prev === null
          ? prev
          : {
              ...prev,
              workbenches: {
                ...prev.workbenches,
                workbenches: prev.workbenches.workbenches.map((w) =>
                  w.id === workbench.id ? workbench : w,
                ),
              },
            },
      ),
    allEnabled,
    canSwitch: isOwner,
    sourceOf: (id) => sources.workbenches.get(id),
    onOpenFiles: setOpenPart,
    onShowPlugin: showPlugin,
  });

  /** The Agent-wide workbench switch: written alone, its answer the whole list. */
  const workbenchesSwitch = useInstantSetting(allEnabled ?? true, async (enabled: boolean) => {
    if (!projectId) return;
    const res = await api.setWorkbenchesEnabled(projectId, agentId, enabled, machineId);
    setLists((prev) => (prev === null ? prev : { ...prev, workbenches: res }));
  });

  if (!projectId) return null;

  const loading = lists === null && failed === null;
  /** A sub-page's Import: the dialog of its kind, once the lists are in. */
  const importButton = (kind: ImportKind, label: string) => (
    <Button variant="outline" disabled={lists === null} onClick={() => setImporting(kind)}>
      <UploadIcon aria-hidden />
      {label}
    </Button>
  );
  const barActions: Record<PluginsSubPage, ReactNode> = {
    plugins: (
      <>
        {/* A line of its own on a phone, so the placeholder is never cut (p4-r1-edge-A016). */}
        <SearchInput
          className="min-w-0 basis-full sm:w-56 sm:basis-auto"
          value={query}
          placeholder={S.plugins.searchPlaceholder}
          aria-label={S.plugins.searchPlaceholder}
          onValueChange={setQuery}
        />
        <Button
          variant="outline"
          onClick={() => {
            // The Plugins page's current Agent is one of this server's; a machine's never is.
            if (machineId === null && !system) setCurrentAgentId(agentId);
            void navigate("/plugins");
          }}
        >
          <ExternalLinkIcon aria-hidden />
          {S.agentPlugins.openMarket}
        </Button>
      </>
    ),
    skills: importButton("skill", S.skills.importSkill),
    hooks: importButton("hook", S.hooks.importHook),
    workbenches: importButton("workbench", S.workbenches.importTitle),
  };

  /** Each kind sub-page: its switch in a card of its own, then its rows, every one of them. */
  const body: Record<PluginsSubPage, () => ReactNode> = {
    plugins: () => (
      <AgentPluginsPage
        key={JSON.stringify([projectId, machineId, agentId])}
        target={{ projectId, agentId, machineId }}
        agentName={agentName}
        machineLabel={machineLabel}
        readOnly={system}
        isOwner={isOwner}
        isAdmin={isAdmin}
        locale={locale}
        library={lists?.library ?? null}
        installed={lists?.installed ?? null}
        catalog={catalog}
        query={query}
        openName={openName}
        marked={markedPlugin}
        onOpen={openPlugin}
        onClose={closePlugin}
        onManage={onSubPage}
        onChanged={changed}
        onReload={() => void load()}
      />
    ),
    skills: () => (
      <>
        {!system && skillsSwitch.toggleCard}
        {!system && skillsSwitch.alertStrip}
        <PartList
          label={S.agentPlugins.subPages.skills}
          loading={loading}
          empty={<ListEmpty icon={BookOpenIcon}>{S.agentPlugins.skillsEmpty}</ListEmpty>}
        >
          {lists?.installed.skills.map(skillRows.row)}
        </PartList>
        {!system && skillsSwitch.promptSection}
      </>
    ),
    hooks: () => (
      <>
        {hooksSwitch.toggleCard}
        <PartList
          label={S.agentPlugins.subPages.hooks}
          loading={loading}
          empty={<ListEmpty icon={FishingHookIcon}>{S.agentPlugins.hooksEmpty}</ListEmpty>}
        >
          {lists?.installed.hooks.map(hookRows.row)}
        </PartList>
      </>
    ),
    workbenches: () =>
      system ? (
        <SystemAgentApps />
      ) : (
        <>
          {/* A server older than the switches says nothing about them, and gets none. */}
          {allEnabled !== undefined && (
            <SettingsCard>
              <SettingsSwitchRow
                label={S.workbenches.enableAll}
                description={S.workbenches.enableAllHint}
                checked={workbenchesSwitch.value}
                disabled={workbenchesSwitch.busy || !isOwner}
                onChange={(next) => void workbenchesSwitch.set(next)}
              />
            </SettingsCard>
          )}
          <PartList
            label={S.agentPlugins.subPages.workbenches}
            loading={loading}
            empty={<ListEmpty icon={AnvilIcon}>{S.agentPlugins.workbenchesEmpty}</ListEmpty>}
          >
            {lists?.workbenches.workbenches.map(workbenchRows.row)}
          </PartList>
        </>
      ),
  };

  const openWorkbench =
    openPart?.kind === "workbench"
      ? lists?.workbenches.workbenches.find((workbench) => workbench.id === openPart.name)
      : undefined;
  return (
    <div className="flex flex-col gap-4">
      {/* The bar (the kit's sub-page-bar block): the switch spans the row on a phone and holds a
          fixed width from sm up, so its labels never move; the sub-page's own controls wrap under
          it on a narrow screen. Wide enough that the longest label ('Workbenches') fits its quarter,
          so the four segments are equal. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          aria-label={S.agentPlugins.subNav}
          value={subPage}
          onValueChange={(next) => {
            if (next !== subPage) onSubPage(next as PluginsSubPage);
          }}
          className={system ? "w-full sm:w-72" : "w-full sm:w-108"}
        >
          {PLUGINS_SUBPAGES.filter((key) => !system || key !== "hooks").map((key) => (
            <SegmentedItem key={key} value={key}>
              {S.agentPlugins.subPages[key]}
            </SegmentedItem>
          ))}
        </Segmented>
        {(!system || subPage === "plugins") && (
          <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
            {barActions[subPage]}
          </div>
        )}
      </div>
      {/* A member sees the owner's switches greyed: why, once, above them. */}
      {!isOwner && !system && (
        <Alert>
          <LockIcon aria-hidden />
          <AlertDescription>{S.agentPlugins.readOnly[subPage]}</AlertDescription>
        </Alert>
      )}

      {lists === null && failed !== null && (
        <ReadFailed
          title={S.readFailed.agentPlugins}
          cause={failed.cause}
          context={{ what: "an Agent's plugins could not be loaded" }}
          onRetry={load}
        />
      )}

      {!(lists === null && failed !== null) && (
        <>
          <div className="flex flex-col gap-6">{body[subPage]()}</div>
          <InsetGroupFootnote>
            {system
              ? subPage === "workbenches"
                ? S.agent.systemAppsDesc
                : S.agent.systemInventoryHint
              : S.agentPlugins.desc[subPage]}
          </InsetGroupFootnote>
        </>
      )}

      {skillRows.modals}
      {hookRows.modals}

      <DialogPresence
        when={
          openPart !== null && lists !== null && (openPart.kind !== "workbench" || openWorkbench)
            ? { openPart, lists, openWorkbench }
            : null
        }
      >
        {({ openPart, lists, openWorkbench }, presence) => (
          <PartFilesDialog
            {...presence}
            projectId={projectId}
            machineId={machineId}
            stateDir={lists.stateDir}
            part={openPart}
            actions={
              openWorkbench ? workbenchRows.detailActions(openWorkbench, openPart.title) : undefined
            }
            onClose={() => setOpenPart(null)}
          />
        )}
      </DialogPresence>

      {workbenchRows.modals}

      <DialogPresence when={importing === "skill"}>
        {(_, presence) => (
          <SkillImportDialog
            {...presence}
            projectId={projectId}
            agentId={agentId}
            onClose={() => setImporting(null)}
            onImported={() => {
              setImporting(null);
              toastSuccess(`${S.skills.importDoneToast}${S.agent.takesEffectSuffix}`);
              void changed();
            }}
          />
        )}
      </DialogPresence>
      <DialogPresence when={importing === "hook"}>
        {(_, presence) => (
          <HookImportDialog
            {...presence}
            projectId={projectId}
            agentId={agentId}
            onClose={() => setImporting(null)}
            onImported={() => {
              setImporting(null);
              toastSuccess(S.hooks.importDoneToast);
              void changed();
            }}
          />
        )}
      </DialogPresence>
      <DialogPresence when={importing === "workbench"}>
        {(_, presence) => (
          <WorkbenchImportDialog
            {...presence}
            projectId={projectId}
            agentId={agentId}
            machineId={machineId}
            onClose={() => setImporting(null)}
            onImported={(workbench) => {
              setImporting(null);
              // Its files are written either way; a load that failed says so instead of a success,
              // and offers its report.
              if (workbench.error === null) toastSuccess(S.workbenches.importDoneToast);
              else
                toastFailure(
                  toldFailure(
                    S.workbenches.importLoadFailedToast(workbench.error),
                    workbenchLoadFailure({
                      workbenchId: workbench.id,
                      machineId,
                      error: workbench.error,
                    }),
                  ),
                );
              void changed();
            }}
          />
        )}
      </DialogPresence>
    </div>
  );
}
