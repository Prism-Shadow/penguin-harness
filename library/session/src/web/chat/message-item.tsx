/**
 * Rendering dispatch for a single view-model item: the person's messages — a prompt, or a steer
 * sent into a running Task — are right-aligned bubbles with the images and files they carried
 * above them, thinking collapsible blocks, text streamed as
 * Markdown, tool cards, subagent cards, compaction banners, abort markers, and Task stats lines.
 * Items have a light entrance animation.
 *
 * The drawing is the UI package's (MessageRow / MessageBubble / MessageAttachments / MessageMeta
 * and the attachment tiles for what the person sent and the run's notice lines) but for a reply,
 * which is reply-markdown.tsx; what stays here is which item becomes what, the text parsing that collapses harness
 * blocks into banners, what a model request's retry or failure line says and offers, and the
 * Retry a failed or stopped run's last line offers (with Edit on a stopped one).
 */
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import { useState } from "react";
import { Link } from "react-router";
import type { ReactNode } from "react";
import {
  AttachmentAudio,
  AttachmentFile,
  AttachmentImage,
  AttachmentList,
  CountdownText,
  LinkedText,
  MessageAttachments,
  MessageBubble,
  MessageMeta,
  MessageRow,
  RetryActions,
  TextAction,
  useCountdown,
} from "@prismshadow/penguin-ui";
import {
  S,
  attachmentFileName,
  attachedFileUrl,
  formatMessageTime,
  parseSkillsMessage,
  routedUrl,
  splitAttachments,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import type { ChatItem, ReconnectItem } from "@prismshadow/penguin-web/internal";
import { isAudioFileName } from "./audio-clips";

import { MessageFilesCard } from "./message-files-card";
import { ReplyMarkdown } from "./reply-markdown";
import { MemoryChangesCard } from "./memory-changes-card";
import {
  fatalFailure,
  ladderFailure,
  ladderGoesOn,
  llmErrorNotice,
  requestNotice,
} from "./request-notice";
import { SessionThinking } from "./thinking-block";
import { SessionToolCall } from "./tool-call-card";
import { SessionSubagentChip } from "./subagent-chip";
import { childRunning } from "./agent-topology";
import { CompactionBanner } from "./compaction-banner";
import { McpConnectBanner } from "./mcp-connect-banner";
import { HandoffBanner, ModelSwitchBanner } from "./handoff-banner";
import { ScheduledBanner } from "./scheduled-banner";
import { OrgTriggerBanner } from "./org-trigger-banner";
import { parseOrgTriggerMessage } from "./org-trigger";
import { SkillsBanner } from "./skills-banner";
import { BackgroundDoneBanner } from "./background-done-banner";
import { HarnessInjectedBanner } from "./harness-banner";
import {
  parseBackgroundTaskDoneMessage,
  parseHandoffMessage,
  parseModelSwitchMessage,
  parseScheduledMessage,
} from "./agent-handoff";

import { TaskStatsLine } from "./task-stats-line";
import type { StreamRenderContext } from "./message-stream";
import type { FailureHelp } from "./failure-help";
import type { FailurePress, RequestFailure } from "./request-failure-report";
import type { StoppedMessage } from "./stopped-turn";

/** Around what is drawn with the kit, while the rest of a message is still penguin-ui's. */
function OnKit({ children }: { children: ReactNode }) {
  return <div className="style-penguin contents">{children}</div>;
}

/**
 * The footer under a message the person sent (MessageMeta): its time in the reader's locale, and
 * a copy button when there is text to copy — none for an image or a files notice, where copying
 * has no clear meaning. The same hover reveal as the reply's stats footer, and always shown below
 * sm, where touch has no hover.
 */
function SentMessageMeta({
  atMs,
  copyText,
}: {
  atMs: number | undefined;
  copyText?: string | undefined;
}) {
  const { locale } = useLocale();
  return (
    <MessageMeta
      {...(atMs !== undefined ? { time: formatMessageTime(atMs, locale) } : {})}
      {...(copyText !== undefined ? { copy: { text: copyText, label: S.chat.copyMessage } } : {})}
    />
  );
}

/**
 * The images and files a message carried, as the composer showed them: the images as tiles in
 * one row above the text, the files as tiles in the next. A sent file is named by its scratchpad
 * file name; its bytes stay there for the model to open by path.
 */
function SentAttachments({
  images,
  files,
}: {
  images: readonly string[];
  files: readonly string[];
}) {
  const imageTiles = images.map((src, i) => (
    <AttachmentImage
      key={`image-${i}`}
      src={src}
      alt={S.chat.imageAlt}
      size="md"
      lazy
      unavailableLabel={S.chat.imageUnavailable}
    />
  ));
  const fileTiles = files.map((path, i) => {
    const name = attachmentFileName(path);
    const src = isAudioFileName(name) ? attachedFileUrl(path) : null;
    return src !== null ? (
      <AttachmentAudio
        key={`file-${i}`}
        name={name}
        src={src}
        playLabel={S.chat.playAudio}
        pauseLabel={S.chat.pauseAudio}
      />
    ) : (
      <AttachmentFile key={`file-${i}`} name={name} />
    );
  });
  return (
    <MessageAttachments>
      {imageTiles.length > 0 && <AttachmentList align="end">{imageTiles}</AttachmentList>}
      {fileTiles.length > 0 && <AttachmentList align="end">{fileTiles}</AttachmentList>}
    </MessageAttachments>
  );
}

/** Countdown floor: waits shorter than this keep the plain sending text (sub-second flashes of numbers are noise). */
const COUNTDOWN_MIN_MS = 2000;

/**
 * The Retry the line a run ended on offers (the fatal error banner, a reconnect line that gave
 * up, or the stop marker), or undefined for none: only on the main conversation (a subagent's
 * run belongs to the child session, which the retry route does not target), only on the stream's
 * last item (anything after it has already resent the unfinished turn's input) and only while no
 * Task runs.
 */
function retryOffer(ctx: StreamRenderContext, last: boolean): StreamRenderContext["onRetry"] {
  return last && ctx.origin.length === 0 && !ctx.taskRunning ? ctx.onRetry : undefined;
}

/**
 * "Retry" on the line a run ended on — the error banner, the stop marker, a retry ladder that
 * gave up — as a text action at the end of the line, never a boxed button. A click disables it,
 * and it stays disabled: the Task starting, or anything landing after the line, takes it away
 * (and with it this state). A refused retry enables it again — the page has already said why.
 * `held` while the run it would repeat is still ending.
 */
function RetryRunButton({
  onRetry,
  held = false,
}: {
  onRetry: () => Promise<void>;
  held?: boolean;
}) {
  const [acted, setActed] = useState(false);
  return (
    <TextAction
      disabled={acted || held}
      onClick={() => {
        setActed(true);
        void onRetry().catch(() => setActed(false));
      }}
    >
      {S.chat.retryRun}
    </TextAction>
  );
}

/** Edit can restore the same message again as soon as the previous restore settles. */
function EditStoppedButton({ onEdit }: { onEdit: () => Promise<boolean> }) {
  const [restoring, setRestoring] = useState(false);
  const finish = () => setRestoring(false);
  return (
    <TextAction
      // On phones the launcher floats over the transcript. Let Retry and Edit wrap together
      // before the last action reaches the launcher or its caption.
      className="max-sm:mr-[var(--launcher-gutter,0px)]"
      busy={restoring}
      onClick={() => {
        setRestoring(true);
        void onEdit().then(finish, finish);
      }}
    >
      {S.chat.editStopped}
    </TextAction>
  );
}

/**
 * What the button that helps with a failed request does (failure-help.ts), or null where the page
 * cannot do it. `again` is the Retry of the line the run ended on.
 */
function helpPress(
  help: FailureHelp,
  failure: RequestFailure,
  ctx: StreamRenderContext,
  retry: () => Promise<void>,
): FailurePress | null {
  const { fix, label, href } = help;
  const press = (onClick: () => void): FailurePress => ({ label, onClick });
  if (fix === "again") return press(() => void retry().catch(() => undefined));
  if (fix === "report") return null; // the details file it
  if (fix === "account")
    return href === null ? null : press(() => window.open(href, "_blank", "noopener,noreferrer"));
  const open = ctx.onFixRequest;
  return open === undefined ? null : press(() => open(fix, failure.model ?? null));
}

/**
 * The presses of the line a failed request ended the run on: what helps comes first, then Retry
 * where that is something else, then the details, which offer the same help. Only the stream's
 * last line has anything to help with (see retryOffer), until its request is sent again. A run is
 * over a moment after its line stands: the presses come with the line and are held that long.
 */
function failureActions(
  help: FailureHelp,
  failure: RequestFailure,
  ctx: StreamRenderContext,
  last: boolean,
): ReactNode {
  const held = ctx.taskRunning;
  const retry = retryOffer({ ...ctx, taskRunning: false }, last);
  const press = retry === undefined ? null : helpPress(help, failure, ctx, retry);
  const show = ctx.onShowFailure;
  return lineActions(
    retry === undefined ? null : (
      <>
        {press !== null && help.fix !== "again" && (
          <TextAction data-failure-fix={help.fix} disabled={held} onClick={press.onClick}>
            {press.label}
          </TextAction>
        )}
        <RetryRunButton onRetry={retry} held={held} />
      </>
    ),
    show === undefined ? undefined : () => show(failure, held ? null : press),
    help.fix === "report" ? help.label : undefined,
  );
}

/**
 * The presses after a line a run ended on, or a retry line: the line's own (the retry's two, a
 * Retry), then 「[详情]」 when the page can show the failure's details. Undefined for none, so a
 * line with nothing to press is plain text. A fault of ours leads with its report instead, which
 * is what the details are for then (`reportLabel`).
 */
function lineActions(
  own: ReactNode,
  details: (() => void) | undefined,
  reportLabel?: string,
): ReactNode {
  if (own === null && details === undefined) return undefined;
  const open = details !== undefined && (
    <TextAction data-failure-details="" onClick={details}>
      {reportLabel ?? S.chat.failureReport.open}
    </TextAction>
  );
  return (
    <>
      {reportLabel !== undefined && open}
      {own}
      {reportLabel === undefined && open}
    </>
  );
}

/**
 * A model request's retry ladder, one line per ladder (request-notice.ts says what it reads), in
 * the stop marker's shape: a live countdown when the engine announced its planned wait
 * (request_end.retry_in_ms ≥ 2s — with the exponential ladder a wait can reach 30s, and a static
 * line reads as a hang), anchored on the CLIENT arrival time of the event (skew-free), whole
 * seconds on the page's one second-aligned clock, in a slot that keeps its width as they count
 * down. While the ladder goes on, two presses: "Retry now" (skips the remaining backoff
 * server-side; held while an attempt runs, when there is no wait to skip) and "Stop retrying" (the
 * ordinary session abort; the engine's abort-during-backoff path ends the turn and re-enables the
 * composer). A press belongs to ONE attempt: a ladder reuses this
 * component across all of them (the item keeps its id through the collapse, see stream-model's
 * continuedLadder), and the attempt is part of the key that re-arms them, so one press never
 * leaves a later attempt with dead controls. History safety: replay delivers the following
 * request_begin/abort immediately, flipping the state, so neither the countdown nor the presses
 * render for replayed items; the presses are additionally main-session-only (a subagent's
 * backoff belongs to the child session, which the retry-now route does not target).
 *
 * A ladder that gave up ended the run, and as the stream's last item it offers what a fatal
 * error's line does (see failureActions). Every state offers its details.
 */
function ReconnectLine({
  item,
  ctx,
  last,
  switchedTo,
}: {
  item: ReconnectItem;
  ctx: StreamRenderContext;
  last: boolean;
  switchedTo: ModelRefDto | undefined;
}) {
  const target =
    !item.gaveUp &&
    !item.retrying &&
    item.plannedDelayMs !== undefined &&
    item.plannedDelayMs >= COUNTDOWN_MIN_MS &&
    item.arrivedAtMs !== undefined
      ? item.arrivedAtMs + item.plannedDelayMs
      : null;
  const left = useCountdown(target);
  const main = ctx.origin.length === 0;
  const standing = { switchedTo, locked: ctx.lockedSettings };
  const counting = target !== null && left !== null && left > 0;
  const notice = requestNotice(
    item,
    counting ? target : null,
    {
      onRetryNow: main ? ctx.onRetryNow : undefined,
      onStop: main ? ctx.onGiveUp : undefined,
    },
    ladderGoesOn(item, last && ctx.taskRunning),
    { ...standing, last, helps: main },
  );
  // The longest sentence this ladder has had: the next attempt may ask for no wait, and says less.
  const [room, setRoom] = useState(notice.longest);
  if ((notice.longest?.length ?? 0) > (room?.length ?? 0)) setRoom(notice.longest);
  const show = ctx.onShowFailure;
  const failure = {
    ...ladderFailure(item, notice.phase),
    ...standing,
  };
  const own =
    notice.retryNow !== null || notice.stop !== null ? (
      <RetryActions
        retry={notice.retryNow}
        secondary={notice.stop}
        attemptKey={`${item.attempt}:${notice.nextAt ?? ""}`}
      />
    ) : null;
  // A status region, so a change of phase is announced; the seconds are not (CountdownText).
  // Inside a work group (`!item.gaveUp`) the row matches the horizontal inset of the thinking and
  // tool rows; a ladder that gave up sits outside the group on the transcript's own margin.
  return (
    <div
      role="status"
      data-retry-phase={notice.phase}
      className={item.gaveUp ? undefined : "px-3 py-0.5"}
    >
      <MessageBubble
        variant="notice"
        actions={
          notice.help !== null
            ? failureActions(notice.help, failure, ctx, last)
            : lineActions(own, show === undefined ? undefined : () => show(failure, null))
        }
      >
        {/* As tall as its longest sentence so far, so no attempt moves anything below. */}
        <span
          data-room={notice.longest === null ? undefined : (room ?? undefined)}
          className="grid grid-cols-1 *:[grid-area:1/1] data-room:before:invisible data-room:before:[grid-area:1/1] data-room:before:content-[attr(data-room)]"
        >
          {notice.countdown !== null && target !== null && left !== null && left > 0 ? (
            <CountdownText sentence={notice.countdown} seconds={left} wait={target} />
          ) : (
            <span>{notice.text}</span>
          )}
        </span>
      </MessageBubble>
    </div>
  );
}

const USER_SESSION_ID_RE =
  /(?<![A-Za-z0-9._~+=@%/\\-])session-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}-[0-9a-f]{8}(?![A-Za-z0-9_~+=@%/\\-]|\.[A-Za-z0-9])/g;

