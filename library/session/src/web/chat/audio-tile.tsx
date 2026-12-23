/**
 * An attached recording or music file as a tile that plays: in the composer before it is sent, and
 * above the message that carried it. The whole tile is the button; its line says how long the clip
 * is, and while it plays or stands still part way, how far it has come. One clip sounds at a time.
 *
 * A clip that cannot be played here (its file was removed, its machine is out of reach, a format
 * this browser does not know) is the tile of a file, and says so.
 */
import { useRef, useState } from "react";
import { FileMusicIcon, PauseIcon, PlayIcon, XIcon } from "lucide-react";
import {
  Attachment,
  AttachmentAction,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

/** The clip that sounds on this page. */
let sounding: HTMLAudioElement | null = null;

/** Stops the clip that sounds: the microphone opens. */
export function silenceClips(): void {
  sounding?.pause();
}

/** `m:ss`. */
function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export function AudioTile({
  name,
  src,
  size,
  onRemove,
  className,
}: {
  name: string;
  src: string;
  /** Its size as text, where it is known. */
  size?: string;
  onRemove?: () => void;
  className?: string;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState<number | null>(null);
  const [broken, setBroken] = useState(false);
  const underWay = playing || at > 0;
  const line = broken
    ? [size, S.chat.audioUnplayable]
    : underWay && length !== null
      ? [`${clock(at)} / ${clock(length)}`]
      : [length === null ? undefined : clock(length), size];

  const toggle = () => {
    const clip = audio.current;
    if (!clip) return;
    if (!clip.paused) return clip.pause();
    if (sounding !== clip) sounding?.pause();
    sounding = clip;
    // Refused by the browser, or given up for another clip: the tile stands as it did.
    void clip.play().catch(() => {});
  };

  return (
    <Attachment size="sm" className={cn("w-48 max-w-full", className)}>
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onDurationChange={(e) => {
          const { duration } = e.currentTarget;
          setLength(Number.isFinite(duration) ? duration : null);
        }}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={(e) => {
          e.currentTarget.currentTime = 0;
          setAt(0);
        }}
        onError={() => setBroken(true)}
      />
      <AttachmentMedia>
        {broken ? <FileMusicIcon /> : playing ? <PauseIcon /> : <PlayIcon />}
      </AttachmentMedia>
      <AttachmentContent className={onRemove && "pe-2"}>
        <AttachmentTitle>{name}</AttachmentTitle>
        <AttachmentDescription className="tabular-nums">
          {line.filter(Boolean).join(" · ")}
        </AttachmentDescription>
      </AttachmentContent>
      {!broken && (
        <AttachmentTrigger
          aria-label={`${playing ? S.chat.pauseAudio : S.chat.playAudio} ${name}`}
          onClick={toggle}
        />
      )}
      {onRemove && (
        <AttachmentAction corner aria-label={`${S.chat.removeFile} ${name}`} onClick={onRemove}>
          <XIcon />
        </AttachmentAction>
      )}
    </Attachment>
  );
}
