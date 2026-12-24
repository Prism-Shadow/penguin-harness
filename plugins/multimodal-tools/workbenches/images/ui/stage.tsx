/**
 * What the page is about: the pictures of the open brief, fitted whole into the room there is. The
 * sheet a picture is being drawn on has its proportions already, so nothing moves when it arrives.
 */
import { useState } from "react";
import type { CSSProperties } from "react";
import {
  Button,
  ElapsedTime,
  Image,
  ImageGrid,
  ImageLightbox,
  ImageLightboxContent,
  ImageLightboxTrigger,
  ShimmerText,
  formatDuration,
} from "@prismshadow/penguin-kit";
import { DownloadIcon, ImagePlusIcon } from "lucide-react";
import type { Picture } from "./api.js";
import { S, lang } from "./strings.js";

/**
 * The largest box of these proportions that fits the room, a size container, with the row of
 * actions (2rem) and its gap (0.5rem) under it.
 */
const boxOf = (ratio: number): CSSProperties => ({
  aspectRatio: ratio,
  width: `min(100cqw, calc((100cqh - 2.5rem) * ${ratio}))`,
});

export function Stage({
  pictures,
  ratio,
  alt,
  since,
  waiting,
  onGoOn,
}: {
  pictures: readonly Picture[];
  ratio: number;
  alt: string;
  /** When the brief was sent. */
  since: string;
  /** What is being waited for, in words; null when nothing is. */
  waiting: string | null;
  /** Takes a picture as the reference of the next brief; null when the model takes none. */
  onGoOn: ((picture: Picture) => void) | null;
}) {
  // A picture of other proportions than it was asked for keeps its own.
  const [own, setOwn] = useState<{ url: string; ratio: number } | null>(null);
  const alone = pictures.length === 1 ? pictures[0]! : null;
  const columns = pictures.length < 2 ? 1 : pictures.length < 5 ? 2 : 3;
  const rows = Math.max(1, Math.ceil(pictures.length / columns));
  const each = alone && own?.url === alone.url ? own.ratio : ratio;
  return (
    <div className="@container-[size] grid min-h-50 w-full flex-1 place-content-center justify-items-center gap-2">
      {pictures.length === 0 ? (
        <div className="relative" style={boxOf(each)}>
          {/* An Image without a source is the kit's own waiting frame. */}
          <Image alt="" className="size-full" />
          <div className="absolute inset-0 grid place-content-center justify-items-center gap-1">
            <p role="status">
              <ShimmerText>{waiting ?? ""}</ShimmerText>
            </p>
            <Elapsed since={since} />
          </div>
        </div>
      ) : (
        <ImageGrid style={boxOf((each * columns) / rows)}>
          {pictures.map((picture) => (
            <div key={picture.url} className="group @container relative">
              <ImageLightbox>
                <ImageLightboxTrigger render={<button type="button" className="size-full" />}>
                  <Image
                    src={picture.url}
                    alt={alt}
                    className="size-full"
                    onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
                      if (naturalWidth > 0 && naturalHeight > 0)
                        setOwn({ url: picture.url, ratio: naturalWidth / naturalHeight });
                    }}
                  />
                </ImageLightboxTrigger>
                <ImageLightboxContent src={picture.url} alt={alt} />
              </ImageLightbox>
              {!alone && (
                <div className="absolute bottom-2 left-1/2 flex w-max max-w-full -translate-x-1/2 flex-wrap justify-center gap-1.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                  <Actions picture={picture} onGoOn={onGoOn} variant="secondary" />
                </div>
              )}
            </div>
          ))}
        </ImageGrid>
      )}
      <div className="flex min-h-8 items-center justify-center gap-1">
        {alone && <Actions picture={alone} onGoOn={onGoOn} variant="ghost" />}
        {pictures.length > 0 && waiting !== null && (
          <>
            <span role="status">
              <ShimmerText>{waiting}</ShimmerText>
            </span>
            <Elapsed since={since} />
          </>
        )}
      </div>
    </div>
  );
}

/** From the tenth second on, how long the brief has taken. Its line is there from the start. */
function Elapsed({ since }: { since: string }) {
  return (
    <ElapsedTime
      startTime={since}
      className="min-h-5 text-sm text-muted-foreground"
      format={(ms) =>
        ms < 10_000 ? "" : S.elapsed(formatDuration(ms, "short", { live: true, locale: lang }))
      }
    />
  );
}

function Actions({
  picture,
  onGoOn,
  variant,
}: {
  picture: Picture;
  onGoOn: ((picture: Picture) => void) | null;
  variant: "secondary" | "ghost";
}) {
  // Over a small picture the words would hide it: there the icons stand alone.
  const word = variant === "secondary" ? "@max-3xs:sr-only" : undefined;
  return (
    <>
      {onGoOn && (
        <Button variant={variant} size="sm" title={S.goOn} onClick={() => onGoOn(picture)}>
          <ImagePlusIcon />
          <span className={word}>{S.goOn}</span>
        </Button>
      )}
      <Button
        variant={variant}
        size="sm"
        nativeButton={false}
        title={S.download}
        render={<a href={picture.url} download={picture.name} />}
      >
        <DownloadIcon />
        <span className={word}>{S.download}</span>
      </Button>
    </>
  );
}
