/**
 * Steering messages sent into the running Task that the agent has not taken in yet, as rows of
 * the queued tray on the composer's top edge (`QueuedTray`) — not as conversation: until it is delivered a steer is a
 * message waiting to go out, and once delivered it appears in the transcript as the person's own
 * bubble, where the agent received it. The tray's row leaves in the same update that adds that
 * bubble (pending-steering.ts in the stream), so the message is never shown twice or not at all.
 *
 * A row says 「排队中」 as plain text, the message cut to one line, the count of its images and
 * files (the server's mirror carries counts only), and its actions, always in view: Interrupt
 * sends it now, Recall takes it back into the composer, Copy copies its text. A `[use_skills]`
 * block reads as the slash commands that picked the Skills (`/name`), as it was typed.
 */
import {
  CopyButton,
  GlyphIcon,
  ICONS,
  InlineIconButton,
  QueuedRow,
  QueuedRowAction,
  QueuedTray,
} from "@prismshadow/penguin-ui";
import { S, parseSkillsMessage } from "@prismshadow/penguin-web/internal";
import type { PendingSteeringInfo } from "@prismshadow/penguin-server/api";

/** What a queued row offers; each action is left out when its handler is. */
export interface QueuedSteeringActions {
  /** Stops the run and sends this message right after the turn it cut. */
  onInterrupt?: (steerId: string) => void;
  /** Takes the message back into the composer for editing. */
  onRecall?: (steerId: string) => void;
  /** A recall or an interrupt is in flight: the actions wait. */
  disabled?: boolean;
}

/** A queue row carries counts so the UI does not need the attachment bytes. */
export function attachmentCounts(
  p: Pick<PendingSteeringInfo, "images" | "audio" | "files">,
): string {
  const parts: string[] = [];
  if (p.images > 0) parts.push(S.chat.imagesInMessage(p.images));
  if (p.audio) parts.push(S.chat.audioInMessage(p.audio));
  if (p.files > 0) parts.push(S.chat.filesInMessage(p.files));
  return parts.join(" · ");
}

/** The row's words: the Skills it picked as their slash commands, then what was written. */
function rowText(text: string): { line: string; written: string } {
  const skills = parseSkillsMessage(text);
  if (!skills) return { line: text, written: text };
  const commands = skills.skills.map((name) => `/${name}`).join(" ");
  return { line: skills.rest ? `${commands} ${skills.rest}` : commands, written: skills.rest };
}

export function QueuedSteering({
  items,
  onInterrupt,
  onRecall,
  disabled = false,
}: { items: readonly PendingSteeringInfo[] } & QueuedSteeringActions) {
  if (items.length === 0) return null;
  return (
    <QueuedTray label={S.chat.steerQueuedList}>
      {items.map((p) => {
        const { line, written } = rowText(p.text);
        return (
          <QueuedRow
            key={p.id}
            status={S.chat.steerQueued}
            text={line}
            meta={attachmentCounts(p)}
            actions={
              <>
                {onInterrupt && (
                  <QueuedRowAction
                    data-tooltip={S.chat.interruptQueuedTitle}
                    disabled={disabled}
                    onClick={() => onInterrupt(p.id)}
                  >
                    {S.chat.interruptQueued}
                  </QueuedRowAction>
                )}
                {onRecall && (
                  <InlineIconButton
                    label={S.chat.recallQueued}
                    disabled={disabled}
                    onClick={() => onRecall(p.id)}
                  >
                    <GlyphIcon d={ICONS.undo} size={13} />
                  </InlineIconButton>
                )}
                {written.trim() !== "" && (
                  <CopyButton text={written} label={S.chat.copyMessage} size="sm" />
                )}
              </>
            }
          />
        );
      })}
    </QueuedTray>
  );
}
