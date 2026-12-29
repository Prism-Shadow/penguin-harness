/**
 * What a person wrote in a message, without the blocks and lines around it: the same steps as
 * message-item.tsx takes, for the recall list and the outline.
 */
import {
  parseBackgroundTaskDoneMessage,
  parseHandoffMessage,
  parseModelSwitchMessage,
  parseScheduledMessage,
} from "./agent-handoff";
import { parseSkillsMessage, splitAttachments } from "@prismshadow/penguin-web/internal";
import { parseOrgTriggerMessage } from "./org-trigger";

export interface UserMessageBody {
  /** What remains once protocol blocks and attachment lines are stripped: the text the user wrote (trimmed; may be empty for e.g. an image-only message). */
  body: string;
  /** True when the message was injected by a scheduled-task trigger rather than typed into the composer. */
  scheduled: boolean;
  /** True when the organization scheduler injected the message (an `[org_trigger]` block): a work run's input, never typed. */
  orgTrigger?: boolean;
  /**
   * `body` is then the report of a background task: a title for its turn, but nothing the person
   * typed.
   */
  backgroundDone?: boolean;
}

/** Null for a block that only says where the conversation came from. */
export function parseUserMessageBody(raw: string): UserMessageBody | null {
  if (parseHandoffMessage(raw) || parseModelSwitchMessage(raw)) return null;
  // Same position as MessageItem's chain: a completion notice renders as a banner and
  // carries no goal/scheduled/skills blocks — the report text is all there is.
  const backgroundDone = parseBackgroundTaskDoneMessage(raw);
  if (backgroundDone) {
    return { body: backgroundDone.rest.trim(), scheduled: false, backgroundDone: true };
  }
  const orgTrigger = parseOrgTriggerMessage(raw);
  const afterOrgTrigger = orgTrigger ? orgTrigger.rest : raw;
  const scheduled = parseScheduledMessage(afterOrgTrigger);
  const afterScheduled = scheduled ? scheduled.rest : afterOrgTrigger;
  const skills = parseSkillsMessage(afterScheduled);
  const { text } = splitAttachments(skills ? skills.rest : afterScheduled);
  return {
    body: text.trim(),
    scheduled: scheduled !== null,
    ...(orgTrigger !== null ? { orgTrigger: true } : {}),
  };
}
