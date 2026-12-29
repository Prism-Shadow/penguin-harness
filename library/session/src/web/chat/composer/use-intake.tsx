/** How files get into the box: from the "+" menu, by paste and by drop. */
import { useRef, type ClipboardEvent, type ReactNode } from "react";
import { toast } from "@prismshadow/penguin-kit";
import {
  S,
  TEXT_ONLY_BOX,
  isImageFile,
  isLongPaste,
  isPhotoFile,
  longPasteFileName,
  readPaste,
  splitDroppedFiles,
  useAuth,
  useUploadOriginal,
  type AttachmentTray,
  type IntakeContext,
} from "@prismshadow/penguin-web/internal";

import { splitAudioClips } from "../audio-clips";
import { FileDropZone } from "../drop-zone";
import { refusalText } from "./staged-files";

export function useIntake({
  tray,
  machineId,
  audio,
  goalOn,
  isSubagent,
}: {
  tray: AttachmentTray;
  machineId: string | null;
  /** The model hears sound: a clip stays here and goes to it as one. */
  audio: boolean;
  /** A goal takes pictures and sounds, but no files. */
  goalOn: boolean;
  /** A subagent's box takes text only. */
  isSubagent: boolean;
}) {
  const { uploadLimits: limits } = useAuth();
  const quality = useUploadOriginal() ? "original" : "normalized";
  const refuse: IntakeContext["refuse"] = (refusal) => void toast.error(refusalText(refusal));
  const intake: IntakeContext = { server: machineId, limits, refuse, quality };
  const addImages = (picked: File[]) => {
    const images = picked.filter(isImageFile);
    if (images.length > 0) tray.addImages(images, intake);
  };
  const addFiles = (picked: File[]) => {
    const { clips, rest } = audio ? splitAudioClips(picked) : { clips: [], rest: picked };
    for (const { file, mime } of clips) tray.addAudio(file, mime);
    if (rest.length === 0) return;
    if (goalOn) toast.info(S.chat.dropFilesGoalHint);
    else tray.addFiles(rest, intake);
  };
  const addDropped = (dropped: File[]) => {
    const { images, files } = splitDroppedFiles(dropped);
    addImages(images);
    addFiles(files);
  };

  const imageInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Outside the "+" menu, which takes its entries away as one is picked.
  const inputs: ReactNode = (
    <>
      <input
        ref={imageInput}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={({ target }) => {
          addImages([...(target.files ?? [])]);
          target.value = "";
        }}
      />
      <input
        ref={fileInput}
        type="file"
        multiple
        disabled={goalOn}
        className="hidden"
        onChange={({ target }) => {
          // On a phone this entry opens the camera too: a photo is prepared as a picture is.
          const picked = [...(target.files ?? [])];
          addImages(picked.filter((f) => isPhotoFile(f)));
          addFiles(picked.filter((f) => !isPhotoFile(f)));
          target.value = "";
        }}
      />
    </>
  );

  return {
    /** The drop zone over the conversation, and the file dialogs' inputs. */
    dropZone: isSubagent ? null : <FileDropZone onFiles={addDropped} />,
    inputs,
    pickImages: () => imageInput.current?.click(),
    pickFiles: () => fileInput.current?.click(),
    onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => {
      const paste = readPaste(e.clipboardData);
      if (paste.kind === "files") {
        e.preventDefault();
        if (isSubagent) return TEXT_ONLY_BOX.onFilesRejected();
        if (paste.refused.length > 0) toast.error(S.chat.pasteRefused([...paste.refused]));
        addDropped([...paste.files]);
        return;
      }
      // A whole log in the box would slow down every key after it: it goes along as a file, where
      // the message can take one.
      const pasted = e.clipboardData.getData("text/plain");
      if (isSubagent || goalOn || !isLongPaste(pasted)) return;
      e.preventDefault();
      const name = longPasteFileName(new Date());
      addFiles([new File([pasted], name, { type: "text/plain" })]);
      toast.info(S.chat.longPasteAttached(name));
    },
  };
}
