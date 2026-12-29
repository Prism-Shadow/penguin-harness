/** What the message box is given by its page, and what it offers its page in return. */
import type { ReactNode, RefObject } from "react";
import type {
  AgentSummary,
  ApprovalMode,
  ModelInfo,
  ModelRefDto,
  PendingSteeringInfo,
  RecalledMessageResponse,
  SessionSandbox,
  SessionStatus,
  SteerRequest,
} from "@prismshadow/penguin-server/api";
import type { SkillMetadataItem, TaskInputPart } from "@prismshadow/penguin-library-plugin/types";
import type {
  AttachmentTray,
  ComposerReference,
  DraftUploads,
  PermissionPick,
  WaitingFollowUp,
} from "@prismshadow/penguin-web/internal";

import type { DraftGoal, SendingMark } from "../draft-cache";
import type { GoalPluginGate } from "../goal-plugin-gate";
import type { ComposerSwitches } from "../prompt-modes";
import type { SentDraft } from "../sent-draft";
import type { RestoredMessage } from "../stopped-turn-content";
import type { SkillsAnswer } from "../use-agent-skills";
import type { ReturnedMessages } from "../older-returned-messages";

/** How the read of a command's list stands while there is no list to open. */
export interface ListRead {
  state: "loading" | "failed";
  /** Reads it again after a failure. */
  again: () => void;
}

/** What a page can ask of its message box, through `controlRef`. */
export interface ComposerControl {
  /**
   * Puts a prompt into the box and picks the Skills it names, those the Agent has; an empty list
   * leaves the picks alone. Nothing is sent, and words the person typed are replaced only after
   * they confirm. An empty prompt empties the box.
   */
  fillPrompt: (prompt: string, pinnedSkills: readonly string[]) => void;
  focus: () => void;
  /** Stages a file, a quoted range or an excerpt as a chip; its text goes with the message. */
  addReference: (reference: ComposerReference) => void;
  /**
   * Puts a sent message back for editing: in front of what is typed, its files and Skills with it.
   * False, with nothing changed, while a send is in flight.
   */
  restoreMessage: (message: RestoredMessage) => boolean;
  /** What a message this box did not send itself, named by its draft's mark, takes from it. */
  sentBefore: (mark: SendingMark) => SentDraft;
  /** Such a message is where it was sent: what it took leaves the box. */
  clearSent: (sent: SentDraft) => void;
  /** Hands everything in the box to another conversation and leaves it empty. */
  handOver: () => HandedOver;
}

/** What a box gives away; the tray belongs to the taker then, and is null with nothing staged. */
export interface HandedOver {
  text: string;
  references: ComposerReference[];
  skills: string[];
  tray: AttachmentTray | null;
}

/** Posts a message from the box; false keeps it there. */
type Post = (input: TaskInputPart[], goal: null, sent: SentDraft) => Promise<boolean>;

export interface ChatInputProps {
  /** `"subagent"` is a child's box: text and Skills only, its model fixed. */
  variant?: "session" | "subagent";
  status: SessionStatus;

  // —— Sending ——
  /** With `goal`, the text is the objective (budget -1: no limit). */
  onSend: (
    input: TaskInputPart[],
    goal: { budget: number } | null,
    sent: SentDraft,
  ) => Promise<boolean>;
  /**
   * Hands a message to the running Agent between two turns. `"not_running"`: the run had just
   * ended, and the whole draft goes out as an ordinary message.
   */
  onSteer?: (
    text: string,
    images: SteerRequest["images"],
    files: SteerRequest["files"],
    sent: SentDraft,
    audio?: string[],
  ) => Promise<"queued" | "not_running" | "failed">;
  /** Sends it once the current run has ended. */
  onQueueFollowUp?: Post;
  /** Stops the run and sends it right after the turn it cut. */
  onInterruptSend?: Post;
  /** Opens a new chat with the `/agent` pick; this conversation gets nothing. */
  onHandoff?: (target: AgentSummary, input: TaskInputPart[], sent: SentDraft) => Promise<boolean>;
  /** Opens a new conversation on the `/model` pick that goes on from this one. */
  onSwitchModel?: (ref: ModelRefDto, input: TaskInputPart[], sent: SentDraft) => Promise<boolean>;
  onStop: () => Promise<void>;
  /** `/compact`; without it the command is not offered. */
  onCompact?: () => Promise<void>;
  /** A message waits for what it needs, or left from another page of this draft: Send says so. */
  sendWaiting?: boolean;
  /** Then: what Send waits for is whether the last message arrived, whose answer was lost. */
  sendChecking?: boolean;

  // —— Messages on their way into the run ——
  /** The subagent panel's: how many inputs the child's stream shows, which ends the queued hint. */
  steeringDeliveredCount?: number;
  /** Steering not delivered yet, one row each over the box. */
  pendingSteering?: readonly PendingSteeringInfo[];
  /** Steering no run delivered: the box takes it back by itself, the way `returned` says. */
  returnedSteering?: PendingSteeringInfo[];
  returned?: ReturnedMessages;
  /** Takes a queued message back; null when it was too late. */
  onRecallSteering?: (steerId: string) => Promise<RecalledMessageResponse | null>;
  onInterruptSteering?: (steerId: string) => Promise<boolean>;
  pendingFollowUps?: readonly WaitingFollowUp[];
  /** The count alone, from a server that doesn't list them. */
  queuedFollowUps?: number;
  onRecallFollowUp?: (followUpId: string) => Promise<RecalledMessageResponse | null>;
  onInterruptFollowUp?: (followUpId: string) => Promise<boolean>;

