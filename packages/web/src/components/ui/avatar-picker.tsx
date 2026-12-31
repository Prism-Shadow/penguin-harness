/**
 * The two controls every avatar's settings have (the kit's `FileUpload` trigger and a `Button`,
 * with an `AlertDialog` before the reset), in the order a person's profile row set them:
 * Change avatar — a picked file is decoded, its square chosen in the crop dialog, and the crop
 * encoded and stored on confirm — then Restore default, which removes the picture once it is
 * confirmed: it deletes the uploaded picture, and only a fresh upload brings it back. One picker for
 * a person's own avatar, an employee's and an Agent's own, since all three are stored by the same
 * rule (lib/avatar-image.ts encodes for it). The caller draws the preview beside it and puts the
 * picker next to it with no wrapper: the buttons are one group of their own (`avatar-actions`)
 * that takes the rest of the row and wraps inside itself, so where they do not fit on one line
 * both start on the same edge beside the preview, never one beside it and one under it.
 *
 * The picker owns the choice, not the write. The caller hands it `save` and runs every write
 * through its own `run`, so the busy window and the failure's words are the page's: a write here
 * and one beside it (a nickname, an employee's name) are never in flight together. The encode
 * runs inside that window as well as the request — it redraws the image, which for a phone
 * photograph is long enough to click twice through — and the crop dialog stays open, held still,
 * until the write answers. Nothing is applied optimistically: the preview shows what is stored.
 */
import { useState, type ReactNode } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  FileUpload,
  FileUploadTrigger,
} from "@prismshadow/penguin-kit";
import {
  avatarDataUrlFromImage,
  loadAvatarImage,
  releaseAvatarImage,
  type AvatarCrop,
} from "../../lib/avatar-image";
import { S } from "../../lib/strings";
import { AvatarCropDialog } from "./avatar-crop-dialog";

/** What the picker offers — the three formats the server stores, spelled the way `accept` wants. */
const AVATAR_ACCEPT = "image/png,image/jpeg,image/webp";

/** The picker holds no files of its own: each pick goes straight to the crop dialog. */
const NO_FILES: File[] = [];

export interface AvatarPickerProps {
  /** A picture is stored: Restore default is live only then. */
  hasPicture: boolean;
  /** A write is in flight — this picker's or one beside it: the controls and the crop dialog hold still. */
  busy: boolean;
  /** Runs one write inside the caller's busy window; resolves once it is over, however it ended. */
  run: (work: () => Promise<void>) => Promise<void>;
  /** Stores the picture (a data URL), or removes it with `null`. */
  save: (avatar: string | null) => Promise<void>;
  /**
   * Why a picked file cannot become an avatar — it would not decode, or would not fit the cap —
   * and `null` as a new file is picked, clearing what was said before.
   */
  onError: (message: string | null) => void;
  /** The buttons' size: a settings row's own actions are `sm`, a form's the default. */
  size?: "default" | "sm";
  /** Drawn after the buttons, in their group: the caller's progress mark for the write. */
  children?: ReactNode;
}

export function AvatarPicker({
  hasPicture,
  busy,
  run,
  save,
  onError,
  size = "default",
  children,
}: AvatarPickerProps) {
  /** The picked image, decoded and waiting for its crop to be chosen. */
  const [cropping, setCropping] = useState<HTMLImageElement | null>(null);
  const [confirming, setConfirming] = useState(false);

  const endCrop = (): void => {
    if (cropping !== null) releaseAvatarImage(cropping);
    setCropping(null);
  };

  const onPickFile = (files: File[]): void => {
    const file = files[0];
    if (file === undefined) return;
    onError(null);
    loadAvatarImage(file).then(setCropping, () => onError(S.profile.avatarUnreadable));
  };

  const onCropped = (crop: AvatarCrop): void => {
    const image = cropping;
    if (image === null) return;
    void run(async () => {
      const dataUrl = avatarDataUrlFromImage(image, crop);
      if (dataUrl === null) {
        onError(S.profile.avatarTooLarge);
        return;
      }
      await save(dataUrl);
    }).finally(endCrop);
  };

  const restore = (): void => void run(() => save(null));
  const restoreLabel = S.profile.restoreDefaultOf(S.profile.avatar);

  return (
    <div data-slot="avatar-actions" className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      {/* The kit's FileUpload around its trigger: a click browses, and a picture dropped on the
          button is taken the same way. A file of another type is said to be unreadable. */}
      <FileUpload
        className="contents"
        accept={AVATAR_ACCEPT}
        disabled={busy}
        value={NO_FILES}
        onValueChange={onPickFile}
        onFileReject={() => onError(S.profile.avatarUnreadable)}
      >
        <FileUploadTrigger render={<Button variant="outline" size={size} className="shrink-0" />}>
          {S.profile.changeAvatar}
        </FileUploadTrigger>
      </FileUpload>
      <Button
        variant="outline"
        size={size}
        className="shrink-0"
        aria-label={restoreLabel}
        disabled={busy || !hasPicture}
        onClick={() => setConfirming(true)}
      >
        {S.profile.restoreDefault}
      </Button>
      {children}
      <AvatarCropDialog image={cropping} busy={busy} onCancel={endCrop} onConfirm={onCropped} />
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{restoreLabel}</AlertDialogTitle>
            <AlertDialogDescription>{S.profile.avatarResetConfirm}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{S.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirming(false);
                restore();
              }}
            >
              {S.profile.restoreDefault}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
