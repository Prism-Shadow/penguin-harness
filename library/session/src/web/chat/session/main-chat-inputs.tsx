import {
  Scoped,
  scoped,
  scopedValue,
  useAuth,
  useProject,
  useSessionDeleted,
  useSessionRows,
  useSessionsBase,
  useSessionsStore,
  useTheme,
  type PermissionPick,
} from "@prismshadow/penguin-web/internal";
import { useCompany } from "@prismshadow/penguin-web/internal-hub";
import type { StagedThinkingSwitch } from "@prismshadow/penguin-web/internal-hub";
import { useCallback, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import type {
  CostParts,
  ModelRefDto,
  ModelsResponse,
  SessionProcessInfo,
} from "@prismshadow/penguin-server/api";

import { createFlag } from "../flag-store";
import { createCostStatHold } from "../header-stats";
import type { SwitchContextShape } from "../model-switch";
import { DRAFT_SESSION_ID } from "../draft-sessions";
import type { ListRead } from "../chat-input";
import { lastModels, lastUsage } from "./last-read";

/** What the page begins with: its address, Project and Agent, the lists of conversations and machines, and the state its later parts share. */
export function useMainChatInputs() {
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams<{ sessionId?: string }>();
  const { user } = useAuth();
  const company = useCompany();
  const { currency } = useTheme();
  const { currentProject, currentAgent, setCurrentAgentId, reloadAgents, agents, agentsLoading } =
    useProject();
  const projectId = currentProject?.projectId ?? null;
  const agentId = currentAgent?.agentId ?? null;
  const routeSessionId = params.sessionId ?? null;
  // The list's row of the conversation this page shows, if it holds one: the page is not drawn
  // again for the others.
  const listRows = useSessionRows((rows) => rows.filter((s) => s.sessionId === routeSessionId));
  // Its deletion is followed by itself: the row can have left the list before that is known.
  const routeSessionDeleted = useSessionDeleted(routeSessionId);
  const sessionsStore = useSessionsStore();
  /** The whole list as it is by now, for a step that goes on to another conversation. */
  const allConversations = useCallback(
    () => sessionsStore?.getState().sessions ?? [],
    [sessionsStore],
  );
  const {
    loading: sessionsLoading,
    listFailure,
    machineLabels,
    machinesUnreachable,
    offlineMachineIds,
    disconnectedMachineIds,
    reload: reloadSessions,
    add: addSession,
    remove: removeSession,
    isDeleted: isSessionDeleted,
    replace,
    setStatus,
    setTitle,
  } = useSessionsBase();

  // Cost chip state lives in a mutable per-session hold (header-stats.ts, pure/unit-tested):
  // the fetched session cost + a client-settled live base + the last shown value, advanced once
  // per render by advanceCostStat (which also resets it on session switch). usageAppliedRef
  // marks the session whose usage fetch has applied ("initial fetch done"); usageStamp only
  // forces a repaint when a fetch resolves outside the stream's own version bumps.
  const costHoldRef = useRef(createCostStatHold());
  /** The Session whose history this page has read: from then on its header shows its figures. */
  const historyReadRef = useRef<string | null>(null);
  const usageAppliedRef = useRef<string | null>(null);
  const [, bumpUsageStamp] = useState(0);
  const [credentialGuide, setCredentialGuide] = useState(false);
  /** Whether the details popover is open. A flag: held as state, opening it renders the page. */
  const [infoOpen] = useState(() => createFlag());
  /** The permission picked and still being saved, and the conversation it was picked in. */
  const [permissionPick, setPermissionPick] = useState<{
    sessionId: string;
    pick: PermissionPick;
  } | null>(null);
  const modeSaving = permissionPick !== null;
  /** This server's model configuration for the Project (the page's own while it acts here). */
  // A conversation starts from what the last page read. A draft waits for its own read: it takes
  // its first model from the Project's default, which may have changed since.
  const [localModelsRead, setLocalModels] = useState<Scoped<ModelsResponse> | null>(() => {
    const opensSession = params.sessionId !== undefined && params.sessionId !== DRAFT_SESSION_ID;
    const held = opensSession ? lastModels.get(user?.userId, projectId) : null;
    return held !== null && projectId !== null ? scoped(projectId, held) : null;
  });
  const localModels = scopedValue(localModelsRead, projectId);
  /** The last read of the models failed: none are on their way. */
  const [modelsFailed, setModelsFailed] = useState(false);
  /** While there are no Agents to list: they are being read, or that failed (a Project has some). */
  const agentsRead = useMemo<ListRead | undefined>(
    () =>
      agents.length > 0
        ? undefined
        : {
            state: agentsLoading ? "loading" : "failed",
            again: () => void reloadAgents().catch(() => undefined),
          },
    [agents.length, agentsLoading, reloadAgents],
  );
  // Background processes the conversation started (the details popover list), refreshed by
  // the polling effect below; procBusy marks the rows whose Stop / Remove requests are in
  // flight (every exited row at once while "clear exited" runs).
  const [processes, setProcesses] = useState<SessionProcessInfo[]>([]);
  const [procBusy, setProcBusy] = useState<readonly string[] | null>(null);
  /** A running process whose Stop awaits confirmation: it ends the process and drops its output. */
  const [procToKill, setProcToKill] = useState<SessionProcessInfo | null>(null);
  // Session Token buckets from the last usage fetch (the popover's tokens-line breakdown):
  // server-recorded values — they can trail the live chip mid-run and reconcile on idle. Like the
  // cost, they start from what the last page read.
  const [readBefore] = useState(() => lastUsage.get(user?.userId, params.sessionId ?? null));
  const [usageBuckets, setUsageBuckets] = useState<{
    cacheRead: number;
    cacheWrite: number;
    output: number;
  } | null>(readBefore);
  // The recorded cost's priced parts from the same fetch (the details card's cost "?"). They
  // sum to the recorded cost, not to the live estimate the chip adds on top mid-run, so they
  // can trail it until the idle refresh reconciles the two.
  const [usageCostParts, setUsageCostParts] = useState<CostParts | null>(
    readBefore?.costParts ?? null,
  );
  // A mid-chat thinking-level pick staged behind the confirm dialog (issue #310): some
  // providers key their prompt PREFIX on the thinking level, so switching with history in
  // place invalidates the provider's prefix cache and the next request re-bills the whole
  // history as uncached input. The pick is only applied on an explicit choice; null = no
  // dialog, "ask" = dialog open, "compacting" = the user chose "compact, then switch" and
  // the pick is held until the compaction completes. Logic in thinking-level.ts
  // (needsThinkingSwitchConfirm / thinkingSwitchAfterCompaction).
  const [thinkingSwitch, setThinkingSwitch] = useState<StagedThinkingSwitch | null>(null);
  // A pick in the session toolbar's model picker, waiting on its confirm dialog (null = no
  // dialog). `shape` is what the switch will do to the context — compact it first, switch an
  // empty conversation at once, or continue from a summary already held — so the dialog and
  // the toast promise only that. See onPickSessionModel / confirmModelSwitch.
  const [modelSwitchAsk, setModelSwitchAsk] = useState<{
    to: ModelRefDto;
    shape: SwitchContextShape;
    /** Chosen on the card of a failed request: its message goes to the model at once. */
    resend?: boolean;
  } | null>(null);
  // The dialog stays open (its buttons busy) until the switch request answers, so a double
  // click cannot post the switch twice.
  const [modelSwitchPosting, setModelSwitchPosting] = useState(false);
  return {
    navigate,
    location,
    params,
    user,
    company,
    currency,
    currentProject,
    currentAgent,
    setCurrentAgentId,
    reloadAgents,
    agents,
    agentsRead,
    projectId,
    agentId,
    routeSessionId,
    listRows,
    allConversations,
    sessionsLoading,
    listFailure,
    machineLabels,
    machinesUnreachable,
    offlineMachineIds,
    disconnectedMachineIds,
    reloadSessions,
    addSession,
    removeSession,
    isSessionDeleted,
    routeSessionDeleted,
    replace,
    setStatus,
    setTitle,
    costHoldRef,
    historyReadRef,
    usageAppliedRef,
    bumpUsageStamp,
    credentialGuide,
    setCredentialGuide,
    infoOpen,
    modeSaving,
    permissionPick,
    setPermissionPick,
    models: localModels,
    setModels: setLocalModels,
    modelsFailed,
    setModelsFailed,
    processes,
    setProcesses,
    procBusy,
    setProcBusy,
    procToKill,
    setProcToKill,
    usageBuckets,
    setUsageBuckets,
    usageCostParts,
    setUsageCostParts,
    thinkingSwitch,
    setThinkingSwitch,
    modelSwitchAsk,
    setModelSwitchAsk,
    modelSwitchPosting,
    setModelSwitchPosting,
  };
}
