import type { ReactNode } from "react";
import { RefreshCwIcon, XIcon } from "lucide-react";
import type { TaskInputPart } from "@prismshadow/penguin-library-plugin/types";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentProgress,
  AttachmentTitle,
} from "@prismshadow/penguin-kit";
import {
  S,
  type AttachmentTray,
  type IntakeRefusal,
  type TrayFile,
  type TrayImage,
} from "@prismshadow/penguin-web/internal";

/**
 * Staged files, as the box shows them and as a message takes them. They live in an AttachmentTray,
 * where each is made ready and uploaded by itself before the message goes.
 */

/** The toast for a batch the tray did not take all of. */
export function refusalText(refusal: IntakeRefusal): string {
  switch (refusal.kind) {
    case "too_many_images":
      return S.chat.tooManyImages(refusal.max, refusal.dropped);
    case "too_many_files":
      return S.chat.tooManyFiles(refusal.max, refusal.dropped);
    case "too_large":
      return S.chat.attachmentTooLarge(refusal.name, refusal.limitMb);
    case "unreadable":
      return refusal.heic ? S.chat.attachmentHeic : S.chat.attachmentUnreadable;
  }
}

/** A staged tile that is not ready yet: what it is doing, in words, and Retry where one helps. */
interface TileStatus {
  state: "processing" | "uploading" | "error";
  label: string;
  /** How far the upload is, short enough to stand on a picture. */
  percent?: number;
  onRetry?: () => void;
}

/** What a tile says until its file is ready; then nothing. */
export function trayStatus(
  item: TrayImage | TrayFile,
  limitMb: number,
  retry: () => void,
): TileStatus | undefined {
  switch (item.state) {
    case "ready":
      return undefined;
    case "processing":
      return { state: "processing", label: S.chat.attachmentProcessing };
    case "uploading":
      return {
        state: "uploading",
        label: S.chat.attachmentUploading(Math.round(item.progress * 100)),
        percent: Math.round(item.progress * 100),
      };
    case "error": {
      const reason = item.error?.reason;
      if (reason === "unreadable") return { state: "error", label: S.chat.attachmentUnreadable };
      if (reason === "heic") return { state: "error", label: S.chat.attachmentHeic };
      if (reason === "lost") return { state: "error", label: S.chat.attachmentLost };
      if (reason === "too_large") {
        return { state: "error", label: S.chat.attachmentTooLarge(item.name, limitMb) };
      }
      if (reason === "refused") {
        return {
          state: "error",
          label: S.chat.attachmentRefused(item.error?.message ?? ""),
          onRetry: retry,
        };
      }
      return { state: "error", label: S.chat.attachmentUploadFailed, onRetry: retry };
    }
  }
}

/**
 * One staged picture or file. A tile has its final width from the start, so the ones beside it stand
 * still: a picture carries its percent on itself, and only words about a failure stand beside it.
 */
export function StagedTile({
  status,
  media,
  title,
  size,
  removeLabel,
  onRemove,
}: {
  status: TileStatus | undefined;
  media: ReactNode;
  /** A file's name; an image has none on its tile. */
  title?: string;
  size?: string;
  removeLabel: string;
  onRemove: () => void;
}) {
  const line = status?.label ?? size;
  const failed = status?.state === "error";
  return (
    <Attachment
      size="sm"
      state={status?.state ?? "done"}
      // A picture fills its tile with or without a line beside it: the box keeps its height.
      className={`rounded-lg ${title === undefined ? "p-0" : "max-w-60"}`}
    >
      {media}
      {title === undefined && status !== undefined && !failed && (
        <AttachmentProgress
          label={status.label}
          {...(status.percent !== undefined ? { value: status.percent } : {})}
        />
      )}
      {(title !== undefined || failed) && (
        // Clear of the ×, which stands over the tile's corner.
        <AttachmentContent className={title === undefined ? "pe-4" : "min-w-24 pe-2"}>
          {title !== undefined && <AttachmentTitle>{title}</AttachmentTitle>}
          {line !== undefined && (
            <AttachmentDescription
              className={failed ? "text-destructive" : undefined}
              aria-live="polite"
            >
              {line}
            </AttachmentDescription>
          )}
        </AttachmentContent>
      )}
      {status?.onRetry !== undefined && (
        <AttachmentActions>
          <AttachmentAction aria-label={S.chat.retryUpload} onClick={status.onRetry}>
            <RefreshCwIcon />
          </AttachmentAction>
        </AttachmentActions>
      )}
      <AttachmentAction corner aria-label={removeLabel} onClick={onRemove}>
        <XIcon />
      </AttachmentAction>
    </Attachment>
  );
}

/**
 * Adds the staged files `ids` to a message for the server `target`: by their upload where that
 * server has it, else whole.
 */
export async function appendAttachmentParts(
  input: TaskInputPart[],
  tray: AttachmentTray,
  target: string | null,
  ids: readonly string[],
): Promise<void> {
  // Both read the tray now: what is staged while an inline picture is encoded is the next message's.
  const [images, clips, files] = await Promise.all([
    tray.imageParts(target, ids),
    tray.audioParts(ids),
    tray.fileParts(target, ids),
  ]);
  for (const part of images) input.push({ type: "image_url", ...part });
  for (const dataUrl of clips) input.push({ type: "audio", dataUrl });
  for (const part of files) input.push({ type: "file", ...part });
}
