/**
 * 附件: the images and files attached in a conversation, from the package — staged in the
 * composer (the remove buttons work, and a button puts everything back), the same tiles above a
 * sent message's text, a steer still waiting in the composer's queued tray with only their count,
 * the background tasks' tray in the same place (one, several folded and unfolded, over a queue)
 * and the row each has in the reply, in every state that has a mark, the whole range of image
 * ratios and sizes, the composer and a message at phone width with a file name longer than any
 * tile, and an image that fails to load.
 *
 * The pictures are SVGs drawn here at the sizes a real upload comes in, so each has its own
 * intrinsic ratio and the tiles lay out exactly as they do for a PNG.
 */
import { useState } from "react";
import {
  AttachmentAudio,
  AttachmentFile,
  AttachmentImage,
  AttachmentList,
  BackgroundTray,
  Button,
  ComposerCard,
  MessageAttachments,
  MessageBubble,
  MessageMeta,
  MessageRow,
  QueuedRow,
  QueuedRowAction,
  QueuedTray,
  SubagentChip,
} from "@prismshadow/penguin-ui";
import type { BackgroundTaskRow, TaskState } from "@prismshadow/penguin-ui";
import { BoardGroup } from "../../foundations/shared";
import { useGallery } from "../../state";

/** A striped picture of the given size, labelled with it, as an SVG data URL. */
function picture(width: number, height: number, hue: number): string {
  const short = Math.min(width, height);
  const stripe = Math.max(2, Math.round(short / 8));
  const label =
    short >= 60
      ? `<text x="50%" y="50%" fill="white" font-family="sans-serif" font-weight="bold" font-size="${Math.round(short / 6)}" text-anchor="middle" dominant-baseline="middle">${width}×${height}</text>`
      : "";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs><pattern id="s" width="${stripe * 2}" height="${height}" patternUnits="userSpaceOnUse">` +
    `<rect width="${stripe}" height="${height}" fill="hsl(${hue} 60% 40%)"/></pattern></defs>` +
    `<rect width="100%" height="100%" fill="hsl(${hue} 55% 62%)"/>` +
    `<rect width="100%" height="100%" fill="url(#s)"/>${label}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const IMAGES = {
  landscape: picture(1600, 900, 210),
  portrait: picture(900, 1600, 140),
  square: picture(800, 800, 30),
  tiny: picture(16, 16, 330),
  panorama: picture(3000, 300, 270),
  strip: picture(200, 2400, 180),
};

/** File names and sizes are data: the same in both languages. */
const FILES = [
  {
    name: "quarterly-infrastructure-review-final-version-with-appendix-and-all-the-raw-tables-2026.pdf",
    size: "2.4 MB",
  },
  { name: "results-2026-10-17.csv", size: "18 KB" },
  { name: "build.log", size: "6.1 KB" },
  { name: "deploy.py", size: "3.2 KB" },
  { name: "logs.zip", size: "11 MB" },
  { name: "Makefile", size: "1 KB" },
];

const STAGED_IMAGES = [IMAGES.landscape, IMAGES.portrait, IMAGES.square, IMAGES.tiny];
const STAGED_FILES = FILES.slice(0, 3);

/** Two seconds of 8 kHz silence as a WAV data URL: an audio clip with a real length to read. */
function silence(seconds: number): string {
  const samples = 8000 * seconds;
  const view = new DataView(new ArrayBuffer(44 + samples * 2));
  const ascii = (at: number, s: string) =>
    [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 16000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples * 2, true);
  let binary = "";
  new Uint8Array(view.buffer).forEach((b) => (binary += String.fromCharCode(b)));
  return `data:audio/wav;base64,${btoa(binary)}`;
}

/** An audio clip staged for a model that hears audio, and the same clip sent. */
const CLIP = { name: "recording-093012.wav", size: "31 KB", src: silence(2) };

/** Bytes that are not an image: the tile that stands in for an image that did not load. */
const MISSING = `data:image/png;base64,${btoa("not an image")}`;

const BACKGROUND_STATES = ["running", "queued", "waiting", "failed", "stopped"] as const;

/** The background tray on a composer: one task, three folded and unfolded, and over a queue. */
function BackgroundSamples() {
  const { S } = useGallery();
  const t = S.library.attachments;
  const [open, setOpen] = useState(true);
  const [start] = useState(() => Date.now());
  const none = () => {};
  const row = (at: number, state: TaskState, more: Partial<BackgroundTaskRow> = {}) => ({
    id: String(at),
    state,
    stateLabel: t.backgroundState[state],
    title: t.backgroundTitles[at]!,
    detail: state === "running" ? t.backgroundStep : t.backgroundState[state],
    ...(state === "queued" ? { pausedMs: 58_000 } : { sinceMs: start - (at + 1) * 97_000 }),
    onOpen: none,
    onStop: none,
    stopLabel: t.backgroundStop,
    ...more,
  });
  const over = (at: number, state: TaskState) => {
    const { onStop: _onStop, ...rest } = row(at, state, { durationMs: 41_000 * (at + 1) });
    return rest;
  };
  const summary = (title: string, unfolded: boolean, onToggle: () => void) => ({
    ...row(0, "running"),
    title,
    detail: (
      <>
        <span className="mr-2">{t.backgroundDetail}</span>
        {t.backgroundTitles[0]}
      </>
    ),
    open: unfolded,
    onToggle,
  });
  const card = (
    <ComposerCard textarea={{ value: "", placeholder: t.backgroundPlaceholder, readOnly: true }} />
  );
  return (
    <div className="lib-stack lib-stack-wide" style={{ maxWidth: "46rem" }} data-board="background">
      <div>
        <BackgroundTray label={t.background} rows={[row(0, "running")]} />
        {card}
      </div>
      <div>
        <BackgroundTray label={t.background} rows={[row(1, "waiting")]} />
        {card}
      </div>
      <div>
        <BackgroundTray
          label={t.background}
          rows={[
            row(0, "running"),
            row(1, "queued"),
            over(2, "done"),
            over(3, "failed"),
            over(4, "stopped"),
          ]}
          summary={summary(t.backgroundCount, open, () => setOpen(!open))}
        />
        {card}
      </div>
      <div>
        <BackgroundTray
          label={t.background}
          rows={[row(0, "running"), row(1, "queued")]}
          summary={summary(t.backgroundCount, false, none)}
        />
        <QueuedTray label={t.steer}>
          <QueuedRow
            status={t.steerStatus}
            text={t.steerText}
            actions={<QueuedRowAction>{t.steerInterrupt}</QueuedRowAction>}
          />
        </QueuedTray>
        {card}
      </div>
      <div className="min-w-0 space-y-3">
        {BACKGROUND_STATES.map((state, at) => (
          <SubagentChip
            key={state}
            label={t.backgroundTitles[at]!}
            name={`${t.backgroundTitles[at]!}, ${t.backgroundState[state]}`}
            avatarId={state}
            tag={`a1b${at}`}
            state={state}
          />
        ))}
      </div>
    </div>
  );
}

export function AttachmentsBoard() {
  const { S } = useGallery();
  const t = S.library.attachments;
  const [images, setImages] = useState<readonly string[]>(STAGED_IMAGES);
  const [files, setFiles] = useState<readonly (typeof FILES)[number][]>(STAGED_FILES);
  const [clip, setClip] = useState(true);
  const reset = () => {
    setImages(STAGED_IMAGES);
    setFiles(STAGED_FILES);
    setClip(true);
  };

  const staged = (
    <AttachmentList>
      {images.map((src, i) => (
        <AttachmentImage
          key={`image-${i}`}
          src={src}
          fit="box"
          alt={t.imageAlt}
          removeLabel={t.removeImage}
          onRemove={() => setImages((was) => was.filter((_, j) => j !== i))}
        />
      ))}
      {clip && (
        <AttachmentAudio
          name={CLIP.name}
          size={CLIP.size}
          src={CLIP.src}
          playLabel={t.play}
          pauseLabel={t.pause}
          removeLabel={`${t.removeFile} ${CLIP.name}`}
          onRemove={() => setClip(false)}
        />
      )}
      {files.map((file, i) => (
        <AttachmentFile
          key={`file-${i}`}
          name={file.name}
          size={file.size}
          removeLabel={`${t.removeFile} ${file.name}`}
          onRemove={() => setFiles((was) => was.filter((_, j) => j !== i))}
        />
      ))}
    </AttachmentList>
  );
  const composer = (
    <ComposerCard
      attachments={images.length > 0 || clip || files.length > 0 ? staged : undefined}
      textarea={{ value: "", placeholder: t.placeholder, readOnly: true }}
    />
  );
  const sent = (sentImages: readonly string[], sentFiles: readonly (typeof FILES)[number][]) => (
    <MessageRow>
      <MessageAttachments>
        {sentImages.length > 0 && (
          <AttachmentList align="end">
            {sentImages.map((src, i) => (
              <AttachmentImage
                key={i}
                src={src}
                alt={t.imageAlt}
                size="md"
                unavailableLabel={t.unavailable}
              />
            ))}
          </AttachmentList>
        )}
        {sentFiles.length > 0 && (
          <AttachmentList align="end">
            <AttachmentAudio
              name={CLIP.name}
              src={CLIP.src}
              playLabel={t.play}
              pauseLabel={t.pause}
            />
            {sentFiles.map((file, i) => (
              <AttachmentFile key={i} name={file.name} />
            ))}
          </AttachmentList>
        )}
      </MessageAttachments>
      <MessageBubble variant="user">{t.prompt}</MessageBubble>
      <MessageMeta time={t.time} copy={{ text: t.prompt, label: t.copy }} />
    </MessageRow>
  );

  return (
    <div className="gf-board">
      <BoardGroup
        title={t.composer}
        aside={t.composerHint}
        action={
          <Button size="sm" variant="secondary" onClick={reset}>
            {t.reset}
          </Button>
        }
      >
        <div
          className="lib-stack lib-stack-wide"
          style={{ maxWidth: "46rem" }}
          data-board="composer"
        >
          {composer}
        </div>
      </BoardGroup>
      <BoardGroup title={t.sent} aside={t.sentHint}>
        <div className="lib-stack lib-stack-wide" style={{ maxWidth: "46rem" }} data-board="sent">
          {sent([IMAGES.landscape, IMAGES.portrait, IMAGES.square], FILES.slice(0, 2))}
          {sent([IMAGES.portrait], [])}
        </div>
      </BoardGroup>
      <BoardGroup title={t.steer} aside={t.steerHint}>
        <div className="lib-stack lib-stack-wide" style={{ maxWidth: "46rem" }} data-board="steer">
          <div>
            <QueuedTray label={t.steer}>
              <QueuedRow
                status={t.steerStatus}
                text={t.steerText}
                meta={t.steerCounts}
                actions={<QueuedRowAction>{t.steerInterrupt}</QueuedRowAction>}
              />
              <QueuedRow
                status={t.steerStatus}
                text={t.steerLong}
                actions={<QueuedRowAction>{t.steerInterrupt}</QueuedRowAction>}
              />
            </QueuedTray>
            <ComposerCard textarea={{ value: "", placeholder: t.placeholder, readOnly: true }} />
          </div>
        </div>
      </BoardGroup>
      <BoardGroup title={t.background} aside={t.backgroundHint}>
        <BackgroundSamples />
      </BoardGroup>
      <BoardGroup title={t.shapes} aside={t.shapesHint}>
        <div className="lib-stack lib-stack-wide" data-board="shapes">
          <AttachmentList>
            {Object.values(IMAGES).map((src, i) => (
              <AttachmentImage key={i} src={src} alt={t.imageAlt} />
            ))}
          </AttachmentList>
          <AttachmentList>
            {Object.values(IMAGES).map((src, i) => (
              <AttachmentImage key={i} src={src} alt={t.imageAlt} size="md" />
            ))}
          </AttachmentList>
          <AttachmentList>
            {FILES.map((file) => (
              <AttachmentFile key={file.name} name={file.name} size={file.size} />
            ))}
          </AttachmentList>
        </div>
      </BoardGroup>
      <BoardGroup title={t.narrow} aside={t.narrowHint}>
        <div className="lib-stack" data-board="narrow" style={{ maxWidth: "22rem" }}>
          {composer}
          {sent([IMAGES.landscape, IMAGES.panorama], FILES.slice(0, 1))}
        </div>
      </BoardGroup>
      <BoardGroup title={t.states} aside={t.statesHint}>
        <div className="lib-stack lib-stack-wide" style={{ maxWidth: "46rem" }} data-board="states">
          <AttachmentList>
            <AttachmentImage
              fit="box"
              src={null}
              alt={t.imageAlt}
              status={{ state: "processing", label: t.processing }}
              removeLabel={t.removeImage}
            />
            <AttachmentImage
              fit="box"
              src={IMAGES.landscape}
              alt={t.imageAlt}
              status={{ state: "processing", label: t.processing }}
              removeLabel={t.removeImage}
            />
            <AttachmentImage
              fit="box"
              src={IMAGES.portrait}
              alt={t.imageAlt}
              status={{ state: "uploading", progress: 0.4, label: t.uploading }}
              removeLabel={t.removeImage}
            />
            <AttachmentImage
              fit="box"
              src={IMAGES.square}
              alt={t.imageAlt}
              status={{ state: "error", label: t.uploadFailed, onRetry: () => undefined }}
              removeLabel={t.removeImage}
            />
            <AttachmentImage
              fit="box"
              src={null}
              alt={t.imageAlt}
              status={{ state: "error", label: t.unreadable }}
              removeLabel={t.removeImage}
            />
            <AttachmentFile
              name={FILES[1]!.name}
              size={FILES[1]!.size}
              status={{ state: "uploading", progress: 0.4, label: t.uploading }}
              removeLabel={`${t.removeFile} ${FILES[1]!.name}`}
            />
            <AttachmentFile
              name={FILES[4]!.name}
              size={FILES[4]!.size}
              status={{ state: "error", label: t.uploadFailed, onRetry: () => undefined }}
              removeLabel={`${t.removeFile} ${FILES[4]!.name}`}
            />
          </AttachmentList>
        </div>
      </BoardGroup>
      <BoardGroup title={t.failed} aside={t.failedHint}>
        <div className="lib-row" data-board="failed">
          <AttachmentImage src={MISSING} alt={t.imageAlt} unavailableLabel={t.unavailable} />
          <AttachmentImage
            src={MISSING}
            alt={t.imageAlt}
            size="md"
            unavailableLabel={t.unavailable}
          />
        </div>
      </BoardGroup>
    </div>
  );
}
