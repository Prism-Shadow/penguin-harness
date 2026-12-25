/**
 * A video or an audio file played in place, video in the kit's player, audio in the browser's — the Files panel's
 * preview and the read-only file browser draw it.
 *
 * The player streams from `src` itself: nothing reads the file into the page first, so a long
 * recording costs what the browser buffers, and seeking asks the server for the bytes it needs
 * (a server that honours `Range` answers with just those). It never starts on its own and asks
 * only for the file's metadata until Play is pressed — opening a file to look at it must not
 * start a download of the whole thing, or a sound.
 *
 * Whether a file plays is the browser's answer, not the extension's: an `.mov` holding a codec
 * the browser cannot decode loads and then fails. That failure swaps the player for the
 * caller's `unplayable` note (which points at the download), so a broken player is never what
 * is left on screen.
 */
import { useState, type Key } from "react";
import { Video, VideoControls, VideoMedia, cn } from "@prismshadow/penguin-kit";

export type MediaKind = "video" | "audio";

export interface MediaPreviewProps {
  kind: MediaKind;
  src: string;
  /** The player's accessible name: the file's name. */
  title: string;
  /** Said in place of the player when the browser cannot play the file. */
  unplayable: string;
  className?: string;
}

/** The player for one source. A new source starts from scratch, its failure forgotten. */
function Player({ kind, src, title, unplayable, className }: MediaPreviewProps) {
  const [failed, setFailed] = useState(false);
  if (failed) return <p className="text-sm text-muted-foreground">{unplayable}</p>;
  const onError = () => setFailed(true);
  if (kind === "audio") {
    return (
      <audio
        controls
        preload="metadata"
        src={src}
        aria-label={title}
        onError={onError}
        className={cn("block w-full max-w-xl", className)}
      />
    );
  }
  // max-h-full: the preview body is a fixed-height scroll box, and a tall video should fit
  // inside it with its controls on screen rather than make the body scroll to reach them.
  // A small clip keeps its own size, down to the width its controls need.
  return (
    <Video className={cn("max-h-full w-fit max-w-full min-w-80", className)}>
      <VideoMedia
        preload="metadata"
        src={src}
        aria-label={title}
        onError={onError}
        className="min-h-0 w-auto"
      />
      <VideoControls />
    </Video>
  );
}

/** `reloadKey` remounts the player when the file is read again under the same URL. */
export function MediaPreview({ reloadKey, ...props }: MediaPreviewProps & { reloadKey?: Key }) {
  return <Player key={`${String(reloadKey ?? "")}\n${props.src}`} {...props} />;
}
