/**
 * Queue recall (`Alt+Up`) over the server's withdrawal endpoints (`DELETE /follow-ups/:id` and
 * `DELETE /steer/:id`), preserving any in-progress draft text.
 */
import type {
  PendingFollowUpInfo,
  PendingSteeringInfo,
  RecalledMessageResponse,
} from "@prismshadow/penguin-server/api";
import { ApiError, resolveLanguage, type ServerClient } from "@prismshadow/penguin-server/cli";
import type { ScreenLocale } from "./screen/types.js";

const enc = encodeURIComponent;

export type QueueRecallOutcome =
  | { readonly status: "empty" }
  | {
      readonly status: "recalled";
      readonly kind: "followup" | "steer";
      readonly id: string;
      readonly text: string;
    }
  | { readonly status: "already_started" }
  | { readonly status: "error"; readonly message: string };

function formatAttachmentKind(hasImages: boolean, hasFiles: boolean, locale: ScreenLocale): string {
  if (locale === "zh") {
    if (hasImages && hasFiles) return "图片和文件附件";
    return hasImages ? "图片" : "文件附件";
  }
  if (hasImages && hasFiles) return "images and file attachments";
  return hasImages ? "images" : "file attachments";
}

function unrecallableReason(
  item: PendingFollowUpInfo | PendingSteeringInfo,
  locale: ScreenLocale,
): string | null {
  const hasImages = item.images > 0;
  const hasFiles = item.files > 0;
  const hasAttachments = hasImages || hasFiles;
  const isInterrupt = "interrupt" in item && item.interrupt === true;

  if (!hasAttachments && !isInterrupt) return null;

  if (isInterrupt && hasAttachments) {
    const attachments = formatAttachmentKind(hasImages, hasFiles, locale);
    return locale === "zh"
      ? `最新排队消息是包含${attachments}的中断消息，TUI 无法完整还原。请在 Web App 中撤回，或等待其执行。`
      : `The latest queued message is a pending interrupt with ${attachments}, which the text-only TUI cannot restore. Recall it in the Web App or let it run.`;
  }
  if (isInterrupt) {
    return locale === "zh"
      ? "最新排队消息是待执行的中断消息，TUI 无法保留中断状态重新排队。请在 Web App 中撤回，或等待其执行。"
      : "The latest queued message is a pending interrupt, which the TUI cannot re-queue. Recall it in the Web App or let it run.";
  }
  const attachments = formatAttachmentKind(hasImages, hasFiles, locale);
  return locale === "zh"
    ? `最新排队消息包含${attachments}，TUI 仅支持纯文本，无法完整还原。请在 Web App 中撤回或编辑。`
    : `The latest queued message includes ${attachments}, which the text-only TUI cannot restore. Recall it in the Web App instead.`;
}

/**
 * Withdraws the most recently queued item (last follow-up first, else last pending steering)
 * from the server so the composer can restore it for editing.
 *
 * Refuses without issuing a `DELETE` request when the selected entry carries images/files or is a
 * pending interrupt, so the text-only TUI cannot destructively drop cross-client queue metadata.
 */
export async function recallLastQueuedMessage(
  client: ServerClient,
  sessionId: string,
  queues: {
    readonly pendingFollowUps: readonly PendingFollowUpInfo[];
    readonly pendingSteering: readonly PendingSteeringInfo[];
  },
  locale?: ScreenLocale,
): Promise<QueueRecallOutcome> {
  const lastFollowUp = queues.pendingFollowUps.at(-1);
  const lastSteer = queues.pendingSteering.at(-1);
  if (lastFollowUp === undefined && lastSteer === undefined) {
    return { status: "empty" };
  }

  const kind: "followup" | "steer" = lastFollowUp !== undefined ? "followup" : "steer";
  const selected = lastFollowUp !== undefined ? lastFollowUp : lastSteer!;
  const refusal = unrecallableReason(selected, locale ?? resolveLanguage());
  if (refusal !== null) {
    return { status: "error", message: refusal };
  }

  const id = selected.id;
  const endpoint =
    kind === "followup"
      ? `/api/sessions/${enc(sessionId)}/follow-ups/${enc(id)}`
      : `/api/sessions/${enc(sessionId)}/steer/${enc(id)}`;

  try {
    const recalled = await client.request<RecalledMessageResponse>("DELETE", endpoint);
    return { status: "recalled", kind, id, text: recalled.text };
  } catch (err) {
    if (
      err instanceof ApiError &&
      err.status === 409 &&
      (err.code === "follow_up_started" || err.code === "not_pending")
    ) {
      return { status: "already_started" };
    }
    return { status: "error", message: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Merges a recalled message into the current editor draft without discarding text the user has
 * already started composing.
 */
export function mergeRecalledDraft(recalledText: string, currentDraft: string): string {
  if (currentDraft.trim().length === 0) return recalledText;
  if (recalledText.trim().length === 0) return currentDraft;
  return `${recalledText}\n${currentDraft}`;
}
