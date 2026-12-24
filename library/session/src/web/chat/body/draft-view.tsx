/**
 * Draft view (/chat/new): the pre-persistence form of a new
 * conversation, before any Session exists. The page around the input card is the start
 * dashboard (start-dashboard.tsx: the brand above the card, examples and shortcuts
 * below it); this module keeps the draft itself. Before sending,
 * this is where Agent / Workspace / approval mode / Model are all
 * chosen in one place, the row under the message box: the Agent dialog, Workspace directory
 * selection (the menu browses server-side directories, and the current path can be edited
 * directly), the machine, the permission and the model. The Session is only
 * created when **the first message is sent**; once created, Agent / Workspace /
 * Model are locked in via meta, and only approval mode remains editable (in the
 * session-mode input area).
 *
 * Draft auto-cache (storage and validation in draft-cache.ts; keys are isolated by
 * "user × Project", #68): the four selections are saved as soon as they change;
 * body text is keystroke-frequent and deferred/coalesced (if there's an unsaved
 * change before unmount, one final write is flushed) — closing and returning to
 * the page resumes where you left off; on successful send the cache clears, except
 * the model selection, which carries over as the next conversation's default
 * (switch-becomes-default, mirroring the thinking level persisting on the Agent).
 * The one thing that does not resume is a prompt a "Create with AI" surface composed
 * (`aiPrefill`, draft-cache.ts): nobody typed it, so leaving this page without editing
 * or sending it clears the slot exactly as a send would (see dropAiPrefill).
 * Every "New chat" entry point first rewrites the slot to the model carry-over and staged
 * skills, releasing whatever else an earlier visit left in the cache (prepareNewChatDraft,
 * new-chat.ts), then names in route state only what it is about: an Agent group's "+" or
 * an Agent card names its Agent, a Workspace group's "+" its path ("" = temporary
 * workspace), and the plain "New chat" names nothing. A direct visit or refresh keeps the
 * cache. Precedence per field: route state > draft cache > the Project's new-chat defaults
 * ([default_chat]) > built-in fallback (for the Agent: default_agent, then the first —
 * newChatAgentId); the model default already flows through models.defaultModel.
 *
 * Saving the Project's new-chat defaults resets the seeded selections so new chats pick
 * the change up: the project-settings dialog strips the cached pins (next visits reseed
 * from the fresh defaults) and dispatches a same-tab chat-defaults-changed event that a
 * MOUNTED draft answers by resetting Agent / Workspace / approval mode / Model in
 * component state (see onDefaultsChanged) — typed-but-unsent text and staged skills
 * always survive.
 */
import {
  BoxDraft,
  watchDraft,
  S,
  UNCONFINED,
  api,
  apiErrorText,
  cachedMachineAgents,
  draftSandboxAfter,
  draftUploads,
  failureNode,
  isConversationAgent,
  machineLink,
  onPluginConfigSaved,
  passOnDraftUploads,
  randomHex,
  rememberMachineAgents,
  rememberSessionMachine,
  remoteAgentsEmpty,
  requestDefaultModels,
  toastApiError,
  useAuth,
  useMachines,
  usePageWorkspace,
  useProject,
  useSessionsBase,
} from "@prismshadow/penguin-web/internal";
import {
  AgentSelect,
  WorkspaceSelect,
  defaultChatModel,
  effectiveThinkingLevel,
  sameModelRef,
} from "@prismshadow/penguin-web/internal-hub";
import type {
  DraftChange,
  MachineLink,
  OutsideWords,
  PermissionPick,
  ShowText,
} from "@prismshadow/penguin-web/internal";

import { handOverSession } from "../session-handover";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useLocation, useNavigate } from "react-router";
import { Alert, AlertAction, AlertDescription, Button } from "@prismshadow/penguin-kit";
import { FolderIcon, TriangleAlertIcon } from "lucide-react";
import type {
  AgentSummary,
  ApprovalMode,
  ModelRefDto,
  ModelsResponse,
  SessionCreateRequest,
  SessionSandbox,
} from "@prismshadow/penguin-server/api";
import type { AgentModelConfigDto } from "@prismshadow/penguin-library-agent/types";
import type { TaskInputPart } from "@prismshadow/penguin-library-plugin/types";

import { ChatInput } from "../chat-input";
import type { ComposerControl, ListRead } from "../chat-input";
import { goalPluginGate } from "../goal-plugin-gate";
import {
  promptHooksField,
  saveSessionPromptModes,
  useModesOn,
  usePromptModes,
  type ComposerSwitches,
} from "../prompt-modes";
import { discardUnstartedSession, sessionKey } from "../unstarted-session";
import { APPROVAL_MODES } from "../approval-mode";

import { adoptDockScope, currentDockScope, setDockConversation } from "../../dock";
import { StartDashboard } from "../start-dashboard";
import {
  clearDraft,
  draftKey,
  loadDraft,
  saveDraft,
  storedDraft,
  type DraftCache,
  type DraftGoal,
} from "../draft-cache";

import {
  DRAFT_FLUSH_EVENT,
  draftSessionsKey,
  getDraftSession,
  saveDraftSession,
} from "../draft-sessions";
import {
  CHAT_DEFAULTS_CHANGED_EVENT,
  chatDefaultsChangedDetail,
  type ChatDefaultsChangedDetail,
} from "../chat-defaults-event";
import { newChatAgentId } from "../new-chat";
import {
  lastSeenDefaults,
  requestedPermission,
  shownPermission,
  useTargetDefaults,
  type DraftPermission,
} from "../draft-permission";
import {
  answerLost,
  followSend,
  isUnderWay,
  landedAt,
  latestMark,
  markAfterEdit,
  messageKey,
  notePosted,
  passOn,
  postedText,
  sendingMark,
  sendUnderWay,
  sentBody,
  takeSentFromDraft,
  whereArrived,
  whereUnsent,
  type SentDraft,
} from "../sent-draft";
import { composed } from "../type-ahead";
import { ensureSessionUiSnapshot } from "../session-ui-state";
import { useAgentSkills } from "../use-agent-skills";
import { useSendWait } from "../use-send-wait";

import { onPageLeave } from "../on-page-leave";
import { DetailTip } from "./detail-tip";
import { MachineFact } from "./machine-fact";
import { toastAttention, toastError, withdrawToast } from "@prismshadow/penguin-ui";

/** Coalescing window for writing body text to the cache: keystrokes are frequent, so a short batch accumulates before persisting (option changes are still written immediately). */
const DRAFT_SAVE_DEBOUNCE_MS = 300;

/**
 * "Applied" markers for the route-state overrides (one slot per field, holding the last
 * consumed location.key). React Router persists location.state AND location.key in
 * history.state, which survives a full page reload, while a ref resets with the JS
 * context — with a ref alone, a reload would re-apply the override and clobber whatever
 * the user changed since (restored from the draft cache). sessionStorage is per-tab
 * exactly like history.state, so the marker follows the history entry; on storage
 * failure (private mode) both helpers degrade to "not consumed", and the in-component
 * ref still provides the previous apply-once-per-mount behavior.
 */
type RouteStateField = "agentId" | "workspace";
function loadAppliedRouteKey(field: RouteStateField): string | null {
  try {
    return sessionStorage.getItem(`penguin.chatRouteApplied.${field}`);
  } catch {
    return null;
  }
}
function saveAppliedRouteKey(field: RouteStateField, key: string): void {
  try {
    sessionStorage.setItem(`penguin.chatRouteApplied.${field}`, key);
  } catch {
    /* best-effort: the dedup marker falls back to the per-mount ref */
  }
}

