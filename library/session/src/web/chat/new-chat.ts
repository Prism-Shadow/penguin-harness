/**
 * What every "New chat" entry point starts: the sidebar's pinned button, its header button and
 * group-header "+", the collapsed rail, the chat page's empty state, an Agent card and a plugin's
 * quick start all land on the new-chat draft (/chat/new) through the two rules here.
 *
 * Where a draft field comes from, highest first: what the entry point names in route state (an
 * Agent group's or card's Agent, a Workspace group's path), then the Project's new-chat defaults
 * (`[default_chat]`), then the built-in fallback. A generic "New chat" names nothing, so it
 * starts on the defaults. A selection an abandoned, text-less draft left in the active slot is
 * not a source: prepareNewChatDraft releases it first, or the leftover of one "+" click would
 * stand in for the Project's defaults on every later "New chat".
 */
import type { AgentSummary, ChatDefaultsDto } from "@prismshadow/penguin-server/api";
import {
  hasDraftUploads,
  isConversationAgent,
  pickDefaultAgent,
} from "@prismshadow/penguin-web/internal";

import {
  clearDraft,
  draftKey,
  loadDraft,
  saveDraft,
  type DraftCache,
  type DraftStorage,
} from "./draft-cache";

import { parkActiveDraft } from "./draft-sessions";

/**
 * The Agent a new conversation starts on when nothing names one: the Project's new-chat default
 * while it still names an Agent of this Project, else the built-in `default_agent`, else the
 * first Agent. Null only for an empty list.
 */
export function newChatAgentId(
  agents: readonly AgentSummary[],
  defaults: ChatDefaultsDto,
): string | null {
  const preferred = defaults.agentId;
  if (
    preferred !== undefined &&
    agents.some((a) => a.agentId === preferred && isConversationAgent(a))
  )
    return preferred;
  return pickDefaultAgent(agents)?.agentId ?? null;
}

/** A sent or abandoned empty composer starts afresh on the current Project defaults. */
export function hasUnsentDraft(user: string, project: string): boolean {
  const draft = loadDraft(draftKey(user, project));
  return !!draft.text?.trim() || hasDraftUploads(user, project);
}

/**
 * Clears the active new-chat slot for an entry point about to navigate to it: typed text is
 * parked as a draft conversation (parkActiveDraft), then the slot is rewritten to the two things
 * a new chat carries over, the model (as after any park or send) and staged skills. Everything
 * else a text-less draft left there is released: its Agent / Workspace / approval-mode
 * selections, so the draft seeds them afresh. The slot is rebuilt from what stays rather than
 * stripped of what goes, so a field the cache gains later starts released too. `files`: files
 * wait there (draftUploadsWait) that have to be parked without words too, for a caller that brings
 * its own. Returns the parked entry's id, or null when
 * nothing was parked.
 */
export function prepareNewChatDraft(
  userId: string,
  projectId: string,
  storage?: DraftStorage,
  options: { files?: boolean } = {},
): string | null {
  const parked = parkActiveDraft(userId, projectId, storage, options);
  const key = draftKey(userId, projectId);
  const { modelRef, skills, v } = loadDraft(key, storage);
  const kept: DraftCache = v ? { v } : {};
  if (modelRef) kept.modelRef = modelRef;
  if (skills) kept.skills = skills;
  if (kept.modelRef || kept.skills) saveDraft(key, kept, storage);
  else clearDraft(key, storage);
  return parked;
}

/** The same slot with `text` waiting in it, unsent: what was typed in a conversation that has gone. */
export function prepareNewChatWithText(
  userId: string,
  projectId: string,
  text: string,
  storage?: DraftStorage,
): void {
  prepareNewChatDraft(userId, projectId, storage);
  const key = draftKey(userId, projectId);
  saveDraft(key, { ...loadDraft(key, storage), text }, storage);
}
