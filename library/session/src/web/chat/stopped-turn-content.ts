/**
 * The images and files of a stopped message as bytes, as the message box takes them: the transcript
 * has only references to them, which no new message can carry. They are read from the machine of
 * the Session; one that can't be read any more is left out.
 */
import type { RecalledMessageResponse } from "@prismshadow/penguin-server/api";
import { attachedFileUrl, attachmentFileName } from "@prismshadow/penguin-web/internal";

import { splitAudioClips } from "./audio-clips";
import type { StoppedMessage } from "./stopped-turn";

/** A stopped message ready for the composer: a recalled message's content and its Skills. */
export interface RestoredMessage extends RecalledMessageResponse {
  skills: string[];
}

/** Reapply the current model's file intake rules when editing an interrupted message. */
export async function readStoppedMessage(
  message: StoppedMessage,
  audioInput = false,
): Promise<RestoredMessage> {
  const [images, files] = await Promise.all([
    Promise.all(
      message.images.map(async (src) =>
        carriedAsIs(src) ? src : (await readAttachment(src))?.dataUrl,
      ),
    ),
    Promise.all(
      message.files.map(async (path) => {
        const url = attachedFileUrl(path);
        const attachment = url === null ? null : await readAttachment(url);
        return attachment === null ? null : { name: attachmentFileName(path), ...attachment };
      }),
    ),
  ]);
  const present = files.filter((file) => file !== null);
  const { clips, rest } = audioInput ? splitAudioClips(present) : { clips: [], rest: present };
  return {
    text: message.text,
    images: images.filter((src) => src !== undefined),
    ...(clips.length ? { audio: clips.map(({ file }) => file.dataUrl) } : {}),
    files: rest.map(({ name, dataUrl }) => ({ fileName: name, dataUrl })),
    skills: message.skills,
  };
}

/** An address a message carries as it is: inline bytes, or a web image the person linked. */
function carriedAsIs(src: string): boolean {
  return /^(data:|https?:\/\/)/i.test(src);
}

/** The bytes at an app URL as a `data:` URL, or null when they cannot be read. */
async function readAttachment(url: string) {
  try {
    const res = await fetch(url, { credentials: "same-origin" });
    if (!res.ok) return null;
    const type =
      res.headers.get("content-type")?.split(";")[0]?.trim() || "application/octet-stream";
    const bytes = new Uint8Array(await res.arrayBuffer());
    return { type, size: bytes.byteLength, dataUrl: `data:${type};base64,${base64(bytes)}` };
  } catch {
    return null;
  }
}

/** Base64 of the bytes, in chunks so a large file does not overflow the argument list. */
function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
