/**
 * A message box that takes text only (a subagent's conversation, a company channel, the API
 * trial): what was copied as text goes in, and a file pasted or dropped there is refused in words.
 * The kit's PromptInput stages files by default, which such a box neither shows nor sends.
 */
import type { ClipboardEvent } from "react";
import { toastInfo } from "@prismshadow/penguin-ui";
import { readPaste } from "./paste-files";
import { S } from "./strings";

const refuse = () => toastInfo(S.chat.textOnlyBox);

/** For the PromptInput: it stages nothing, and says why a file dropped on it is not taken. */
export const TEXT_ONLY_BOX = { accept: "application/x-penguin-none", onFilesRejected: refuse };

/** For the box's `onPaste`: a paste that is files is refused, any other is left to the box. */
export function refusePastedFiles(event: ClipboardEvent): void {
  if (readPaste(event.clipboardData).kind !== "files") return;
  event.preventDefault();
  refuse();
}
