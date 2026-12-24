/**
 * The chat module's public face: the drafts interface the sidebar and the session list `@Use`,
 * the new-chat draft's route and cache for the
 * surfaces that seed it (an Agent card, a plugin's quick start, "Create with AI", the Project's
 * chat defaults), the draft storage an organization channel's composer shares, the Skill text
 * helpers, the transcript's follow-the-bottom scroller, which conversations are still in memory,
 * the keyboard for the conversation whose row was pressed and the short Session id.
 */
export { findForkPosition } from "./fork-position";

export { ChatDrafts } from "./iface";
export type { ParkedDraft } from "./iface";
export { DRAFT_SESSION_ID, parkActiveDraft } from "./draft-sessions";
export {
  clearDraft,
  clearDraftChatDefaults,
  clearDraftModelRef,
  draftKey,
  loadDraft,
  saveDraft,
  storedDraft,
} from "./draft-cache";
export { onPageLeave } from "./on-page-leave";
export { afterEdit } from "./sent-draft";
export type { DraftCache, DraftStorage } from "./draft-cache";
export { hasUnsentDraft, prepareNewChatDraft } from "./new-chat";
export { dispatchChatDefaultsChanged } from "./chat-defaults-event";
export type { ChatDefaultsChangedDetail } from "./chat-defaults-event";
export {
  BOOK_ICON,
  filterSkills,
  localizedShortText,
  localizedText,
} from "@prismshadow/penguin-web/internal";
export { createStreamFollow, stickToBottom } from "./stream-follow";
export { isConversationKept } from "./use-session-stream";
export { typeInto } from "./type-ahead";

export { shortSessionId } from "./agent-topology";

export { layoutTopology } from "./agent-topology";
export type { TopologyNode } from "./agent-topology";

export { AgentTopologyView } from "./agent-topology-view";

export { useProjectApps } from "./use-project-apps";

export { draftSessionTitle } from "./draft-sessions";

export type { DraftSessionEntry } from "./draft-sessions";

export { useDraftSessions } from "./draft-sessions";

export { useArrivedDrafts } from "./use-arrived-drafts";

export { sessionDraftKey } from "./draft-cache";

export { removeDraftSession } from "./draft-sessions";

export { APPROVAL_MODES } from "./approval-mode";

export { useNewChat } from "./use-new-chat";

export { STEER_MODE_KEY } from "./steer-mode";

export { HistoryFileLoading } from "./history-loading";

// The transcript's own drawing of its items, for a picture of a conversation (Settings).
export { MessageItems } from "./message-stream";
export type { StreamRenderContext } from "./message-stream";

// A machine's cover for a folder browser on it: the Files panel outside a covered dock, the
// part-files browser and the Workspace picker wait for the machine with the conversation's words.
export { MachineCover } from "./machine-cover";
export type { MachineCoverReading } from "./machine-cover";
export { machineAway } from "./machine-away";
export { useMachineReach } from "./machine-reach";
export type { MachineReach } from "./machine-reach";
