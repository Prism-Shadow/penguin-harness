/**
 * The host's end of an app page's audio. The page's end is the script the server writes first
 * into every page it serves (`@prismshadow/penguin-library-http/page-audio`), in the page and in
 * every frame inside it; the two speak two `postMessage` records:
 *
 * - `{ type: "penguin:audio", audible }`, from the page: whether it, or any frame inside it, is
 *   sounding. Sent when the page starts and on every change.
 * - `{ type: "penguin:audio-mute", muted }`, to the page: the app's mute, answered to every report
 *   and sent again whenever it changes. The page passes it on to its own frames.
 *
 * A report counts only when it comes from the frame the host reads for and from this origin; an
 * unknown type or a field of the wrong shape is ignored. A page served without the script never
 * reports, so its app shows no speaker and muting it changes nothing.
 */
import { useEffect, type RefObject } from "react";
import {
  forgetFrameSound,
  isAppMuted,
  reportFrameSound,
  subscribeAppMuted,
  useMutedAppsRead,
} from "./app-audio";

export const AUDIO_REPORT_MESSAGE = "penguin:audio";
export const AUDIO_MUTE_MESSAGE = "penguin:audio-mute";

/** Whether `event` is `frame`'s report that it sounds (true) or not (false); null for anything else. */
export function audioReportOf(
  event: Pick<MessageEvent, "data" | "origin" | "source">,
  frame: Window | null | undefined,
  origin: string,
): boolean | null {
  if (frame === null || frame === undefined || event.source !== frame) return null;
  if (event.origin !== origin) return null;
  const data = event.data as { type?: unknown; audible?: unknown } | null;
  if (data === null || typeof data !== "object" || data.type !== AUDIO_REPORT_MESSAGE) return null;
  return typeof data.audible === "boolean" ? data.audible : null;
}

/** Tells the frame's page whether its app is muted. */
export function postAudioMute(frame: Window | null | undefined, muted: boolean, origin: string) {
  try {
    frame?.postMessage({ type: AUDIO_MUTE_MESSAGE, muted }, origin);
  } catch {
    // The frame is gone or navigated elsewhere; nothing to tell.
  }
}

/**
 * Hears one frame of an app — `appKey` in `projectId` — about its sound, and keeps its page told
 * of the app's mute. Nothing is heard or told without both.
 */
export function useFrameAudio(
  frame: RefObject<HTMLIFrameElement | null>,
  projectId: string | null,
  appKey: string | null,
): void {
  useMutedAppsRead(projectId !== null && appKey !== null);
  useEffect(() => {
    if (projectId === null || appKey === null) return;
    const origin = window.location.origin;
    // This frame's stand-in among the app's frames: an app sounds while any of them does.
    const token = {};
    const tell = (muted: boolean) => postAudioMute(frame.current?.contentWindow, muted, origin);
    const onMessage = (event: MessageEvent) => {
      const audible = audioReportOf(event, frame.current?.contentWindow, origin);
      if (audible === null) return;
      reportFrameSound(token, projectId, appKey, audible);
      tell(isAppMuted(projectId, appKey));
    };
    window.addEventListener("message", onMessage);
    const stop = subscribeAppMuted(projectId, appKey, tell);
    return () => {
      window.removeEventListener("message", onMessage);
      stop();
      forgetFrameSound(token);
    };
  }, [frame, projectId, appKey]);
}
