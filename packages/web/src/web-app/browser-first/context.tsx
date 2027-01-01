/**
 * Live state and actions for the opt-in Browser-First shell view.
 *
 * Mounted inside AppShell's nav column while Browser-First is enabled so toggling it never
 * remounts AppShell, PageArea, or AppCenterWindows. On Server, Account, or Project scope changes,
 * stale workbench windows and routes from the prior scope are closed before settling the new scope.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useNavigate } from "react-router";
import type { AgentSummary, WorkbenchInfo } from "@prismshadow/penguin-server/api";
import { WorkbenchImportDialog } from "@prismshadow/penguin-library-agent/web/agents/workbench-import-dialog";
import { useAppCenter } from "@prismshadow/penguin-library-workbench/web/app-center/use-app-center";
import { S } from "../../lib/strings";
import { APP_CENTER_PATH, locatedAppKey } from "../../lib/app-center-path";
import { leaveWindow, windowInFront } from "../../lib/app-window-address";
import { isConversationAgent } from "../../lib/builtin-agents";
import {
  addPageToWorkspace,
  browserFirstScopeId,
  clearBrowserFirstQuery,
  clearWorkbenchWindowUrl,
  createLogicalWorkspace,
  deleteLogicalWorkspace,
  deriveAppCenterWorkspaces,
  loadBrowserFirstScopeState,
  resolveBrowserFirstServerId,
  resolveForegroundSuperAgent,
  saveBrowserFirstScopeState,
  selectLogicalWorkspace,
  setBrowserFirstEnabled,
  tabsForWorkspace,
  togglePageInWorkspace,
  type BrowserFirstScope,
  type BrowserFirstScopeState,
  type LogicalWorkspace,
} from "../../lib/browser-first";
import { usePageWorkspace } from "../../lib/page-workspace-context";
import {
  closeAllApps,
  closeApp,
  takeListedShortcuts,
  useRestoreApp,
  useRunningAppRecords,
  type RunningShortcut,
} from "../../lib/running-apps";
import { localizedText } from "../../lib/skill-use";
import { shortcutOfWorkbench } from "../../lib/workbench-shortcut";
import { useAuth } from "../../state/auth";
import { useLocale } from "../../state/locale";
import { agentDisplayName, useProject } from "../../state/project";

export interface BrowserFirstTab {
  key: string;
  title: string;
  shortcut: RunningShortcut;
  running: boolean;
  active: boolean;
}

export interface BrowserFirstContextValue {
  allTabs: readonly BrowserFirstTab[];
  visibleTabs: readonly BrowserFirstTab[];
  workspaces: readonly LogicalWorkspace[];
  activeWorkspace: LogicalWorkspace | null;
  selectWorkspace: (workspaceId: string | null) => void;
  createWorkspace: (name: string) => void;
  deleteWorkspace: (workspaceId: string) => void;
  toggleTabInWorkspace: (workspaceId: string, pageKey: string) => void;
  conversationAgents: readonly AgentSummary[];
  superAgent: AgentSummary | null;
  selectSuperAgent: (agentId: string) => void;
  loading: boolean;
  loadError: boolean;
  reloadCatalog: () => void;
  openTab: (tab: BrowserFirstTab) => void;
  closeTab: (tab: BrowserFirstTab) => void;
  startNewConversation: () => void;
  openAppCenter: () => void;
  exitBrowserFirst: () => void;
  openImport: (() => void) | null;
}

const BrowserFirstContext = createContext<BrowserFirstContextValue | null>(null);

export function useBrowserFirst(): BrowserFirstContextValue {
  const ctx = useContext(BrowserFirstContext);
  if (ctx === null) {
    throw new Error("useBrowserFirst() called while Browser-First mode is inactive");
  }
  return ctx;
}

export function BrowserFirstHost({
  serverId,
  newChat,
  children,
}: {
  serverId?: string;
  newChat: () => void;
  children: ReactNode;
}) {
  const { user } = useAuth();
  const { currentProject } = useProject();
  const location = useLocation();
  const navigate = useNavigate();
  const workspace = usePageWorkspace();
  const runningRecords = useRunningAppRecords();

  const resolvedServerId = serverId ?? resolveBrowserFirstServerId();
  const accountId = user?.userId ?? null;
  const projectId = currentProject?.projectId ?? null;
  const scope = useMemo<BrowserFirstScope | null>(
    () => (projectId === null ? null : { serverId: resolvedServerId, accountId, projectId }),
    [resolvedServerId, accountId, projectId],
  );
  const scopeKey = browserFirstScopeId(scope) ?? "__none__";

  const [settledScopeKey, setSettledScopeKey] = useState<string | null>(() =>
    scope === null ? null : scopeKey,
  );
  const switchingScope = settledScopeKey !== null && settledScopeKey !== scopeKey;
  const cleanedScopeRef = useRef<string | null>(null);
  const clearedRoute = clearWorkbenchWindowUrl(location);
  const staleWorkspaceAppId = workspace?.current?.id.startsWith("app:")
    ? workspace.current.id
    : null;

  useLayoutEffect(() => {
    if (settledScopeKey === null) {
      if (scope !== null) setSettledScopeKey(scopeKey);
      return;
    }
    if (!switchingScope) {
      cleanedScopeRef.current = null;
      return;
    }
    closeAllApps();
    if (cleanedScopeRef.current !== scopeKey) {
      cleanedScopeRef.current = scopeKey;
      if (clearedRoute !== null) {
        void navigate(clearedRoute, { replace: true });
        return;
      }
      if (staleWorkspaceAppId !== null && workspace !== null) {
        workspace.close(staleWorkspaceAppId);
        return;
      }
    }
    if (clearedRoute !== null || staleWorkspaceAppId !== null || runningRecords.length > 0) return;
    if (workspace !== null) {
      for (const page of workspace.layout.pages) {
        if (page.id.startsWith("app:") && page.id !== workspace.current?.id) {
          workspace.close(page.id);
        }
      }
    }
    setSettledScopeKey(scopeKey);
  }, [
    settledScopeKey,
    scope,
    scopeKey,
    switchingScope,
    clearedRoute,
    staleWorkspaceAppId,
    runningRecords.length,
    navigate,
    workspace,
  ]);

  return (
    <BrowserFirstScopeHost
      key={scopeKey}
      scope={scope}
      scopeSettled={!switchingScope}
      newChat={newChat}
    >
      {children}
    </BrowserFirstScopeHost>
  );
}

function BrowserFirstScopeHost({
  scope,
  scopeSettled,
  newChat,
  children,
}: {
  scope: BrowserFirstScope | null;
  scopeSettled: boolean;
  newChat: () => void;
  children: ReactNode;
}) {
  const { agents } = useProject();
  const projectId = scope?.projectId ?? null;
  const runningRecords = useRunningAppRecords();
  const restoreApp = useRestoreApp();
  const workspace = usePageWorkspace();
  const { locale } = useLocale();
  const location = useLocation();
  const navigate = useNavigate();

  const [installDialogOpen, setInstallDialogOpen] = useState(false);
  const agentIds = agents.map((agent) => agent.agentId).join("\0");
  const { local, layout, error, reload } = useAppCenter(projectId, agentIds, false, false);

  useEffect(() => {
    if (projectId === null || local === null) return;
    takeListedShortcuts(
      projectId,
      new Map(local.map((s) => [locatedAppKey(s.agentId, s.workbenchId), s])),
    );
  }, [projectId, local]);

  const [scopeState, setScopeState] = useState<BrowserFirstScopeState>(() =>
    loadBrowserFirstScopeState(scope),
  );
  const persistedRef = useRef(scopeState);
  useEffect(() => {
    if (persistedRef.current === scopeState) return;
    persistedRef.current = scopeState;
    saveBrowserFirstScopeState(scope, scopeState);
  }, [scope, scopeState]);

  const updateScope = useCallback(
    (updater: (prev: BrowserFirstScopeState) => BrowserFirstScopeState) => {
      if (scope !== null) setScopeState(updater);
    },
    [scope],
  );

  const frontKey = windowInFront(location);
  const currentWsId = workspace?.current?.id;
  const activeKey = !scopeSettled
    ? null
    : (frontKey ?? (currentWsId?.startsWith("app:") ? currentWsId.slice(4) : null));

  const allTabs = useMemo<BrowserFirstTab[]>(() => {
    if (projectId === null) return [];
    const runningByKey = new Map(
      (scopeSettled ? runningRecords : [])
        .filter((r) => r.projectId === projectId)
        .map((r) => [r.key, r] as const),
    );
    const makeTab = (key: string, shortcut: RunningShortcut, running: boolean) => ({
      key,
      title: localizedText(locale, shortcut.title, shortcut.titleZh),
      shortcut,
      running,
      active: activeKey === key,
    });
    const seen = new Set<string>();
    const out: BrowserFirstTab[] = [];
    for (const s of local ?? []) {
      const key = locatedAppKey(s.agentId, s.workbenchId);
      seen.add(key);
      out.push(makeTab(key, s, runningByKey.has(key)));
    }
    for (const r of runningByKey.values()) {
      if (!seen.has(r.key)) out.push(makeTab(r.key, r.shortcut, true));
    }
    return out;
  }, [projectId, scopeSettled, local, runningRecords, locale, activeKey]);

  const workspaces = useMemo<readonly LogicalWorkspace[]>(
    () => [...deriveAppCenterWorkspaces(layout), ...scopeState.workspaces],
    [layout, scopeState.workspaces],
  );
  const activeWorkspace = workspaces.find((ws) => ws.id === scopeState.activeWorkspaceId) ?? null;
  const visibleTabs = useMemo(
    () => tabsForWorkspace(allTabs, activeWorkspace),
    [allTabs, activeWorkspace],
  );

  const conversationAgents = useMemo(() => agents.filter(isConversationAgent), [agents]);
  const preferredHost = activeWorkspace?.hostAgentId ?? scopeState.superAgentId;
  const superAgent = useMemo(
    () => resolveForegroundSuperAgent(conversationAgents, preferredHost),
    [conversationAgents, preferredHost],
  );

  const open = (key: string, shortcut: RunningShortcut) => {
    if (!scopeSettled || shortcut.build === "building") return;
    const page = workspace?.layout.pages.find((p) => p.id === "app:" + key);
    if (page && workspace) workspace.openPage(page);
    else restoreApp(key, shortcut);
  };

  // The Agent settings import owns file reading, conflict confirmation and the archive request.
  // Open from its answer, before the debounced App Center listing catches up.
  const imported = (workbench: WorkbenchInfo) => {
    if (!projectId || !superAgent) return;
    setInstallDialogOpen(false);
    const agentId = superAgent.agentId;
    const key = locatedAppKey(agentId, workbench.id);
    if (activeWorkspace?.source === "local") {
      updateScope((p) => addPageToWorkspace(p, activeWorkspace.id, key));
    } else if (activeWorkspace?.source === "folder") {
      updateScope((p) => selectLogicalWorkspace(p, null, workspaces));
    }
    const agent = { agentId, agentName: agentDisplayName(superAgent) };
    open(key, shortcutOfWorkbench(projectId, agent, workbench, null));
    reload();
  };
  const canImport = scopeSettled && projectId !== null && superAgent !== null;
  const destination =
    activeWorkspace?.source === "local" ? activeWorkspace.name : S.appCenter.allApps;

  const value: BrowserFirstContextValue = {
    allTabs,
    visibleTabs,
    workspaces,
    activeWorkspace,
    selectWorkspace: (id) => updateScope((p) => selectLogicalWorkspace(p, id, workspaces)),
    createWorkspace: (name) => updateScope((p) => createLogicalWorkspace(p, name)),
    deleteWorkspace: (id) => updateScope((p) => deleteLogicalWorkspace(p, id)),
    toggleTabInWorkspace: (wsId, key) => updateScope((p) => togglePageInWorkspace(p, wsId, key)),
    conversationAgents,
    superAgent,
    selectSuperAgent: (agentId) => {
      if (activeWorkspace?.source === "local") {
        updateScope((p) => ({
          ...p,
          workspaces: p.workspaces.map((ws) =>
            ws.id === activeWorkspace.id ? { ...ws, hostAgentId: agentId } : ws,
          ),
        }));
      } else {
        updateScope((p) => (p.superAgentId === agentId ? p : { ...p, superAgentId: agentId }));
      }
    },
    loading: projectId !== null && local === null && !error,
    loadError: !!error && local === null,
    reloadCatalog: reload,
    openTab: (tab) => open(tab.key, tab.shortcut),
    closeTab: (tab) => {
      const openPage = workspace?.layout.pages.find((p) => p.id === `app:${tab.key}`);
      if (openPage !== undefined && workspace !== null) {
        workspace.close(openPage.id);
        return;
      }
      closeApp(tab.key);
      if (tab.active) leaveWindow(navigate, location);
    },
    startNewConversation: () => {
      if (scopeSettled) newChat();
    },
    openAppCenter: () => void navigate(APP_CENTER_PATH),
    openImport: canImport ? () => setInstallDialogOpen(true) : null,
    exitBrowserFirst: () => {
      setInstallDialogOpen(false);
      const cleaned = clearBrowserFirstQuery(location);
      if (cleaned !== null) void navigate(cleaned, { replace: true, state: location.state });
      setBrowserFirstEnabled(false);
    },
  };

  return (
    <BrowserFirstContext.Provider value={value}>
      {children}
      {installDialogOpen && canImport && (
        <WorkbenchImportDialog
          key={JSON.stringify([superAgent.agentId, activeWorkspace?.id])}
          title={[S.workbenches.importTitle, destination, agentDisplayName(superAgent)].join(" · ")}
          projectId={projectId}
          agentId={superAgent.agentId}
          machineId={null}
          onClose={() => setInstallDialogOpen(false)}
          onImported={imported}
        />
      )}
    </BrowserFirstContext.Provider>
  );
}
