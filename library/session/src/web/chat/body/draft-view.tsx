/**
 * The home page (/chat/new, or a draft parked in the sidebar): a conversation before its first
 * message. The start dashboard with the message box, and under it, in one row, everything that is
 * settled with the first message: Agent, folder, machine, permission, model. The Session is only
 * created when that message is sent.
 *
 * Its parts: where it will run (use-draft-place.ts), what this browser keeps of it
 * (use-kept-draft.ts), and the first send (use-first-send.ts).
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useNavigate } from "react-router";
import { FolderIcon, TriangleAlertIcon } from "lucide-react";
import type {
  ApprovalMode,
  ModelRefDto,
  ModelsResponse,
  SessionSandbox,
} from "@prismshadow/penguin-server/api";
import type { AgentModelConfigDto } from "@prismshadow/penguin-library-agent/types";
import { Alert, AlertAction, AlertDescription, Button } from "@prismshadow/penguin-kit";
import {
  S,
  UNCONFINED,
  api,
  draftSandboxAfter,
  draftUploads,
  failureNode,
  onPluginConfigSaved,
  remoteAgentsEmpty,
  requestDefaultModels,
  toastApiError,
  useAuth,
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
import type { PermissionPick } from "@prismshadow/penguin-web/internal";

import { setDockConversation } from "../../dock";
import { APPROVAL_MODES } from "../approval-mode";
import { CHAT_DEFAULTS_CHANGED_EVENT, chatDefaultsChangedDetail } from "../chat-defaults-event";
import { ChatInput, type ComposerControl, type ListRead } from "../chat-input";
import { draftKey, loadDraft, type DraftCache } from "../draft-cache";
import { shownPermission, useTargetDefaults } from "../draft-permission";
import { getDraftSession } from "../draft-sessions";
import { goalPluginGate } from "../goal-plugin-gate";
import { useModesOn, usePromptModes, type ComposerSwitches } from "../prompt-modes";
import { StartDashboard } from "../start-dashboard";
import { useAgentSkills } from "../use-agent-skills";
import { DetailTip } from "./detail-tip";
import { MachineFact } from "./machine-fact";
import { useDraftPlace } from "./use-draft-place";
import { useFirstSend } from "./use-first-send";
import { useKeptDraft } from "./use-kept-draft";

/**
 * The thinking level of the draft's Agent, "" for none of its own: null while it is read, and after
 * that failed. A pick is written to the Agent, which the new Session takes it from.
 */
function useAgentLevel(projectId: string, agentId: string | null, machineId: string | null) {
  const [level, setLevel] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setLevel(null);
    setFailed(false);
    if (!agentId) return;
    let cancelled = false;
    api.getAgentConfig(projectId, agentId, machineId).then(
      ({ config }) => cancelled || setLevel(config.model?.thinkingLevel ?? ""),
      () => cancelled || setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [projectId, agentId, machineId]);
  const change = (next: string) => {
    if (!agentId || !next) return;
    setLevel(next);
    const thinkingLevel = next as AgentModelConfigDto["thinkingLevel"];
    api
      .putAgentConfig(projectId, agentId, { config: { model: { thinkingLevel } } }, machineId)
      .catch((e: unknown) => {
        setLevel(level);
        toastApiError(e);
      });
  };
  return { level, failed, change };
}