  // —— Model, thinking level, context ——
  modelRef: ModelRefDto | null;
  models?: ModelInfo[];
  /** While the models have not been read: `/model` waits for them. */
  modelsRead?: ListRead | undefined;
  /** No model is known yet, but one will be: a message may be sent, and `onSend` waits for it. */
  modelsPending?: boolean;
  defaultModel?: ModelRefDto;
  /** A draft's pick. */
  onChangeModel?: (ref: ModelRefDto) => void;
  /** A conversation's: it goes on, on the picked model, once the page has confirmed it. */
  onPickSessionModel?: (ref: ModelRefDto) => void;
  /** A draft's level, written to its Agent: "" for none of its own, null while it is read. */
  thinkingLevel?: string | null;
  onChangeThinkingLevel?: (level: string) => void;
  /** A conversation's level, pinned on the Session. */
  turnThinkingLevel?: string;
  onChangeTurnThinkingLevel?: (level: string, sameUpstream?: boolean) => void;
  contextWindow?: number;
  /** The Agent's compaction threshold, where its settings are at hand. */
  compactionLimit?: number;
  onChangeCompactionLimit?: (maxContextLength: number) => Promise<void>;
  onOpenAgentSettings?: () => void;
  /** A hand-off the provider refused, which has a notice over the box. */
  refusalHandoff?: { occurrence: string; message?: string } | null;
  onShowRefusal?: () => void;
  contextNow: number;
  /** After a compaction, until the next request reports: how full the context is, isn't known. */
  contextStale?: boolean;
  /** Whether the model takes pictures. */
  vision: boolean;
  /** Whether it hears sound; otherwise a sound goes as a file. */
  audio?: boolean;

  // —— Permission ——
  /** Null while it is not known. */
  approvalMode: ApprovalMode | null;
  /** The approval modes on offer, in order. */
  approvalModes: readonly ApprovalMode[];
  sandbox: SessionSandbox;
  onChangePermission: (pick: PermissionPick) => void | Promise<unknown>;
  /** Reads the permission again, after that failed. */
  onReadPermission?: () => void;
  modeSaving: boolean;

  // —— Agents, Skills, modes ——
  agents: AgentSummary[];
  /** While the Agents have not been read: `/agent` waits for them. */
  agentsRead?: ListRead | undefined;
  /** The machine `agents` lives on, for their pictures; null for this server. */
  agentsMachineId?: string | null;
  /** The machine the conversation runs on; null for this server. */
  machineId: string | null;
  currentAgentId?: string;
  /** The Skills of the Agent as last answered, and whose answer that is and how old. */
  skills: SkillMetadataItem[];
  skillsAnswer?: SkillsAnswer;
  onSkillsChange?: (names: string[], steering?: string[]) => void;
  /** Whether the Agent has the plugin a goal needs; without it nothing is checked. */
  goalPlugin?: GoalPluginGate | null;
  /** The modes a message can be sent in; a goal takes none. */
  switches?: ComposerSwitches;

  // —— The draft: read once as the box opens, reported as it changes ——
  sessionId?: string;
  draftUploads?: DraftUploads;
  initialText?: string;
  /** Not called for the text that leaves with a sent message. */
  onTextChange?: (text: string, editedAt?: number) => void;
  initialSkills?: string[];
  /** Those of them picked for the running Task. */
  initialSteeringSkills?: string[] | undefined;
  initialGoal?: DraftGoal | undefined;
  onGoalChange?: (goal: DraftGoal | undefined) => void;
  initialHandoffTargetId?: string;
  onHandoffTargetChange?: (agentId: string | null) => void;
  initialPendingModelRef?: ModelRefDto;
  onPendingModelChange?: (ref: ModelRefDto | null) => void;
  /** A message still in the box that the conversation has: it leaves, and the page is told. */
  alreadySent?: SendingMark | null;
  onAlreadySent?: (sent: SentDraft) => void;
  /** The box goes off the page: true takes over what is attached, uploads in flight included. */
  onLeaveTray?: (tray: AttachmentTray) => boolean;
  /** The messages sent here before, oldest first, for the arrow keys. */
  history?: string[];

  // —— The box on its page ——
  controlRef?: RefObject<ComposerControl | null>;
  /** Takes the keyboard whenever it comes on screen (composer-autofocus.ts). */
  autoFocus?: boolean;
  /** The home page gives a long draft more room. */
  resizableDraft?: boolean;
  /** Where the message goes, at the start of the row under the box. */
  details?: ReactNode;
  /** That row keeps its room, empty, until its words are there. */
  detailsRead?: boolean;
  /** What stands in the box's place while the conversation can't be written to. */
  cover?: ((drafted: boolean) => ReactNode) | null;
}
