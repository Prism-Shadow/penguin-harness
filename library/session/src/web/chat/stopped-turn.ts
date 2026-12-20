/**
 * The message a stopped run still holds: what 「[修改]」 on the stop marker puts back in the
 * composer.
 *
 * A stop leaves the unfinished turn's input held (the same input Retry sends again), and that
 * input began with a message the person sent. It is the nearest user message above the marker,
 * provided every Task passed on the way up was unfinished too — ended by a stop marker, an
 * error line or a retry ladder that gave up. A Task that completed in between means the held
 * input is not that message (a compaction stopped after a finished reply holds none of it), and
 * a run opened by something nobody typed — a hook's continue, a goal round, a schedule, an
 * organization trigger, a background notice, a hand-off's source block — has nothing to edit.
 *
 * The message comes back the way the transcript draws it: the text the person sent (the
 * references they staged already rode it as text), its images, its attached files and the
 * Skills it was sent with. Reading the images' and files' bytes is stopped-turn-content.ts's.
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

/**
 * The message the stop marker at `at` holds, or null when there is none to edit (see the
 * module header for the rule).
 */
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
      // (the transcript's own rule, MessageItems' takesImages); external IM messages and
      // harness inputs are never editable in the local composer.
      if (item.kind === "user_text" && item.externalMessage !== undefined) return null;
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
    if (item.externalMessage !== undefined) return null;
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

/**
 * A person's user text read back into what they sent, with the images that followed it, or null
 * when it was not typed: a source block (a hand-off, a model switch, a background notice, an
 * organization trigger, a schedule).
 */
function sentMessage(raw: string, following: string[]): StoppedMessage | null {
  if (!writtenBody(raw) || parseOrgTriggerMessage(raw) || parseScheduledMessage(raw)) return null;
  const skills = parseSkillsMessage(raw);
  const { text, images, files } = splitAttachments(skills ? skills.rest : raw);
  const names = skills?.skills ?? [];
  // A Skills-only send carried the composer's own line in place of a body; nobody typed it.
  const typed = names.length > 0 && text === S.chat.skillsAutoMessage(names) ? "" : text;
  // The transcript's rule (SentMessage): a message whose text names its images by path line has
  // image items too, references to the same files, so only the lines count; a Trace written
  // before every image got a line has the items alone.
  const shown = images.length > 0 ? images : following;
  return { text: typed, images: shown, files, skills: names };
}