/** A line over the message box about what is missing, with the way to it. */
function DraftNotice({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <Alert variant="warning" role="status" data-slot="banner" className="mb-2">
      <TriangleAlertIcon />
      <AlertDescription>{text}</AlertDescription>
      {children && <AlertAction>{children}</AlertAction>}
    </Alert>
  );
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
  /** The models of the server the draft's folder is on; null while they are not known. */
  models: ModelsResponse | null;
  /** A message waits for the models: the page asks for them again. */
  onModelsNeeded?: () => void;
  /** While `models` is null: whether they are on their way. */
  modelsRead?: ListRead | undefined;
  /** The parked draft that is open; absent for the one behind New chat. */
  draftId?: string;
  /** The page's handle on the message box, for what its docks hand to the conversation. */
  composerRef?: RefObject<ComposerControl | null>;
  /** Whether the docks on screen are this draft's. */
  ownsDocks: boolean;
  /** The folder ("" for a temporary one) and its machine, for the Files panel. */
  onWorkspaceChange?: (path: string, machineId: string | null) => void;
  onAgentChange?: (agentId: string | null, machineId: string | null) => void;
}) {
  const navigate = useNavigate();
  const { agentsLoading: localAgentsLoading, agentsFailure, currentProject } = useProject();
  const { machineLabels } = useSessionsBase();
  const isOwner = currentProject?.role === "owner";
  // Without a person nothing is stored: a key without one would show it to the next (#68).
  const userId = useAuth().user?.userId ?? null;

  // Read once: another Project or parked draft is another mount.
  const [uploads] = useState(() => (userId ? draftUploads(userId, projectId, draftId) : undefined));
  const [parked] = useState(() =>
    draftId !== undefined && userId ? getDraftSession(userId, projectId, draftId) : null,
  );
  const [cached] = useState<DraftCache>(() =>
    draftId !== undefined
      ? (parked?.draft ?? {})
      : userId
        ? loadDraft(draftKey(userId, projectId))
        : {},
  );
  const isMissing = draftId !== undefined && parked === null;
  useEffect(() => {
    if (isMissing) navigate("/chat/new", { replace: true });
  }, [isMissing, navigate]);

  // The Project's defaults are this server's. The permission's are those of the server the Session
  // will run on.
  const { defaults: here, reload: reloadHere, adopt } = useTargetDefaults(projectId, null, true);
  const chatDefaults = here.last;
  const place = useDraftPlace(projectId, cached, chatDefaults);
  const { agents, agentId, selectedAgent, workspace, workspaceKnown, machineId, remoteLink } =
    place;
  const resolvedAgentId = selectedAgent?.agentId ?? null;
  const { defaults: there, reload: reloadThere } = useTargetDefaults(
    projectId,
    machineId,
    machineId !== null && remoteLink === "connected",
  );
  const target = machineId === null ? here : there;
  const reloadTarget = machineId === null ? reloadHere : reloadThere;
  useEffect(() => onPluginConfigSaved("sandbox", reloadTarget), [reloadTarget]);
  useEffect(() => {
    if (!ownsDocks) return;
    setDockConversation({ sessionId: null, workspace: workspace || null, machineId });
    onWorkspaceChange?.(workspace, machineId);
  }, [ownsDocks, workspace, machineId, onWorkspaceChange]);
  useEffect(
    () => onAgentChange?.(resolvedAgentId, machineId),
    [resolvedAgentId, machineId, onAgentChange],
  );

  // Only what the person picked, on whichever server: the rest follows the target's settings.
  const [approvalPick, setApprovalPick] = useState<ApprovalMode | null>(
    cached.approvalMode ?? null,
  );
  const [sandboxPick, setSandboxPick] = useState<Partial<SessionSandbox>>(cached.sandbox ?? {});
  const permissionPick = { approvalMode: approvalPick, sandbox: sandboxPick };
  const shown = shownPermission(permissionPick, target, chatDefaults);

  const [modelRef, setModelRef] = useState<ModelRefDto | null>(cached.modelRef ?? null);
  const chatModels = useMemo(
    () => models?.models.filter((m) => m.chatEligible !== false) ?? [],
    [models],
  );
  const model = chatModels.find((m) => sameModelRef(m, modelRef));
  const defaultModel = models ? defaultChatModel(models.models, models.defaultModel) : undefined;
  // The kept one can be gone, or be a model for tools only.
  useEffect(() => {
    if (!models || model) return;
    setModelRef(
      defaultModel ? { provider: defaultModel.provider, modelId: defaultModel.modelId } : null,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `defaultModel` is of `models`
  }, [models, modelRef, model]);

  // The Project's defaults were saved in this tab: the draft is as a new chat would now begin,
  // but for what was typed.
  const onDefaultsChanged = useRef((_event: Event): void => {});
  onDefaultsChanged.current = (event) => {
    const changed = chatDefaultsChangedDetail(event, projectId);
    if (changed?.defaults) {
      adopt(changed.defaults);
      setApprovalPick(null);
      place.startOver(changed.defaults);
    }
    if (changed?.defaultModel !== undefined) setModelRef(changed.defaultModel);
  };
  useEffect(() => {
    const onEvent = (event: Event) => onDefaultsChanged.current(event);
    window.addEventListener(CHAT_DEFAULTS_CHANGED_EVENT, onEvent);
    return () => window.removeEventListener(CHAT_DEFAULTS_CHANGED_EVENT, onEvent);
  }, []);

  const agentLevel = useAgentLevel(projectId, resolvedAgentId, machineId);
  const thinkingLevel =
    agentLevel.level === null || chatDefaults === null
      ? null
      : effectiveThinkingLevel(agentLevel.level, chatDefaults.thinkingLevel);
  const {
    skills,
    loaded: skillsLoaded,
    answer,
  } = useAgentSkills(projectId, resolvedAgentId, machineId);
  const [promptHooks, setPromptHooks] = useState(cached.promptHooks ?? []);
  const promptModes = usePromptModes(projectId, resolvedAgentId, machineId);
  const modesOn = useModesOn(promptHooks, promptModes);
  const switches = useMemo<ComposerSwitches>(
    () => ({
      modes: promptModes.modes,
      on: modesOn,
      onChange: setPromptHooks,
      offers: promptModes.offers,
      install: promptModes.install,
    }),
    [promptModes, modesOn],
  );
  const goalPlugin = useMemo(
    () => (resolvedAgentId ? goalPluginGate(projectId, resolvedAgentId, machineId) : null),
    [projectId, resolvedAgentId, machineId],
  );

  // What nobody has chosen yet isn't kept: the next visit would take it for a choice.
  const kept = useKeptDraft(userId, projectId, draftId, cached, {
    workspace: workspaceKnown ? workspace : undefined,
    machineId: workspaceKnown ? (machineId ?? undefined) : undefined,
    agentId: agentId ?? undefined,
    modelRef: modelRef ?? undefined,
    approvalMode: approvalPick ?? undefined,
    sandbox: Object.keys(sandboxPick).length > 0 ? sandboxPick : undefined,
    promptHooks: promptHooks.length > 0 ? promptHooks : undefined,
  });

  const defaultsFailed = chatDefaults === null && here.failed;
  /** The models are in, and none of them is one a new chat begins with: only a person can pick. */
  const noModel = models !== null && model === undefined && defaultModel === undefined;
  const noDefaultText = isOwner ? S.defaultModels.composerNone : S.defaultModels.composerNoneMember;
  const ownComposerRef = useRef<ComposerControl | null>(null);
  const composerRef = pageComposerRef ?? ownComposerRef;
  const first = useFirstSend({
    userId,
    projectId,
    draftId,
    kept,
    uploads,
    composerRef,
    agentId: resolvedAgentId,
    model,
    workspace,
    machineId,
    picked: permissionPick,
    shown,
    modesOn,
    ready: selectedAgent !== null && model !== undefined && chatDefaults !== null && workspaceKnown,
    failed: defaultsFailed || noModel,
    askAgain: () => {
      if (defaultsFailed) reloadHere();
      if (models === null) onModelsNeeded?.();
      place.readAgentsAgain();
    },
    notSentBecause: () => {
      if (chatDefaults === null) return S.chat.sendDefaultsNotRead;
      if (models === null) return S.chat.sendModelsNotReady;
      if (!noModel) return S.chat.sendAgentNotReady;
      return chatModels.length === 0 ? S.project.noChatModels : noDefaultText;
    },
  });
  const retryDefaults = () => {
    first.closeNotice();
    reloadHere();
  };

  // An example's card is marked while its words stand in the box untouched.
  const [exampleText, setExampleText] = useState<string | null>(cached.text ?? null);
  const askedExample = useRef<string | null>(null);
  const onTextChange = useCallback(
    (text: string, editedAt?: number) => {
      const isExample = text === askedExample.current;
      setExampleText((last) => (isExample || text === last ? text : null));
      kept.onTextChange(text, editedAt);
      first.noteText();
    },
    [kept.onTextChange, first.noteText],
  );
  const fillComposer = useCallback(
    (prompt: string, skills: readonly string[]) => {
      askedExample.current = prompt;
      composerRef.current?.fillPrompt(prompt, skills);
    },
    [composerRef],
  );
  const readComposerText = useCallback(() => kept.written.current.text, [kept.written]);

  const isConnected = remoteLink === "connected";
  const emptyAgents =
    machineId === null && agentsFailure !== null
      ? failureNode(agentsFailure.cause, {
          text: S.listFailed.agents,
          what: "the list of Agents could not be loaded",
        })
      : isConnected && place.remoteAgentsFailure !== null
        ? place.remoteAgentsFailure
        : remoteAgentsEmpty(remoteLink, null);
  /**
   * The folder and the machine are picked in one finder: a folder is one on a machine. Opening it, as
   * opening the Agents, takes back a message that still waits to go.
   */
  const folderPicker = (trigger: (open: boolean, toggle: () => void) => ReactNode) => (
    <WorkspaceSelect
      projectId={projectId}
      workspace={workspace}
      machineId={machineId}
      onChange={place.changeWorkspace}
      chooseMachine
      {...(agentId ? { agentId } : {})}
      trigger={(open, toggle) =>
        trigger(open, () => {
          first.takeBack();
          toggle();
        })
      }
    />
  );
  const details = (
    <>
      <AgentSelect
        agents={agents}
        selected={place.shownAgent}
        onOpen={first.takeBack}
        onSelect={place.selectAgent}
        empty={emptyAgents}
        // A machine out of reach has none to load: its name beside this one says so.
        loading={
          remoteLink === null
            ? agentsFailure === null
            : remoteLink === "unknown" || (isConnected && place.remoteAgentsFailure === null)
        }
        machineId={machineId}
      />
      {folderPicker((open, toggle) => (
        <WorkspaceFact workspace={place.shownWorkspace} open={open} onToggle={toggle} />
      ))}
      {folderPicker((open, toggle) => (
        <MachineFact
          name={
            machineId === null
              ? S.chat.start.thisMachine
              : (machineLabels.get(machineId) ?? machineId)
          }
          link={remoteLink}
          open={open}
          onPress={toggle}
        />
      ))}
    </>
  );
  // A read that failed is over too, and a machine out of reach answers nothing.
  const isReachable = remoteLink === null || remoteLink === "unknown" || isConnected;
  const agentRead =
    agents.length > 0
      ? selectedAgent !== null && (thinkingLevel !== null || agentLevel.failed || here.failed)
      : machineId === null
        ? !localAgentsLoading
        : place.remoteAgentsFailure !== null;
  const permissionFailed = shown === null && (target.failed || here.failed);
  const detailsRead =
    !isReachable ||
    (agentRead && modelsRead?.state !== "loading" && (shown !== null || permissionFailed));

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
      {defaultsFailed ? (
        <DraftNotice text={S.chat.start.defaultsNotRead}>
          <Button
            type="button"
            size="xs"
            onClick={() => {
              retryDefaults();
              // The notice goes with its button.
              composerRef.current?.focus();
            }}
          >
            {S.common.retry}
          </Button>
        </DraftNotice>
      ) : (
        chatModels.length > 0 &&
        !models?.defaultModel &&
        modelRef === null && (
          <DraftNotice text={noDefaultText}>
            {isOwner && (
              <Button type="button" size="xs" variant="outline" onClick={requestDefaultModels}>
                {S.defaultModels.composerAction}
              </Button>
            )}
          </DraftNotice>
        )
      )}
      <ChatInput
        draftUploads={uploads}
        resizableDraft
        status="idle"
        controlRef={composerRef}
        onSend={first.onSend}
        sendWaiting={first.sendWaiting}
        sendChecking={first.sendChecking}
        // Until the default one is picked, too: an Enter in that moment waits.
        modelsPending={models === null || (model === undefined && !noModel)}
        onStop={async () => undefined}
        modelRef={modelRef}
        models={chatModels}
        onChangeModel={setModelRef}
        thinkingLevel={thinkingLevel}
        onChangeThinkingLevel={agentLevel.change}
        defaultModel={models?.defaultModel}
        contextWindow={model?.contextWindow}
        contextNow={0}
        vision={model?.vision !== false}
        audio={model?.audio === true}
        approvalMode={shown?.approvalMode ?? null}
        onReadPermission={
          permissionFailed ? (defaultsFailed ? retryDefaults : reloadTarget) : undefined
        }
        // A draft becomes an ordinary conversation, never an organization's: every mode.
        approvalModes={APPROVAL_MODES}
        sandbox={{ ...(target.answer?.sandbox ?? UNCONFINED), ...sandboxPick }}
        onChangePermission={(pick: PermissionPick) => {
          setApprovalPick(pick.approvalMode);
          setSandboxPick((last) => draftSandboxAfter(last, pick));
        }}
        modeSaving={first.permissionHeld}
        autoFocus
        agents={agents}
        agentsMachineId={machineId}
        machineId={machineId}
        currentAgentId={agentId ?? undefined}
        skills={skills}
        skillsAnswer={answer}
        initialSkills={cached.skills}
        onSkillsChange={kept.onSkillsChange}
        initialGoal={cached.goal}
        onGoalChange={kept.onGoalChange}
        goalPlugin={goalPlugin}
        switches={switches}
        initialText={cached.text ?? ""}
        onTextChange={onTextChange}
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
      machineId={machineId}
    />
  );
}

/** The folder in the row under the box: its name, or that it is a temporary one. */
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