export function DraftView({
  projectId,
  models,
  onModelsNeeded,
  modelsRead,
  draftId,
  composerRef: pageComposerRef,
  ownsDocks,
  onWorkspaceChange,
  onAgentChange,
}: {
  projectId: string;
  /**
   * The model config of the server the draft's workspace is on (ChatPage reads it: this server's,
   * or the machine's): candidate list and default model. A Session created on a machine can only
   * name a model that machine has.
   */
  models: ModelsResponse | null;
  /** A message waits for the models while there are none: the page asks for them again. */
  onModelsNeeded?: () => void;
  /** While `models` is null: whether they are on their way. */
  modelsRead?: ListRead | undefined;
  /** Parked draft conversation id (`/chat/draft-…` — see draft-sessions.ts); absent = the ordinary active draft (`/chat/new`). */
  draftId?: string;
  /**
   * The page's handle on the composer, so what the dock's panels hand the conversation (the
   * Files panel's references) reaches this draft's composer as it reaches a live Session's.
   */
  composerRef?: RefObject<ComposerControl | null>;
  /** Whether the docks on screen are this draft's (main-chat-routing.tsx). */
  ownsDocks: boolean;
  /** The Workspace picked here ("" = a temporary one) and its machine, for the Files panel. */
  onWorkspaceChange?: (path: string, machineId: string | null) => void;
  /** The resolved draft owner, including the machine whose Agent list was used. */
  onAgentChange?: (agentId: string | null, machineId: string | null) => void;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    agents: localAgents,
    agentsLoading: localAgentsLoading,
    reloadAgents: reloadLocalAgents,
    setCurrentAgentId,
    currentProject,
  } = useProject();
  /**
   * Agents on the machine the workspace is on. They are per-server: a Session created on
   * another machine can only name an Agent that exists THERE, so offering this machine's
   * list would offer choices that cannot be made. Empty while loading, which the validation
   * below already treats as "not ready" rather than "none".
   */
  const [remoteAgents, setRemoteAgents] = useState<AgentSummary[]>([]);
  /** Why a connected machine's list may be empty: still asking, or its answer was a failure. */
  const [remoteAgentsFailure, setRemoteAgentsFailure] = useState<ReactNode>(null);
  /** Counts the times a waiting message asked for that list again. */
  const [remoteAgentsAsked, setRemoteAgentsAsked] = useState(0);
  const { add, remove, machineLabels } = useSessionsBase();
  // The draft key includes a user dimension (#68 cross-account leakage). RequireAuth
  // guarantees the user is logged in here; on the off chance there's no user (the
  // type allows null), it's better to disable caching entirely than to read/write a
  // key that isn't account-scoped.
  const userId = useAuth().user?.userId ?? null;

  // The cache is read only once, on mount: the component remounts keyed by Project (and
  // by parked-draft id), so switching Projects or parked drafts automatically switches to
  // the corresponding content; switching accounts always goes through logout (clearing
  // the user unmounts the whole route tree), so logging back in is likewise a fresh
  // mount. A parked draft reads its own entry instead of the active slot.
  const [uploads] = useState(() => (userId ? draftUploads(userId, projectId, draftId) : undefined));
  const [parkedMissing] = useState(
    () =>
      draftId !== undefined && (!userId || getDraftSession(userId, projectId, draftId) === null),
  );
  const [cached] = useState<DraftCache>(() => {
    if (!userId) return {};
    if (draftId !== undefined) return getDraftSession(userId, projectId, draftId)?.draft ?? {};
    return loadDraft(draftKey(userId, projectId));
  });

  const [firstId] = useState(() => cached.id ?? randomHex(16));
  // The draft as it is stored, which another device or window may write as well. A parked draft
  // writes back into its own list entry; the active draft into its slot.
  const goneRef = useRef(false);
  const [box] = useState(() => {
    if (!userId) return null;
    const key = draftKey(userId, projectId);
    return new BoxDraft<DraftCache>(
      draftId === undefined
        ? { read: () => storedDraft(key), write: (draft) => saveDraft(key, draft) }
        : {
            read: () => {
              const entry = getDraftSession(userId, projectId, draftId);
              return entry && JSON.stringify(entry.draft);
            },
            write: (draft, anew) => {
              // Sent or deleted elsewhere: what is typed on here, now or later, lists it again.
              if (anew) goneRef.current = true;
              saveDraftSession(userId, projectId, draftId, draft, undefined, {
                anew: goneRef.current,
              });
              if (getDraftSession(userId, projectId, draftId) !== null) goneRef.current = false;
            },
          },
      { ...cached, id: firstId },
    );
  });
  const showRef = useRef<ShowText | null>(null);

  // A parked id that no longer exists (deleted in the sidebar, stale bookmark): fall
  // back to the plain new-chat draft instead of editing into a void.
  useEffect(() => {
    if (parkedMissing) navigate("/chat/new", { replace: true });
  }, [parkedMissing, navigate]);

  // Null until something names an Agent: the cache here, otherwise the resolution effect below
  // once the Agent list and the Project's defaults are in — never a stand-in it would swap out.
  const [agentId, setAgentId] = useState<string | null>(cached.agentId ?? null);
  const [workspace, setWorkspace] = useState(cached.workspace ?? "");
  /**
   * Whether `workspace` is one that something chose: an earlier visit, the route, the person, or
   * the Project's defaults once they are in, which may well say a temporary one (""). Until then
   * its "" only stands for "not known": it is neither saved nor sent.
   */
  const [workspaceKnown, setWorkspaceKnown] = useState(cached.workspace !== undefined);
  /**
   * The machine that workspace is on (null = this one). Carried beside the path because a
   * path alone does not identify a directory: `/srv/app` exists on many machines and means
   * a different one on each. So a cached machine is only taken with a cached path: one left
   * without it (a draft an earlier version stripped of its path alone) is not a Workspace.
   */
  const [workspaceMachine, setWorkspaceMachine] = useState<string | null>(
    cached.workspace === undefined ? null : (cached.machineId ?? null),
  );
  /** The Agents actually offerable for this draft: the target machine's, or this one's — never the system Agent, which holds no conversation. */
  const agents = useMemo(
    () => (workspaceMachine === null ? localAgents : remoteAgents).filter(isConversationAgent),
    [workspaceMachine, localAgents, remoteAgents],
  );
  /**
   * The workspace's machine as the Machines page sees it — connected, coming back, stopped —
   * from the one live account of the machines, so this composer and that page never disagree:
   * the Agents are asked for when the machine is connected, and asked again the moment it is.
   */
  const machines = useMachines();
  const remoteLink: MachineLink | null =
    workspaceMachine === null
      ? null
      : machineLink(machines.state, machines.settled, workspaceMachine);
  // The draft's docks belong to no Session yet, so they offer no terminal; the Workspace
  // chosen here is still theirs (the Files panel, the sidebar's "browse files"). "" is the
  // temporary Workspace, whose directory the server only creates with the Session.
  useEffect(() => {
    if (!ownsDocks) return;
    setDockConversation({
      sessionId: null,
      workspace: workspace || null,
      machineId: workspaceMachine,
    });
    onWorkspaceChange?.(workspace, workspaceMachine);
  }, [ownsDocks, workspace, workspaceMachine, onWorkspaceChange]);
  /**
   * The approval mode the person picked, here or in an earlier visit; null while nobody has, and
   * the Project's pin or the target server's default preset decides (draft-permission.ts).
   */
  const [approvalPick, setApprovalPick] = useState<ApprovalMode | null>(
    cached.approvalMode ?? null,
  );
  // Only what the person picked: the rest follows the target server's sandbox settings, which
  // its chat-defaults response carries, so the button shows what the Session would start with.
  // A preset picked from one server's menu is kept when the Workspace moves to another: it is a
  // file mode and a network level, which the server creating the Session checks and refuses
  // when it cannot hold them, where dropping it would start the Session on that server's
  // default instead of what the person asked for.
  const [sandboxPick, setSandboxPick] = useState<Partial<SessionSandbox>>(cached.sandbox ?? {});
  const [modelRef, setModelRef] = useState<ModelRefDto | null>(cached.modelRef ?? null);
  const [promptHooks, setPromptHooks] = useState<string[]>(cached.promptHooks ?? []);
  const textRef = useRef(cached.text ?? "");
  // A restored prompt can match an example. Typing only clears that match once.
  const [exampleText, setExampleText] = useState<string | null>(cached.text ?? null);
  const requestedExample = useRef<string | null>(null);
  /**
   * The text came from a "Create with AI" surface rather than a keyboard (`aiPrefill`,
   * draft-cache.ts): it seeded this draft and dies with it. The mark rides in the cache so a
   * reload restores the same prefilled draft, and it is dropped by the first edit — from then on
   * the text is the user's and is cached, parked and kept exactly like any other draft.
   */
  const aiPrefillRef = useRef(cached.aiPrefill === true);
  /**
   * Selected skills (prefilled by "quick invoke" from the Skills page + checked in
   * the input area): passed to ChatInput as the initial selection via initialSkills
   * on mount, then written back through onSkillsChange and persisted immediately
   * (discrete clicks) — survives a refresh; cleared along with the whole draft on
   * successful send, kept on failure so it can be resent.
   */
  const skillsRef = useRef<string[]>(cached.skills ?? []);
  const ownComposerRef = useRef<ComposerControl | null>(null);
  const composerRef = pageComposerRef ?? ownComposerRef;
  /** Goal mode with its budget, kept like the Skills. */
  const goalRef = useRef(cached.goal);
  /** The message on its way out of this draft: written with it until it is answered. */
  const markRef = useRef(cached.sending ?? null);
  /** Names this draft until it is sent, in every window that shows it (DraftCache.id). */
  const idRef = useRef(firstId);

  // —— Project new-chat defaults ([default_chat]) ——
  // Read on every mount. They prefill the seams below with the precedence
  // route location.state > mount-time draft cache > project default > built-in fallback;
  // null = not known, whether still on its way or unreadable, which is never "no defaults":
  // the thinking picker below stays disabled and a message waits (`ready`).
  // This server's block, the one every machine is synced from; a draft on a machine takes its
  // models, its Agent's thinking level and its permission defaults from that machine
  // (`models`, getAgentConfig, `there`).
  const {
    defaults: here,
    reload: reloadHere,
    adopt: adoptHere,
  } = useTargetDefaults(projectId, null, true);
  const chatDefaults = here.last;
  // The permission defaults come from the server the Session will run on, this one included:
  // its Sandbox switch, presets and default preset are its own (draft-permission.ts).
  const { defaults: there, reload: reloadThere } = useTargetDefaults(
    projectId,
    workspaceMachine,
    workspaceMachine !== null && remoteLink === "connected",
  );
  const target = workspaceMachine === null ? here : there;
  const reloadTarget = workspaceMachine === null ? reloadHere : reloadThere;

  /**
   * Fields the user already touched this mount: the project defaults arrive async (after
   * mount), and an explicit pick made in the meantime must never be clobbered by them.
   * The mount-time cache (`cached`) covers everything picked in PREVIOUS visits; these
   * refs cover the window between mount and the defaults resolving. The Agent needs no flag:
   * the resolution below never replaces a valid selection, and the approval mode needs none
   * either: nothing seeds it (approvalPick).
   */
  const touchedRef = useRef({ workspace: false });

  // Unified resolution of the Agent selection (a single effect, single writer):
  // explicit route state > current valid value (from cache / panel selection) > the
  // new-chat default Agent (newChatAgentId: the Project's `[default_chat].agent_id`, then
  // default_agent, then the first one), which waits for the Project's defaults to resolve.
  // Explicit intent (an Agent group's "+", an Agent card) is applied only once per
  // location.key — clicking "+" again for the same Agent gets a new key and re-aligns, while
  // the user's subsequent reselection in the panel won't keep getting overridden. Merging
  // this into one effect is essential: splitting it into an "apply state" effect and a
  // "fallback on invalid value" effect would let the former write B in one render while the
  // latter, still judging by the stale closure's invalid value, writes the default Agent and
  // clobbers B.
  const handoff = location.state as {
    projectId?: string;
    agentId?: string;
    workspace?: string;
    machineId?: string;
  } | null;
  // An inaccessible or switched-away Project cannot supply another draft's Agent or Workspace.
  const routeState = handoff?.projectId && handoff.projectId !== projectId ? null : handoff;
  const stateAgentId = routeState?.agentId;
  // Read here rather than beside their own effect below: the Agent resolution waits on them
  // (see `routeMachineSettled`), and a dependency array is evaluated during the render that
  // declares it.
  const stateWorkspace = routeState?.workspace;
  const stateMachineId = routeState?.machineId;
  const appliedStateKey = useRef<string | null>(null);
  useEffect(() => {
    if (agents.length === 0) return; // list not ready yet, nothing to validate against — wait for the next pass
    const valid = (id: string | null | undefined): id is string =>
      !!id && agents.some((a) => a.agentId === id);
    // The route may name an Agent that only exists on the machine it names alongside it (the
    // Agents page offers a new chat on a machine's own Agent). That machine is applied by the
    // Workspace effect below, one render later, and its Agents are fetched after that — so
    // this pass would validate the id against THIS server's list, reject it, and spend the
    // one-shot key on the fallback Agent, which is then what the Session is created with.
    // Nothing is decided until the list being validated against is the one the route asked
    // for. A machine named without a path is never applied at all (the machine travels with
    // the path), so it cannot hold this up.
    const routeMachineSettled =
      stateMachineId === undefined ||
      stateWorkspace === undefined ||
      workspaceMachine === stateMachineId;
    if (
      stateAgentId &&
      appliedStateKey.current !== location.key &&
      loadAppliedRouteKey("agentId") !== location.key
    ) {
      if (!routeMachineSettled) return;
      appliedStateKey.current = location.key;
      saveAppliedRouteKey("agentId", location.key);
      if (valid(stateAgentId)) {
        setAgentId(stateAgentId);
        return;
      }
    }
    if (valid(agentId)) return;
    // Nothing names a valid Agent (no route override, no cached or picked one, or the one
    // there was is gone): the new-chat default, once the Project's defaults are known.
    if (chatDefaults === null) return;
    setAgentId(newChatAgentId(agents, chatDefaults));
  }, [
    agents,
    agentId,
    location.key,
    stateAgentId,
    stateMachineId,
    stateWorkspace,
    workspaceMachine,
    chatDefaults,
  ]);

  // Explicit Workspace from route state (the workspace-mode group header "+"): applied once per
  // location.key, same convention as the Agent above, overriding the cached selection ("" pre-fills
  // the temporary workspace). Unlike the Agent there's no list to validate against, so this is a
  // separate effect that never has to wait for a load.
  const appliedWorkspaceKey = useRef<string | null>(null);
  useEffect(() => {
    if (
      stateWorkspace === undefined ||
      appliedWorkspaceKey.current === location.key ||
      loadAppliedRouteKey("workspace") === location.key
    ) {
      return;
    }
    appliedWorkspaceKey.current = location.key;
    saveAppliedRouteKey("workspace", location.key);
    setWorkspace(stateWorkspace);
    // Set together with the path, and to null when the route names none: a machine left over
    // from a cached draft would send this Session to a machine the chosen path is not on.
    setWorkspaceMachine(stateMachineId ?? null);
    setWorkspaceKnown(true);
  }, [location.key, stateWorkspace, stateMachineId]);

  // The Project's default Workspace: the same apply-once discipline as the route-state effects
  // above, deferred until the defaults resolve. It is only seeded when nothing with higher
  // precedence claims it — no route override, no mount-time cached value (a cached ""
  // workspace counts: it is an explicit temporary workspace), and no user edit since mount.
  // Model is deliberately not here (models.defaultModel already flows through its own fallback
  // effect below — the single-sourced default), nor is the approval mode, which is never seeded
  // (approvalPick).
  const appliedProjectDefaults = useRef(false);
  useEffect(() => {
    if (chatDefaults === null || appliedProjectDefaults.current) return;
    appliedProjectDefaults.current = true;
    if (
      chatDefaults.workspace !== undefined &&
      stateWorkspace === undefined &&
      cached.workspace === undefined &&
      !touchedRef.current.workspace
    ) {
      setWorkspace(chatDefaults.workspace);
    }
    setWorkspaceKnown(true);
  }, [chatDefaults, stateWorkspace, cached.workspace]);
  const shown = shownPermission(
    { approvalMode: approvalPick, sandbox: sandboxPick },
    target,
    chatDefaults,
  );
  const shownMode = shown?.approvalMode ?? null;

  const chatModels = useMemo(
    () => models?.models.filter((m) => m.chatEligible !== false) ?? [],
    [models],
  );
  const modelInfo = chatModels.find((m) => sameModelRef(m, modelRef));
  // A cached choice or an older Project default can name a model intended only for tools.
  useEffect(() => {
    if (!models || modelInfo) return;
    const next = defaultChatModel(models.models, models.defaultModel);
    setModelRef(next ? { provider: next.provider, modelId: next.modelId } : null);
  }, [models, modelRef, modelInfo]);

  /**
   * Live reseed: the project-settings dialog saved new defaults in THIS tab while the
   * draft is mounted. The dialog already stripped the cached pins, but this component's
   * state still holds the old selections and persistNow would silently write them right
   * back over the stripped cache — so the seeded fields are reset here to exactly what a
   * fresh /chat/new mount would now produce (with the cache stripped, the seeding
   * precedence collapses to: fresh project default > built-in fallback); the persist
   * effect then pins the NEW values. Typed text and staged skills are user content and
   * stay untouched; route-state overrides and in-mount picks are superseded — the save is
   * the later explicit intent, and the next fresh mount would drop them anyway. Values
   * come from the event payload (server-confirmed by the dialog's PUTs), not a refetch.
   * The mount-time seeding effects re-run when chatDefaults changes but cannot fight
   * this: their apply-once refs are already consumed, and where they are not, they
   * re-apply the same fresh values.
   */
  const onDefaultsChanged = useCallback(
    (detail: ChatDefaultsChangedDetail) => {
      if (detail.defaults) {
        const d = detail.defaults;
        // The new pin, or this server's default preset, decides from here, as on a fresh mount.
        adoptHere(d);
        setApprovalPick(null);
        touchedRef.current = { workspace: false };
        setWorkspace(d.workspace ?? "");
        setWorkspaceKnown(true);
        // The default Workspace is on this server, as on a fresh mount, whose cache no longer
        // holds a machine either.
        setWorkspaceMachine(null);
        // The Agent a fresh mount would now start on (the new block's default while it names
        // an Agent, then default_agent, then the first).
        setAgentId(newChatAgentId(agents, d));
      }
      // New default model: adopt it directly (the event carries the authoritative pair).
      // Setting null and leaning on the fallback effect would race ChatPage's models
      // refetch and re-pin the STALE default from the old models prop.
      if (detail.defaultModel !== undefined) setModelRef(detail.defaultModel);
    },
    [agents, adoptHere],
  );
  /** Latest-closure mirror for the window listener (same convention as persistRef). */
  const onDefaultsChangedRef = useRef(onDefaultsChanged);
  onDefaultsChangedRef.current = onDefaultsChanged;
  // The Sandbox card was saved (from the composer's More…, say): the permission menu reads the
  // target server's sandbox view again, and an approval mode nobody picked follows its new
  // default preset.
  useEffect(() => onPluginConfigSaved("sandbox", reloadTarget), [reloadTarget]);
  useEffect(() => {
    const onEvent = (e: Event) => {
      const detail = chatDefaultsChangedDetail(e, projectId);
      if (detail) onDefaultsChangedRef.current(detail);
    };
    window.addEventListener(CHAT_DEFAULTS_CHANGED_EVENT, onEvent);
    return () => window.removeEventListener(CHAT_DEFAULTS_CHANGED_EVENT, onEvent);
  }, [projectId]);

  // —— Conversation-time thinking level (backed by the Agent settings) ——
  // The picker DISPLAYS the effective level, resolved by the same chain core applies when
  // the Session is created (core agent.ts `configuredThinkingLevel`): the Agent's explicit
  // `model.thinking_level` > the Project's `default_chat.thinking_level` > the unset level
  // (see effectiveThinkingLevel), which core pins on the Session it creates. `agentThinkingLevel` keeps the raw agent value
  // ("" = no explicit override); the derived value below waits for BOTH fetches. Picking a
  // level immediately persists it via the agent-config API (the PUT carries only that key —
  // the server merges per-key into the YAML, so nothing else is clobbered): the session
  // created on first send reads systemConfig fresh, so it runs with the picked level, which
  // also becomes the Agent's new default — the project default is only a fallback and is
  // never written from here. Refetched whenever the draft's Agent changes; while loading
  // (or after a failed fetch) the picker stays disabled (null). The Agent is the one on the
  // workspace's machine, so its settings are read and written over there.
  const [agentThinkingLevel, setAgentThinkingLevel] = useState<string | null>(null);
  const [agentConfigFailed, setAgentConfigFailed] = useState(false);
  /**
   * The draft's Agent once the list on offer carries it. Nothing is asked about an id the cache
   * or the route named until then: a cached id may be one this Project does not have (deleted
   * since, or written while another Project's Agents were on screen), and the request would only
   * come back "This agent no longer exists."
   */
  const selectedAgent = agents.find((a) => a.agentId === agentId) ?? null;
  const resolvedAgentId = selectedAgent?.agentId ?? null;
  // Until the Project's defaults are in, the chips show what the last ones make of this draft, and
  // don't change their width once they are.
  const expected = chatDefaults ?? lastSeenDefaults(projectId);
  const shownAgent =
    selectedAgent ??
    (expected && agentId === null && !stateAgentId
      ? (agents.find((a) => a.agentId === newChatAgentId(agents, expected)) ?? null)
      : null);
  const shownWorkspace =
    workspaceKnown || stateWorkspace !== undefined ? workspace : (expected?.workspace ?? "");
  // The composer's switches the draft's Agent offers, and the ones on (prompt-modes.ts).
  const promptModes = usePromptModes(projectId, resolvedAgentId, workspaceMachine);
  const modesTurnedOn = useModesOn(promptHooks, promptModes);
  const switches = useMemo<ComposerSwitches>(
    () => ({
      modes: promptModes.modes,
      on: modesTurnedOn,
      onChange: setPromptHooks,
      offers: promptModes.offers,
      install: promptModes.install,
    }),
    [promptModes, modesTurnedOn],
  );
  useEffect(() => {
    setAgentThinkingLevel(null);
    setAgentConfigFailed(false);
    if (!resolvedAgentId) return;
    let cancelled = false;
    api
      .getAgentConfig(projectId, resolvedAgentId, workspaceMachine)
      .then((res) => {
        if (!cancelled) setAgentThinkingLevel(res.config.model?.thinkingLevel ?? "");
      })
      .catch(() => {
        if (!cancelled) setAgentConfigFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, resolvedAgentId, workspaceMachine]);
  const thinkingLevel =
    agentThinkingLevel === null || chatDefaults === null
      ? null
      : effectiveThinkingLevel(agentThinkingLevel, chatDefaults.thinkingLevel);
  /** Live mirror for the rollback value (a stale closure would roll back to an outdated level). */
  const thinkingRef = useRef<string | null>(null);
  thinkingRef.current = agentThinkingLevel;
  const onChangeThinkingLevel = useCallback(
    (level: string) => {
      // "" (no override) is not persistable through the config API — the picker disables that row.
      if (!agentId || !level) return;
      const rollback = thinkingRef.current;
      setAgentThinkingLevel(level); // Optimistic: the derived display follows immediately.
      api
        .putAgentConfig(
          projectId,
          agentId,
          {
            config: { model: { thinkingLevel: level as AgentModelConfigDto["thinkingLevel"] } },
          },
          workspaceMachine,
        )
        .catch((e: unknown) => {
          setAgentThinkingLevel(rollback);
          toastApiError(e);
        });
    },
    [projectId, agentId, workspaceMachine],
  );

  // Skills installed on the selected Agent, on the picked folder's machine (candidates for the
  // input area's skills dropdown). `skillsLoaded` gates the example task, so its `[use_skills]`
  // pinning does not depend on network timing.
  const {
    skills: agentSkills,
    loaded: skillsLoaded,
    answer: skillsAnswer,
  } = useAgentSkills(projectId, resolvedAgentId, workspaceMachine);

  // —— Auto-cache ——
  // Options (Agent / Workspace / approval mode / Model) are discrete clicks: written
  // immediately on change; body text is keystroke-frequent: debounced trailing write,
  // with a final flush on unmount if there's an unsaved change.
  const saveTimer = useRef<number | null>(null);
  const cancelPendingSave = useCallback(() => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
  }, []);

  const store = useCallback(
    (gone: DraftChange["gone"], replaced?: string | null) => {
      cancelPendingSave();
      if (box === null) return;
      const data: DraftCache = { id: idRef.current, text: textRef.current };
      // Not known yet, it is not written either: the next visit would take the "" for a choice.
      if (workspaceKnown) data.workspace = workspace;
      // Only a pick is kept: a default written here would come back as a choice next visit.
      if (approvalPick !== null) data.approvalMode = approvalPick;
      if (Object.keys(sandboxPick).length > 0) data.sandbox = sandboxPick;
      // Saved with the path: a draft restored without its machine would create the Session
      // here, against a path that only exists somewhere else.
      if (workspaceKnown && workspaceMachine !== null) data.machineId = workspaceMachine;
      if (agentId) data.agentId = agentId;
      if (modelRef) data.modelRef = modelRef;
      if (promptHooks.length > 0) data.promptHooks = promptHooks;
      if (skillsRef.current.length > 0) data.skills = skillsRef.current;
      if (goalRef.current) data.goal = goalRef.current;
      // Carried through every write, so a reload finds the prefill still marked as composed
      // rather than resuming it as if it had been typed here.
      if (aiPrefillRef.current) data.aiPrefill = true;
      if (markRef.current) data.sending = latestMark(markRef.current);
      const show: ShowText = (text, place) => showRef.current?.(text, place) === true;
      const both = box.save(data, show, gone, replaced);
      if (both === null) return;
      const { id = randomHex(16), text = "" } = both;
      idRef.current = id;
      if (text === textRef.current) return;
      // Words from elsewhere came in, and are the user's own like any typed here.
      textRef.current = text;
      aiPrefillRef.current = false;
      setExampleText((previous) => (text === previous ? text : null));
    },
    [
      cancelPendingSave,
      box,
      agentId,
      workspace,
      workspaceKnown,
      workspaceMachine,
      approvalPick,
      sandboxPick,
      modelRef,
      promptHooks,
    ],
  );

  const persistNow = useCallback(() => store(false), [store]);

  // The timer and unmount cleanup read persistNow via a ref to always get the **latest version**: a stale closure would write back outdated options.
  const persistRef = useRef(persistNow);
  useEffect(() => {
    persistRef.current = persistNow;
    // Write immediately on option change (also writes once on mount, idempotently).
    persistNow();
  }, [persistNow]);

  const storeRef = useRef(store);
  storeRef.current = store;
  // Another device or window changed this draft.
  useEffect(() => {
    if (!userId) return undefined;
    if (draftId === undefined)
      return watchDraft(draftKey(userId, projectId), ({ from, before, gone }) =>
        storeRef.current(gone, from === "account" ? before : undefined),
      );
    return watchDraft(draftSessionsKey(userId, projectId), () =>
      storeRef.current(getDraftSession(userId, projectId, draftId) === null),
    );
  }, [userId, projectId, draftId]);
  const outsideWords = useMemo<OutsideWords>(
    () => ({
      attach: (show) => void (showRef.current = show),
      retry: () => {
        if (box?.isBehind) persistRef.current();
      },
    }),
    [box],
  );

  const onTextChange = useCallback(
    (text: string, editedAt?: number) => {
      textRef.current = text;
      markRef.current = markAfterEdit(markRef.current, text, editedAt);
      // What is written from here on is another draft than the one other windows may show.
      if (text === "") idRef.current = randomHex(16);
      const acceptedExample = text === requestedExample.current;
      setExampleText((previous) => (acceptedExample || text === previous ? text : null));
      // Editing an AI-composed prefill makes it the user's own text — an ordinary draft, kept
      // when the page is left and parkable like any other (see aiPrefillRef).
      aiPrefillRef.current = false;
      // Stored at once: words typed next, before that, would pass for the old ones written anew.
      if (text === "") return persistRef.current();
      cancelPendingSave();
      saveTimer.current = window.setTimeout(() => {
        saveTimer.current = null;
        persistRef.current();
      }, DRAFT_SAVE_DEBOUNCE_MS);
    },
    [cancelPendingSave],
  );

  /** Skill checklist change: writes back to the ref and persists immediately (discrete click, same convention as Agent/Model and other options). */
  const onSkillsChange = useCallback((names: string[]) => {
    skillsRef.current = names;
    persistRef.current();
  }, []);
  const onGoalChange = useCallback((goal: DraftGoal | undefined) => {
    if (JSON.stringify(goal) === JSON.stringify(goalRef.current)) return;
    goalRef.current = goal;
    persistRef.current();
  }, []);

  /**
   * Leaving an AI-composed prefill the user neither edited nor sent: the slot is left exactly as
   * a successful send leaves it — model carry-over only — so the prompt cannot reappear in a
   * later new conversation, and the next "Create with AI" jump has nothing to park. Storage is
   * all this touches, deliberately: StrictMode runs the unmount cleanup once right after mount,
   * and the persist effect above then rewrites the slot from component state, which must still
   * describe the prefilled draft on screen.
   */
  const dropAiPrefill = useCallback(() => {
    if (!userId) return;
    if (modelRef) saveDraft(draftKey(userId, projectId), { modelRef });
    else clearDraft(draftKey(userId, projectId));
  }, [userId, projectId, modelRef]);
  /** Latest-closure mirror for the unmount cleanup (same convention as persistRef). */
  const dropAiPrefillRef = useRef(dropAiPrefill);
  dropAiPrefillRef.current = dropAiPrefill;

  // Unmount: drop an untouched AI prefill, or else flush still-unsaved body text (so a route
  // change/page switch doesn't lose the last few keystrokes). Exclusive by construction — a
  // pending save exists only after an edit, and an edit clears the prefill mark.
  useEffect(
    () => () => {
      if (aiPrefillRef.current) {
        dropAiPrefillRef.current();
      } else if (saveTimer.current !== null) {
        window.clearTimeout(saveTimer.current);
        persistRef.current();
      }
    },
    [],
  );

  // parkActiveDraft ("New chat" clicked while text is typed here) reads the active cache
  // synchronously right after firing this event: flush the debounce window so the park
  // captures the latest keystrokes — and so this instance's unmount flush, which would
  // otherwise fire AFTER the park, has nothing left to write back into the just-cleared
  // active slot. A parked instance flushes into its own entry (harmless). A page that may be gone
  // in a moment (its window closes) flushes the same way.
  useEffect(() => {
    const onFlush = (): void => {
      if (saveTimer.current !== null) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
        persistRef.current();
      }
    };
    window.addEventListener(DRAFT_FLUSH_EVENT, onFlush);
    const stopLeave = onPageLeave(onFlush);
    return () => {
      window.removeEventListener(DRAFT_FLUSH_EVENT, onFlush);
      stopLeave();
    };
  }, []);

  const pageWorkspace = usePageWorkspace();
  const uiScopeKey = pageWorkspace ? `${pageWorkspace.accountScope}:${pageWorkspace.scope}` : null;
  /**
   * The first message went, and leaves the draft with everything it carried. What was typed or
   * attached while it was on its way is the next message's: it goes to the new Session's composer
   * with the person (`follows`), else it stays here. The **model selection carries over** as the
   * next conversation's default (review: switching the model, like switching the thinking level,
   * makes the switched-to value the new default — the level persists on the Agent config, the
   * model here in the per-user draft cache); everything else clears.
   */
  const settleDraft = useCallback(
    (sent: SentDraft, sessionId: string, follows: boolean) => {
      // The pending save would write the message back.
      cancelPendingSave();
      markRef.current = null;
      idRef.current = randomHex(16);
      // A sent prefill has done its job; the unmount that follows has nothing left to drop.
      aiPrefillRef.current = false;
      uploads?.tray.clearSent(sent.attachments, workspaceMachine);
      if (follows) passOn(sent, sessionId, userId, uiScopeKey);
      if (follows && userId && uploads) {
        // Before the draft goes, which takes its files with it; and without any too, for after a
        // reload they can still be on their way back.
        const composer = ensureSessionUiSnapshot(uiScopeKey, sessionId)?.composer;
        if (composer) {
          composer.tray = uploads.tray;
          passOnDraftUploads(userId, projectId, draftId, sessionId);
        }
      }
      const held = box?.seenText ?? textRef.current;
      const rest = sent.left();
      // Whatever is written from here on (the unmount flush, an option picked) writes these.
      textRef.current = rest.text;
      skillsRef.current = rest.skills;
      if (sent.goal) goalRef.current = undefined;
      if (!userId) return;
      // From the draft that holds it by now: the page may have been left and its draft parked, and
      // the new-chat slot may hold what was written since, here or in another window. A sent
      // parked draft disappears from the list.
      const taken = takeSentFromDraft(userId, projectId, draftId, sent, {
        box: { held, rest: rest.text },
      });
      if (!openRef.current || follows || !taken) return;
      const attached = uploads !== undefined && !uploads.tray.isEmpty;
      if (rest.text !== "" || rest.skills.length > 0 || attached) persistRef.current();
    },
    [box, cancelPendingSave, userId, projectId, draftId, uploads, workspaceMachine, uiScopeKey],
  );

  const selectAgent = (a: AgentSummary) => {
    setAgentId(a.agentId);
    // Follow through to the global current Agent: keeps the sidebar memory and stats convention consistent.
    setCurrentAgentId(a.agentId);
  };

  // The Agents of the machine the workspace is on. What that machine was last seen running
  // is offered first, so the picker has something while the machine is asked — and stays on
  // offer if it cannot be: it is the best account of that machine anyone has. The machine's
  // own answer replaces it wholesale, including with nothing, so an Agent deleted over there
  // stops being offered here. Asked only while the machine is connected, and again each time it
  // becomes so: nothing here connects, and the server keeps an enabled machine connected itself.
  useEffect(() => {
    if (workspaceMachine === null) {
      setRemoteAgents([]);
      return;
    }
    setRemoteAgents(cachedMachineAgents(projectId, workspaceMachine));
    setRemoteAgentsFailure(null);
    if (remoteLink !== "connected") return;
    let cancelled = false;
    void (async () => {
      try {
        const answered = (await api.listAgents(projectId, workspaceMachine)).agents;
        rememberMachineAgents(projectId, workspaceMachine, answered);
        if (!cancelled) setRemoteAgents(answered);
      } catch (err) {
        if (cancelled) return;
        setRemoteAgentsFailure(
          failureNode(err, {
            text: S.machines.composer.failed(apiErrorText(err)),
            what: "a machine's Agents could not be listed",
          }),
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceMachine, projectId, remoteLink, remoteAgentsAsked]);

  /** User edits routed through these two so a late-arriving project default cannot clobber them. */
  const changeWorkspace = useCallback((path: string, machineId?: string | null) => {
    touchedRef.current.workspace = true;
    setWorkspace(path);
    setWorkspaceKnown(true);
    // The machine travels with the path, always — including back to null when the pick moves
    // home, or the next Session would be created on the machine the previous pick named.
    setWorkspaceMachine(machineId ?? null);
  }, []);
  // A preset sets both halves of the draft's level at once, as it does on a Session; an
  // approval-mode pick (switch off) leaves the sandbox half unpicked, so the settings decide it.
  const changePermission = useCallback((pick: PermissionPick) => {
    setApprovalPick(pick.approvalMode);
    setSandboxPick((prev) => draftSandboxAfter(prev, pick));
  }, []);

  // Synchronous in-flight guard for the one send entry point (the composer): a second
  // submission while one is running would create a second Session with its own first task and
  // a racing navigation. A ref rather than state — the composer disables its own send button
  // off its `busy` state, and nothing else on this page renders differently mid-send.
  const sendingRef = useRef(false);
  // Whether this draft's page is still the one open: the first send's round trips can outlast
  // it, and a new draft of the same Project would reuse its dock scope.
  const openRef = useRef(true);
  useEffect(() => {
    openRef.current = true;
    return () => {
      openRef.current = false;
    };
  }, []);

  /** This page is on its way to that Session: its box still shows the text, and sends nothing. */
  const goneOnRef = useRef(false);
  /**
   * The draft's message is in the Session `id`. The draft now has an id of its own, so its docks
   * move with it: anything left behind under the draft's scope would surface in the NEXT new
   * conversation instead (dock-state.ts). Only someone still on this draft is taken to the new
   * Session; whoever moved to another conversation stays there, and the Session waits in the
   * sidebar.
   */
  const goOn = (sent: SentDraft, id: string, dockScope: string) => {
    const follows = adoptDockScope(dockScope, id, openRef.current);
    settleDraft(sent, id, follows);
    if (!follows) return;
    goneOnRef.current = true;
    navigate(`/chat/${id}`, { replace: true });
  };
  const goOnRef = useRef(goOn);
  goOnRef.current = goOn;

  /**
   * Whether the message this draft is marked with arrived. Then the draft has become that
   * conversation, and whoever is on this page goes on to it. Asked once at a time: the page asks
   * as it opens, and an Enter meanwhile waits for the same answer.
   */
  const askingRef = useRef<Promise<boolean> | null>(null);
  const draftAgain = useCallback(() => {
    markRef.current = null;
    if (openRef.current) persistRef.current();
  }, []);
  const arrived = useCallback((): Promise<boolean> => {
    const ask = async (): Promise<boolean> => {
      const mark = markRef.current;
      const landed =
        mark === null ? null : landedAt(await whereArrived(mark, null, () => openRef.current));
      if (mark === null || !userId) return false;
      if (landed === null) {
        // It did not arrive, and is a draft again.
        if (openRef.current && markRef.current === mark) draftAgain();
        return false;
      }
      const sent = openRef.current ? composerRef.current?.sentBefore(mark) : undefined;
      if (sent === undefined) {
        markRef.current = null;
        takeSentFromDraft(userId, projectId, draftId, mark);
        return true;
      }
      const dockScope = currentDockScope();
      await composed(sent.box);
      goOnRef.current({ ...sent, attachments: landed.attachments }, landed.sessionId, dockScope);
      return true;
    };
    askingRef.current ??= ask().finally(() => (askingRef.current = null));
    return askingRef.current;
  }, [userId, projectId, draftId, composerRef]);
  // The page was loaded again, or left and opened again, while the message was on its way.
  const [following, setFollowing] = useState(() => isUnderWay(cached.sending));
  useEffect(() => {
    const release = followSend(markRef.current);
    void arrived().then((went) => {
      if (!went) setFollowing(false);
    });
    return release;
  }, [arrived]);
  /**
   * The connection ended before the answer: Send waits until it is known whether the message
   * arrived. Then the page goes on to its conversation, or says that it did not.
   */
  const [checking, setChecking] = useState(false);
  const askAfterLost = useCallback(async () => {
    toastAttention(S.chat.answerLost);
    setChecking(true);
    const went = await arrived();
    withdrawToast(S.chat.answerLost);
    if (went || !openRef.current) return;
    setChecking(false);
    toastError(S.chat.notArrived);
  }, [arrived]);
  /** The create is on its way with the permission it was given: a pick now would be lost. */
  const [creating, setCreating] = useState(false);

  /** The message did not go: its text is a draft again. */

  // First message sent: only now is the Session created (Agent / Workspace / Model / approval
  // mode are all locked in together), then the route jumps once sent; returns false on any
  // failure, so the input area keeps the draft and can resend.
  const sendNow = useCallback(
    async (
      input: TaskInputPart[],
      goal: { budget: number } | null,
      sent: SentDraft,
      shownThen: DraftPermission | null,
    ): Promise<boolean> => {
      // Reached only through onSend below, which waits for the Agent and model; the in-flight
      // guard holds because the composer stays busy until this returns.
      if (!resolvedAgentId || !modelInfo || sendingRef.current) return false;
      sendingRef.current = true;
      setCreating(true);
      const sending = sendUnderWay(sent);
      // The draft's own docks, named now: the send takes round trips, and the user may be on
      // another conversation by the time it has a Session to hand them to. It is also the scope
      // whatever other modules keep for the draft hands over from (`ChatModule.sessionHandovers`).
      const dockScope = currentDockScope();
      const key = messageKey(idRef.current, "", sentBody(postedText(input)), sent);
      let createdId: string | null = null;
      try {
        const body: SessionCreateRequest = await requestedPermission(
          projectId,
          workspaceMachine,
          { approvalMode: approvalPick, sandbox: sandboxPick },
          shownThen,
        );
        body.modelId = modelInfo.modelId;
        body.provider = modelInfo.provider;
        if (workspace.trim()) body.workspace = workspace.trim();
        body.messageKey = sessionKey(key);
        // Created ON the machine that owns the workspace: that server runs the agent in it.
        const created = await api.createSession(projectId, resolvedAgentId, body, workspaceMachine);
        createdId = created.session.sessionId;
        // The first task can use what the draft holds (its browser pages) as soon as it starts.
        await handOverSession(dockScope, createdId);
        if (userId) {
          const machine = workspaceMachine ? { machineId: workspaceMachine } : {};
          const at = { to: createdId, key, ...machine };
          markRef.current = sendingMark(sent, at);
          notePosted(userId, projectId, draftId, markRef.current);
        }
        const res = await api.postTask(createdId, {
          input,
          messageKey: key,
          ...(goal ? { goal } : promptHooksField(switches.on)),
        });
        await handOverSession(createdId, res.sessionId);
        // The switches hold for the conversation, so the new Session keeps them on.
        if (userId) saveSessionPromptModes(userId, res.sessionId, switches.on);
        // postTask answers with the CURRENT id: a Session with no Trace whose process
        // restarted in between self-heals into a new one. Everything recorded a moment ago
        // under the id we created is then about a Session that no longer answers to it, and
        // the routing map is the half that fails silently — a remote Session left mapped
        // under the old id would be asked of THIS server, which does not have it. Re-recorded
        // BEFORE the lookup below, which is itself one of those calls.
        if (res.sessionId !== createdId) {
          rememberSessionMachine(res.sessionId, workspaceMachine);
          // Or another window sent this draft first, and the message is in the Session made there.
          void discardUnstartedSession(createdId, key, {
            remove,
            deleteSession: api.deleteSession,
          });
        }
        // Re-fetch the row before listing it: the server persisted the fallback title at
        // Task start (inside the postTask call), and its session_title push may have gone
        // out before this row existed in the list, where it patched nothing. The fresh row
        // also carries the post-self-heal id, matching where we navigate.
        const fresh = await api.getSession(res.sessionId).catch(() => null);
        // Listed under the id we are about to navigate to. Falling back to the created row
        // verbatim would list the OLD id — a stale row, and a route naming a Session the
        // list does not contain.
        add(fresh?.session ?? { ...created.session, sessionId: res.sessionId });
        // A word still being composed belongs to this page's box: the change waits for it.
        await composed(sent.box);
        if (!sending.followed()) goOnRef.current(sent, res.sessionId, dockScope);
        sending.end({ sessionId: res.sessionId, attachments: sent.attachments });
        return true;
      } catch (e) {
        // The Session was created but its first Task was refused or failed (postTask failed):
        // discard it — out of the list first, then off the server (unstarted-session.ts says why
        // in that order) — or every resend would pile up another empty Session in the sidebar.
        // Without an answer the server may have the message, and the draft stays marked: the next
        // Enter, or the next visit, asks for it first (`arrived`).
        const lost = createdId !== null && answerLost(e);
        if (createdId && !lost) {
          await handOverSession(createdId, dockScope);
          void discardUnstartedSession(createdId, key, {
            remove,
            deleteSession: api.deleteSession,
          });
        }
        sending.end(null);
        if (lost && openRef.current) void askAfterLost();
        else {
          toastApiError(e, modelRef ?? {});
          if (!lost) draftAgain();
        }
        return false;
      } finally {
        sendingRef.current = false;
        setCreating(false);
      }
    },
    [
      projectId,
      draftId,
      draftAgain,
      askAfterLost,
      resolvedAgentId,
      approvalPick,
      sandboxPick,
      modelRef,
      modelInfo,
      workspace,
      // The machine can change while the path does not: a temporary workspace there after a
      // temporary one here is "" both times, and a send that kept the old machine would create
      // the Session on this server.
      workspaceMachine,
      switches,
      userId,
      add,
      remove,
    ],
  );

  // The composer can offer Send before the draft knows its Agent, its model and the Project's
  // defaults: the text is all it checks. A message sent in that moment waits for them, the composer
  // busy meanwhile, then goes out as it would have; it is never dropped without a word, nor sent
  // as if the Project had no defaults. Should they not come, the draft stays as typed and a toast
  // says why. The Agent is one this Project's list holds, not merely one an earlier visit named.
  const ready =
    selectedAgent !== null && modelInfo !== undefined && chatDefaults !== null && workspaceKnown;
  const defaultsFailed = chatDefaults === null && here.failed;
  /** The models are in, and none of them is one a new chat starts with: only a person can pick. */
  const noModel =
    models !== null &&
    modelInfo === undefined &&
    defaultChatModel(models.models, models.defaultModel) === undefined;
  const { waiting: sendWaiting, wait: waitToSend } = useSendWait({
    ready,
    failed: defaultsFailed || noModel,
  });
  /** What a waiting message still misses and nobody is asking for: a read that failed before. */
  const askAgain = () => {
    if (defaultsFailed) reloadHere();
    if (models === null) onModelsNeeded?.();
    if (agents.length > 0) return;
    if (workspaceMachine !== null) setRemoteAgentsAsked((times) => times + 1);
    else if (!localAgentsLoading) reloadLocalAgents().catch(() => undefined);
  };
  /** Why a message whose wait is over did not go. */
  const notSentBecause = (): string => {
    if (chatDefaults === null) return S.chat.sendDefaultsNotRead;
    if (models === null) return S.chat.sendModelsNotReady;
    if (!noModel) return S.chat.sendAgentNotReady;
    if (chatModels.length === 0) return S.project.noChatModels;
    return currentProject?.role === "owner"
      ? S.defaultModels.composerNone
      : S.defaultModels.composerNoneMember;
  };
  /** What the last message that did not go was said to miss: taken back once someone tries again. */
  const saidRef = useRef<string | null>(null);
  const sayNotSent = useCallback((text: string) => {
    saidRef.current = text;
    toastError(text);
  }, []);
  const takeBackNotSent = useCallback(() => {
    if (saidRef.current !== null) withdrawToast(saidRef.current);
    saidRef.current = null;
  }, []);
  const retryDefaults = useCallback(() => {
    takeBackNotSent();
    reloadHere();
  }, [takeBackNotSent, reloadHere]);
  // As of the latest render, for a message that waited through several.
  const now = { ready, sendNow, askAgain, notSentBecause, shown };
  const latestSend = useRef(now);
  latestSend.current = now;
  const onSend = useCallback(
    async (
      input: TaskInputPart[],
      goal: { budget: number } | null,
      sent: SentDraft,
    ): Promise<boolean> => {
      if (goneOnRef.current || (await arrived())) return false;
      // Sent, a composed prompt is the person's message: a page left now must not drop it. Saved
      // at once, so the text is safe however long the message takes to go.
      aiPrefillRef.current = false;
      markRef.current = sendingMark(sent);
      persistRef.current();
      takeBackNotSent();
      // The level the person sent it at, or the first one shown while it waited.
      const shownThen = latestSend.current.shown;
      if (!latestSend.current.ready) {
        latestSend.current.askAgain();
        const end = await waitToSend();
        if (end === "left") {
          // Nothing was created: say so, and where the text is now that this page is gone.
          const where = userId ? whereUnsent(userId, projectId, draftId, sent) : null;
          if (where === "new-chat") toastError(S.chat.notSentInNewChat);
          if (where === "drafts") toastError(S.chat.notSentInDrafts);
        } else if (end !== "ready") {
          sayNotSent(latestSend.current.notSentBecause());
        }
        if (end !== "ready") {
          draftAgain();
          return false;
        }
      }
      return latestSend.current.sendNow(input, goal, sent, shownThen ?? latestSend.current.shown);
    },
    [arrived, draftAgain, waitToSend, userId, projectId, draftId, sayNotSent, takeBackNotSent],
  );

  /**
   * The start dashboard's examples and shortcuts: a click FILLS the composer —
   * the prompt into the text body, the Skills it pins into the skills dropdown — and sends
   * nothing. The user reads what landed, edits it if they want, and presses Send, which then
   * builds the very message the card used to submit by itself (the `[use_skills]` block is the
   * send path's job, so the textarea never shows a marker block). A saved shortcut pins no
   * Skills: its prompt is the user's own text, and an empty pin list leaves the composer's Skill
   * selection exactly as the user set it (see user-shortcuts.ts). Filling is instant and local:
   * there is no busy state and no in-flight guard to keep here, and everything else — where the
   * prompt goes when text is already typed, focus, the caret — is the composer's, reached
   * through this handle.
   */
  const fillComposer = useCallback((prompt: string, skills: readonly string[]) => {
    requestedExample.current = prompt;
    composerRef.current?.fillPrompt(prompt, skills);
  }, []);
  const readComposerText = useCallback(() => textRef.current, []);

  useEffect(() => {
    onAgentChange?.(resolvedAgentId, workspaceMachine);
    if (resolvedAgentId && workspaceMachine === null) setCurrentAgentId(resolvedAgentId);
  }, [resolvedAgentId, workspaceMachine, onAgentChange, setCurrentAgentId]);

  // Goal mode's plugin check, against the Agent the Session will be created for, on the server
  // that holds it: nothing is created for a goal that cannot start (goal-plugin-gate.ts).
  const goalPlugin = useMemo(
    () => (resolvedAgentId ? goalPluginGate(projectId, resolvedAgentId, workspaceMachine) : null),
    [projectId, resolvedAgentId, workspaceMachine],
  );
  const contextWindow = modelInfo?.contextWindow;
  const vision = modelInfo?.vision !== false;
  const audio = modelInfo?.audio === true;

  // No default model, and none chosen for this chat: Send waits for one (ChatInput's canSend),
  // and a notice over the box says so, with the way to the Default model settings dialog for
  // the owner (a member is told whom to ask).
  const noDefaultBanner = models &&
    chatModels.length > 0 &&
    !models.defaultModel &&
    modelRef === null && (
      <Alert variant="warning" role="status" data-slot="banner" className="mb-2">
        <TriangleAlertIcon />
        <AlertDescription>
          {currentProject?.role === "owner"
            ? S.defaultModels.composerNone
            : S.defaultModels.composerNoneMember}
        </AlertDescription>
        {currentProject?.role === "owner" && (
          <AlertAction>
            <Button type="button" size="xs" onClick={requestDefaultModels}>
              {S.defaultModels.composerAction}
            </Button>
          </AlertAction>
        )}
      </Alert>
    );

  // The Project's defaults could not be read: a message would wait for them in vain, and this says
  // so before one is written.
  const defaultsBanner = defaultsFailed && (
    <Alert variant="warning" role="status" data-slot="banner" className="mb-2">
      <TriangleAlertIcon />
      <AlertDescription>{S.chat.start.defaultsNotRead}</AlertDescription>
      <AlertAction>
        <Button
          type="button"
          size="xs"
          onClick={() => {
            retryDefaults();
            // The banner goes with its button; what is left to do here is in the text box.
            composerRef.current?.focus();
          }}
        >
          {S.common.retry}
        </Button>
      </AlertAction>
    </Alert>
  );

  // Where the conversation runs, at the start of the row under the message box: the Agent, the
  // Workspace, then the machine (with its connection), each a picker. The machine opens the same
  // finder as the Workspace, on its Machines section: a workspace is a directory on a machine, so
  // the two are chosen together.
  const machineName =
    workspaceMachine === null
      ? S.chat.start.thisMachine
      : (machineLabels.get(workspaceMachine) ?? workspaceMachine);
  const details = (
    <>
      <AgentSelect
        agents={agents}
        selected={shownAgent}
        onSelect={selectAgent}
        empty={
          remoteLink === "connected" && remoteAgentsFailure !== null
            ? remoteAgentsFailure
            : remoteAgentsEmpty(remoteLink, null)
        }
        // A machine out of reach has none to load: its name beside this one says so.
        loading={
          remoteLink === null ||
          remoteLink === "unknown" ||
          (remoteLink === "connected" && remoteAgentsFailure === null)
        }
        machineId={workspaceMachine}
      />
      <WorkspaceSelect
        projectId={projectId}
        workspace={workspace}
        machineId={workspaceMachine}
        onChange={changeWorkspace}
        chooseMachine
        {...(agentId ? { agentId } : {})}
        trigger={(open, toggle) => (
          <WorkspaceFact workspace={shownWorkspace} open={open} onToggle={toggle} />
        )}
      />
      <WorkspaceSelect
        projectId={projectId}
        workspace={workspace}
        machineId={workspaceMachine}
        onChange={changeWorkspace}
        chooseMachine
        {...(agentId ? { agentId } : {})}
        trigger={(open, toggle) => (
          <MachineFact name={machineName} link={remoteLink} open={open} onPress={toggle} />
        )}
      />
    </>
  );

  // The machine's own link says when there is nothing to wait for. A read that failed is over too.
  const reachable = remoteLink === null || remoteLink === "unknown" || remoteLink === "connected";
  const agentRead =
    agents.length > 0
      ? selectedAgent !== null && (thinkingLevel !== null || agentConfigFailed || here.failed)
      : workspaceMachine === null
        ? !localAgentsLoading
        : remoteAgentsFailure !== null;
  const detailsRead =
    !reachable ||
    (agentRead &&
      modelsRead?.state !== "loading" &&
      (shownMode !== null || target.failed || here.failed));

  // The message box and its row, which the dashboard pins at the page's foot, where a conversation has it.
  const composer = (
    <>
      {models && chatModels.length === 0 && (
        <Alert variant="warning" role="status" className="mb-2">
          <TriangleAlertIcon />
          <AlertDescription>{S.project.noChatModels}</AlertDescription>
          <AlertAction>
            <Button type="button" size="xs" variant="outline" onClick={() => navigate("/models")}>
              {S.project.goToModels}
            </Button>
          </AlertAction>
        </Alert>
      )}
      {defaultsBanner || noDefaultBanner}
      <ChatInput
        {...(uploads ? { draftUploads: uploads } : {})}
        resizableDraft
        status="idle"
        controlRef={composerRef}
        onSend={onSend}
        sendWaiting={sendWaiting || following || checking}
        sendChecking={checking}
        // Until the effect that picks the default one has run, too: an Enter in that moment waits.
        modelsPending={models === null || (modelInfo === undefined && !noModel)}
        onStop={async () => undefined}
        modelRef={modelRef}
        models={chatModels}
        onChangeModel={setModelRef}
        thinkingLevel={thinkingLevel}
        onChangeThinkingLevel={onChangeThinkingLevel}
        {...(models?.defaultModel !== undefined ? { defaultModel: models.defaultModel } : {})}
        {...(contextWindow !== undefined ? { contextWindow } : {})}
        contextNow={0}
        vision={vision}
        audio={audio}
        approvalMode={shownMode}
        {...(shownMode === null && (target.failed || here.failed)
          ? { onReadPermission: defaultsFailed ? retryDefaults : reloadTarget }
          : {})}
        // A draft becomes an ordinary conversation, never an organization's: every mode.
        approvalModes={APPROVAL_MODES}
        sandbox={{ ...(target.answer?.sandbox ?? UNCONFINED), ...sandboxPick }}
        onChangePermission={changePermission}
        modeSaving={creating || following}
        autoFocus
        agents={agents}
        agentsMachineId={workspaceMachine}
        machineId={workspaceMachine}
        {...(agentId ? { currentAgentId: agentId } : {})}
        skills={agentSkills}
        skillsAnswer={skillsAnswer}
        {...(cached.skills && cached.skills.length > 0 ? { initialSkills: cached.skills } : {})}
        initialGoal={cached.goal}
        onGoalChange={onGoalChange}
        goalPlugin={goalPlugin}
        switches={switches}
        onSkillsChange={onSkillsChange}
        initialText={cached.text ?? ""}
        onTextChange={onTextChange}
        outsideWords={outsideWords}
        details={details}
        detailsRead={detailsRead}
      />
    </>
  );

  return (
    <StartDashboard
      composer={composer}
      skillsLoaded={skillsLoaded}
      fill={fillComposer}
      exampleText={exampleText}
      readComposerText={readComposerText}
      projectId={projectId}
      machineId={workspaceMachine}
    />
  );
}

/**
 * The draft's Workspace in the row under the message box: the folder's name (its last segment; the
 * whole path is the hint, in the code face) or "Temporary workspace", opening the finder.
 */
function WorkspaceFact({
  workspace,
  open,
  onToggle,
}: {
  workspace: string;
  open: boolean;
  onToggle: () => void;
}) {
  const path = workspace.trim();
  const name =
    path === "" ? S.chat.workspaceAuto : (path.split(/[\\/]/).filter(Boolean).at(-1) ?? path);
  return (
    <DetailTip
      name={path === "" ? name : path}
      {...(path === "" ? { does: S.chat.workspace } : { mono: true })}
    >
      <Button
        type="button"
        variant="ghost"
        data-shorten="5"
        // The name starts with the words on screen, so saying them reaches it (WCAG 2.5.3).
        aria-label={`${name}, ${S.chat.workspace}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={onToggle}
        className="max-w-56"
      >
        <FolderIcon />
        <span data-leave="6" className="min-w-0 truncate">
          {name}
        </span>
      </Button>
    </DetailTip>
  );
}
