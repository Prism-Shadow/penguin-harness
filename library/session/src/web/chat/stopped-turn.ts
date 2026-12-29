/**
 * The message a stopped run still holds, which "Edit" puts back into the message box: the nearest
 * one of the person's above the marker, as long as every Task on the way up was unfinished too. A
 * Task that was completed in between means that the held input is another. What nobody typed has
 * nothing to edit.
 */
import {
  S,
  parseSkillsMessage,
  routedUrl,
  splitAttachments,
} from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

import {
  parseBackgroundTaskDoneMessage,
  parseHandoffMessage,
  parseModelSwitchMessage,
  parseScheduledMessage,
} from "./agent-handoff";
import { parseOrgTriggerMessage } from "./org-trigger";

/** The message that opened a stopped run, as it was sent. */
export interface StoppedMessage {
  /** The text the person sent, with the Skills block and the attachment lines taken out. */
  text: string;
  /** Its images, at the addresses the transcript shows them from (inline, or routed references). */
  images: string[];
  /** Its attached files: their scratchpad paths on the Session's server. */
  files: string[];
  /** The Skills it was sent with. */
  skills: string[];
}

/** The lines a run ends on: after one of these, the Task's input is still held. */
function endsUnfinished(item: ChatItem | undefined): boolean {
  return (
    item?.kind === "abort" ||
    item?.kind === "llm_error" ||
    (item?.kind === "reconnect" && item.gaveUp === true)
  );
}

/** The message the stop marker at `at` holds, or null. */
export function stoppedTurnMessage(items: readonly ChatItem[], at: number): StoppedMessage | null {
  // The turn cap's 「[已停止]」 ends a Task that ran to its limit, not one the person stopped.
  const marker = items[at];
  if (marker?.kind !== "abort" || marker.errorCode === "max_turns") return null;
  // A prompt's images arrive as items right behind its text, so they are met first.
  const images: string[] = [];
  const imagesAlone = (): StoppedMessage => ({ text: "", images, files: [], skills: [] });
  for (let i = at - 1; i >= 0; i--) {
    const item = items[i]!;
    if (item.kind === "user_image") {
      images.unshift(routedUrl(item.imageUrl));
      continue;
    }
    if (images.length > 0) {
      // The images belong to the text before them when that text is a prompt the person wrote
      // (the transcript's own rule, MessageItems' takesImages); otherwise they were sent alone.
      if (item.kind === "user_text" && item.sender !== "harness" && writtenBody(item.text)) {
        return sentMessage(item.text, images);
      }
      return imagesAlone();
    }
    if (item.kind === "task_stats") {
      // A Task ended here (its stats row follows the line it ended on): walk on only if that
      // line leaves its input held.
      if (!endsUnfinished(items[i - 1])) return null;
      continue;
    }
    if (item.kind !== "user_text") continue;
    return item.sender === "harness" ? null : sentMessage(item.text, []);
  }
  return images.length > 0 ? imagesAlone() : null;
}

/** Whether a user text is one the transcript draws as a prompt (not a banner of its own). */
function writtenBody(raw: string): boolean {
  return !(
    parseHandoffMessage(raw) ||
    parseModelSwitchMessage(raw) ||
    parseBackgroundTaskDoneMessage(raw)
  );
}

/** What a person sent, read back from its text; null when nobody typed it. */
function sentMessage(raw: string, following: string[]): StoppedMessage | null {
  if (!writtenBody(raw) || parseOrgTriggerMessage(raw) || parseScheduledMessage(raw)) return null;
  const skills = parseSkillsMessage(raw);
  const { text, images, files } = splitAttachments(skills ? skills.rest : raw);
  const names = skills?.skills ?? [];
  // A Skills-only send carried the composer's own line in place of a body; nobody typed it.
  const typed = names.length > 0 && text === S.chat.skillsAutoMessage(names) ? "" : text;
  // The text's lines name the images; only a Trace from before that has them as items alone.
  const shown = images.length > 0 ? images : following;
  return { text: typed, images: shown, files, skills: names };
}