function linkifySessionIds(text: string): ReactNode {
  const matches = Array.from(text.matchAll(USER_SESSION_ID_RE));
  if (matches.length === 0) return text;
  const parts: ReactNode[] = [];
  let last = 0;
  matches.forEach((m, i) => {
    const idx = m.index!;
    const sid = m[0];
    if (idx > last) parts.push(text.slice(last, idx));
    parts.push(
      // The Router's own link: an internal navigation with the history entry and the
      // unsaved-form guard; a modified or middle click keeps the browser's default.
      <Link
        key={`sid-${i}-${idx}`}
        to={`/chat/${sid}`}
        className="font-mono underline decoration-current/40 underline-offset-2 hover:decoration-current"
      >
        {sid}
      </Link>,
    );
    last = idx + sid.length;
  });
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/**
 * The person's own words in their bubble: their web addresses are links that open as a
 * reply's do (LinkedText, the conversation's link resolver), and the Session ids in the runs
 * between them open that conversation. Only the drawing changes; the text sent, stored and
 * copied is the same string.
 */
/** A slim line across the stream, between or in the place of messages. */
function StreamDivider({ children }: { children: ReactNode }) {
  return (
    <div className="anim-msg my-3 flex items-center gap-3 text-xs text-fg-muted">
      <span aria-hidden className="h-px flex-1 bg-line" />
      <span className="min-w-0 break-words text-center">{children}</span>
      <span aria-hidden className="h-px flex-1 bg-line" />
    </div>
  );
}

function UserText({ text }: { text: string }) {
  return <LinkedText text={text} plain={linkifySessionIds} />;
}

/**
 * A message the person sent, drawn the one way wherever it lands — a prompt that starts a Task,
 * or a steer the agent took in while running one: the Skills banner its
 * `[use_skills]` block folds into, then the row with what it carried above its text bubble and
 * the footer under it.
 *
 * `body` is the text as sent, any origin block already taken off. Its attachment lines come out
 * as tiles: every input image is written to the session scratchpad and named by a path line. A
 * Trace written before that, on a vision model, delivered them only as image items behind the
 * text (`images`). A message that has path lines has its image items too (a vision model's
 * references to the same files), so the lines alone are drawn — once. Either way they make the
 * same row of tiles. Uploaded files come out of the same pass, as the row of file tiles under
 * it — the pieces the composer showed.
 */
export function SentMessage({
  body,
  images = [],
  atMs,
  animate = true,
}: {
  body: string;
  /**
   * Images that arrived as their own items: the live stream's links, a history page's Trace
   * references, or inline bytes.
   */
  images?: readonly string[];
  /** When it was sent. */
  atMs?: number | undefined;
  /** False when it takes the place of the same message's row in the queued tray. */
  animate?: boolean;
}) {
  const skills = parseSkillsMessage(body);
  const { text, images: written, files } = splitAttachments(skills ? skills.rest : body);
  const shown = written.length > 0 ? written : images.map(routedUrl);
  const carried = shown.length > 0 || files.length > 0;
  return (
    <>
      {skills && (
        <OnKit>
          <SkillsBanner names={skills.skills} />
        </OnKit>
      )}
      {(text || carried) && (
        <MessageRow animate={animate}>
          {carried && <SentAttachments images={shown} files={files} />}
          {text && (
            <MessageBubble variant="user">
              <UserText text={text} />
            </MessageBubble>
          )}
          <SentMessageMeta atMs={atMs} {...(text ? { copyText: text } : {})} />
        </MessageRow>
      )}
    </>
  );
}

export function MessageItem({
  item,
  ctx,
  last = false,
  stopped,
  switchedTo,
  images: followingImages = [],
}: {
  item: ChatItem;
  ctx: StreamRenderContext;
  /**
   * Whether this is the stream's last item (only the ended Task's stats row may follow it): the
   * line a run ended on offers Retry only then.
   */
  last?: boolean;
  /**
   * On the stream's last stop marker: the message its stopped run holds, which the marker
   * offers to put back in the composer (stopped-turn.ts). Absent when there is none to edit.
   */
  stopped?: StoppedMessage;
  /**
   * On the stream's last item: the model the conversation has gone on to since, so a request that
   * failed on another one is ready to be sent again.
   */
  switchedTo?: ModelRefDto;
  /**
   * A prompt's images that arrived as image items right behind it (`user_text` / `user_image`):
   * drawn with it, in one row above its text. The live stream's link or a windowed history page's
   * reference to the Trace record, fetched from the machine the Session lives on; inline bytes
   * otherwise.
   */
  images?: readonly string[];
}) {
  switch (item.kind) {
    case "user_text": {
      // Harness-injected completion notice of a run_in_background task: collapsed into a
      // one-line banner with the report body below it (the raw block shows on the Trace page).
      // Checked before the generic harness card: the notice carries the same stamp.
      const backgroundDone = parseBackgroundTaskDoneMessage(item.text);
      if (backgroundDone) {
        return (
          <OnKit>
            <BackgroundDoneBanner
              done={backgroundDone.done}
              body={backgroundDone.rest}
              persistKey={`bg-${item.id}`}
            />
          </OnKit>
        );
      }
      // Any other harness-injected input (a goal round's protocol, a hook's continue or
      // expansion context): a compact collapsed card, not a user bubble — nothing in it was typed.
      if (item.sender === "harness")
        return (
          <OnKit>
            <HarnessInjectedBanner text={item.text} persistKey={`harness-${item.id}`} />
          </OnKit>
        );
      // Source block for a chat created via the /agent handoff: collapsed into a single-line handoff notice (the raw text isn't shown), clickable to jump back to the original chat.
      const handoff = parseHandoffMessage(item.text);
      if (handoff)
        return (
          <OnKit>
            <HandoffBanner origin={handoff} />
          </OnKit>
        );
      // Source block for a chat opened by the /model switch: collapsed into a single-line switch notice, clickable to jump back to the source conversation.
      const modelSwitch = parseModelSwitchMessage(item.text);
      if (modelSwitch)
        return (
          <OnKit>
            <ModelSwitchBanner origin={modelSwitch} />
          </OnKit>
        );
      // Source block for an organization trigger (a desk or ticket session's work run):
      // collapsed into a single-line notice like the scheduled banner, the trigger body
      // rendered as usual. A message carries at most one origin block, so the chain simply
      // continues on whatever this leaves.
      const orgTrigger = parseOrgTriggerMessage(item.text);
      const afterOrgTrigger = orgTrigger ? orgTrigger.rest : item.text;
      // Source block for a scheduled-task trigger: collapsed into a single-line notice, with the task's prompt body rendered as usual (verbatim on the Trace page).
      const scheduled = parseScheduledMessage(afterOrgTrigger);
      // The rest is the message as the person sent it: a skill invocation's source block
      // collapses into a "using skill" banner and the attachment lines into tiles (SentMessage);
      // the files' bytes live in the session scratchpad, where the model opens them by path
      // (goal mode never gets here: it takes text and images only).
      return (
        <>
          {(orgTrigger || scheduled) && (
            <OnKit>
              {orgTrigger && <OrgTriggerBanner origin={orgTrigger.origin} />}
              {scheduled && <ScheduledBanner origin={scheduled.origin} />}
            </OnKit>
          )}
          <SentMessage
            body={scheduled ? scheduled.rest : afterOrgTrigger}
            images={followingImages}
            atMs={item.atMs}
            animate={item.replacesPending !== true}
          />
        </>
      );
    }
    case "background_notice": {
      // A background completion notice steered into the running Task (delivery: steering on
      // its block): the same collapsed banner as a task-starting notice, but the dedicated
      // item kind keeps it inside the running Task — no new turn, no outline entry, and the
      // stats row still arrives once, at task end.
      const done = parseBackgroundTaskDoneMessage(item.text);
      if (done)
        return (
          <OnKit>
            <BackgroundDoneBanner done={done.done} body={done.rest} persistKey={`bg-${item.id}`} />
          </OnKit>
        );
      return null; // unreachable: the reducer only creates this kind from a parsed notice
    }
    case "user_steering":
      // Mid-run steering ([user_steering]-wrapped user text delivered between turns): the
      // person's message, drawn exactly as a prompt is, where the agent received it — it starts
      // no Task, which the stream's grouping and the outline already know (the Trace page still
      // shows the raw marker text as-is). Its images are path lines in the text, like a
      // prompt's; on a vision model they also came as image messages right behind the text
      // (`item.images`: the live stream's links or a history page's Trace references), which a
      // Trace written before every image got a line has alone. SentMessage draws the lines when
      // there are any. A delivery that took the place of its queued row is drawn at once, in
      // the same update the row leaves, with no entrance.
      return (
        <SentMessage
          body={item.text}
          images={item.images ?? []}
          atMs={item.atMs}
          animate={item.replacesPending !== true}
        />
      );
    case "user_image":
      // A prompt with no text: its first image, with the ones behind it. The live stream's link
      // (`/api/sessions/<id>/stream-image/<sha256>`) or a windowed history page's reference to
      // the Trace record (`/api/sessions/<id>/trace-image?…`), which the browser must fetch from
      // the machine the Session lives on; inline bytes otherwise.
      return (
        <MessageRow>
          <SentAttachments images={[item.imageUrl, ...followingImages].map(routedUrl)} files={[]} />
          <SentMessageMeta atMs={item.atMs} />
        </MessageRow>
      );
    case "assistant_text":
      // Doesn't attach MessageMeta: this turn's reply timestamp and copy both belong to the
      // stats line right below it (TaskStatsLine) — that line already serves as this reply's
      // footer, and rendering both would pop up two copy buttons in the same spot. The stats
      // line's copy grabs **all** of this turn's assistant text (see collectTaskAssistant),
      // which is more useful than copying segment by segment.
      // The body (Markdown, caret, the theme's reveal) is ReplyMarkdown; a nested reply's files
      // card follows the text once it is fully revealed. How the Request ended is not the
      // text's to say: the retry line, error banner or stop marker that follows says it.
      return (
        <div className="style-penguin contents">
          <ReplyMarkdown text={item.text} streaming={item.streaming}>
            {/* Nested models don't produce task_stats, so preserve their existing message-level file summaries. The root conversation renders one aggregated card from task_stats instead. */}
            {ctx.origin.length > 0 && !item.streaming && ctx.onOpenFile && ctx.statFiles && (
              <MessageFilesCard
                text={item.text}
                workspace={ctx.workspace ?? null}
                statFiles={ctx.statFiles}
                onOpenFile={ctx.onOpenFile}
              />
            )}
          </ReplyMarkdown>
        </div>
      );
    case "thinking":
      return <SessionThinking item={item} />;
    case "tool_call":
      return <SessionToolCall item={item} ctx={ctx} />;
    case "subagent":
      // Standalone child session (no run_subagent card to bind to): same full-width shortcut
      // bar as the bound site — the conversation itself lives in the subagents panel.
      return (
        <div className="style-penguin anim-msg my-2">
          <SessionSubagentChip
            sessionId={item.sessionId}
            model={item.model}
            running={childRunning(item.sessionId, item.model, ctx.listedSubagents)}
            ctx={ctx}
          />
        </div>
      );
    case "abort": {
      // A stopped run holds its unfinished turn just as a failed one does, so its marker offers
      // the same Retry — and, when that turn began with a message the person sent, Edit, which
      // puts the message back in the composer to fix and send again.
      const retry = retryOffer(ctx, last);
      const onEdit = ctx.onEditStopped;
      const edit =
        retry !== undefined && onEdit !== undefined && stopped !== undefined
          ? () => onEdit(stopped)
          : null;
      return (
        <MessageBubble
          variant="notice"
          actions={
            retry ? (
              <>
                <RetryRunButton onRetry={retry} />
                {edit !== null && <EditStoppedButton onEdit={edit} />}
              </>
            ) : undefined
          }
        >
          {S.chat.aborted(item)}
        </MessageBubble>
      );
    }
    case "llm_error": {
      const standing = { switchedTo, locked: ctx.lockedSettings };
      const notice = llmErrorNotice(item, {
        ...standing,
        last,
        helps: ctx.origin.length === 0,
      });
      const failure = {
        ...fatalFailure(item),
        ...standing,
      };
      return (
        <MessageBubble variant="notice" actions={failureActions(notice.help, failure, ctx, last)}>
          {notice.text}
        </MessageBubble>
      );
    }
    case "reconnect":
      return <ReconnectLine item={item} ctx={ctx} last={last} switchedTo={switchedTo} />;
    case "compaction":
      return (
        <OnKit>
          <CompactionBanner item={item} ctx={ctx} />
        </OnKit>
      );
    case "model_change": {
      // A slim divider between two contexts on different models (an in-session model switch),
      // named by model id: it renders from the Trace alone, so a model removed from the
      // configuration since still reads. One id under two providers is told apart by the pair.
      const sameId = item.from.modelId === item.to.modelId;
      const name = (m: { provider: string; modelId: string }): string =>
        sameId ? `${m.provider} / ${m.modelId}` : m.modelId;
      // A switch that handed the history over by Trace path says so; the hand-over itself, its
      // file and why there was no summary, sits in the compaction row above the divider.
      return (
        <StreamDivider>
          {item.handover
            ? S.chat.modelChangedByTrace(name(item.from), name(item.to))
            : S.chat.modelChanged(name(item.from), name(item.to))}
        </StreamDivider>
      );
    }
    case "missing_part":
      return <StreamDivider>{S.chat.partMissing}</StreamDivider>;
    case "mcp_connect":
      return (
        <OnKit>
          <McpConnectBanner item={item} />
        </OnKit>
      );
    case "task_stats":
      return (
        <>
          {/* Root-session file references are a Task-level summary: task_stats is emitted only after the Task closes, and assistantText aggregates every assistant segment in that Task. */}
          {ctx.origin.length === 0 &&
            ctx.onOpenFile &&
            ctx.statFiles &&
            item.assistantText.trim() !== "" && (
              <MessageFilesCard
                text={item.assistantText}
                workspace={ctx.workspace ?? null}
                statFiles={ctx.statFiles}
                onOpenFile={ctx.onOpenFile}
              />
            )}
          {/* Memory changes sit below the file list: same Task-level summary, but sourced from
              the structured tool record (stream model) rather than the reply text, so it also
              renders when the reply never named the files. */}
          {ctx.origin.length === 0 && item.memoryChanges !== undefined && (
            <MemoryChangesCard
              rows={item.memoryChanges}
              {...(ctx.deletedMemoryKeys ? { deletedKeys: ctx.deletedMemoryKeys } : {})}
              {...(ctx.onLocateMemoryChange ? { onLocateChange: ctx.onLocateMemoryChange } : {})}
              {...(ctx.onOpenMemory ? { onOpenPanel: ctx.onOpenMemory } : {})}
            />
          )}
          <OnKit>
            <TaskStatsLine
              stats={item.stats}
              assistantText={item.assistantText}
              readAloudText={item.readAloudText}
              cost={item.stats ? (ctx.taskCost?.(item.stats, item.model) ?? null) : null}
              {...(item.atMs !== undefined ? { atMs: item.atMs } : {})}
              {...(ctx.origin.length === 0 && item.forkable && ctx.onFork
                ? { onFork: ctx.onFork }
                : {})}
              {...(item.forkPosition !== undefined ? { forkPosition: item.forkPosition } : {})}
            />
          </OnKit>
        </>
      );
  }
}
