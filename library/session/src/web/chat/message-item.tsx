/**
 * Rendering dispatch for a single view-model item: the person's messages — a prompt, or a steer
 * sent into a running Task — are right-aligned bubbles with the images and files they carried
 * above them, thinking collapsible blocks, text streamed as
 * Markdown, tool cards, subagent cards, compaction banners, abort markers, and Task stats lines.
 * Items have a light entrance animation.
 *
 * The drawing is the kit's (Message and Bubble for what the person sent, with its attachment
 * tiles and its footer; a Marker for a model switch) and the transcript's own notice lines
 * (body/transcript-parts.tsx); a reply uses the kit's Markdown with the conversation grammar. What stays here is which item becomes what, the text parsing that collapses harness
 * blocks into banners, what a model request's retry or failure line says and offers, and the
 * Retry a failed or stopped run's last line offers (with Edit on a stopped one).
 */
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import { memo, useState } from "react";
import { Link } from "react-router";
import type { ReactNode } from "react";
import {
  Bubble,
  BubbleContent,
  CopyButton,
  Marker,
  MarkerContent,
  Message,
  MessageContent,
  MessageFooter,
} from "@prismshadow/penguin-kit";
import { ReplyMarkdown } from "./reply-markdown";
import { LinkedText, findPlainWebUrls } from "./linked-text";
import {
  S,
  attachedFileUrl,
  attachmentFileName,
  formatMessageTime,
  parseSkillsMessage,
  routedUrl,
  splitAttachments,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import type { ChatItem, ReconnectItem } from "@prismshadow/penguin-web/internal";

import { isAudioFileName } from "./audio-clips";
import { AudioTile } from "./audio-tile";
import { MessageFilesCard } from "./message-files-card";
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

import { itemState, sameList } from "./item-state";
import { TaskStatsLine } from "./task-stats-line";
import type { StreamRenderContext } from "./message-stream";
import {
  CountdownText,
  FileTile,
  ImageTile,
  LineAction,
  NoticeLine,
  RetryPresses,
  useCountdown,
} from "./body/transcript-parts";
import type { FailureHelp } from "./failure-help";
import type { FailurePress, RequestFailure } from "./request-failure-report";
import type { StoppedMessage } from "./stopped-turn";

/**
 * The footer under a message the person sent (MessageMeta): its time in the reader's locale, and
 * a copy button when there is text to copy — none for an image or a files notice, where copying
 * has no clear meaning.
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
    <MessageFooter className="gap-1">
      {atMs !== undefined && (
        <span className="text-xs text-muted-foreground">{formatMessageTime(atMs, locale)}</span>
      )}
      {copyText !== undefined && (
        <CopyButton value={copyText} size="icon-xs" aria-label={S.chat.copyMessage} />
      )}
    </MessageFooter>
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
    <ImageTile key={`image-${i}`} src={src} alt={S.chat.imageAlt} size="md" />
  ));
  const fileTiles = files.map((path, i) => {
    const name = attachmentFileName(path);
    const src = isAudioFileName(name) ? attachedFileUrl(path) : null;
    return src === null ? (
      <FileTile key={`file-${i}`} name={name} />
    ) : (
      <AudioTile key={`file-${i}`} name={name} src={src} />
    );
  });
  return (
    <div className="flex max-w-full flex-col items-end gap-2">
      {imageTiles.length > 0 && (
        <div className="flex flex-wrap justify-end gap-2">{imageTiles}</div>
      )}
      {fileTiles.length > 0 && <div className="flex flex-wrap justify-end gap-2">{fileTiles}</div>}
    </div>
  );
}

/**
 * A prompt or a steer: the person's side of the conversation, at the end edge, with what it
 * carried above its text and its footer (time, copy) under it.
 */
function SentRow({ children }: { children: ReactNode }) {
  return (
    <Message align="end" className="my-4">
      <MessageContent className="items-end gap-1.5">{children}</MessageContent>
    </Message>
  );
}

/** Countdown floor: waits shorter than this keep the plain sending text (sub-second flashes of numbers are noise). */
const COUNTDOWN_MIN_MS = 2000;

/** A failure right after another one, as a refused Retry leaves it, keeps its distance. */
const AFTER_NOTICE = "[:is([data-slot=notice-line],[data-retry-phase])+&]:mt-2";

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
 * gave up — as a text action at the end of the line, never a boxed button. A click disables it
 * until the run it started takes it away, or is over without having sent anything. A refused retry
 * enables it again — the page has already said why. `held`: it is not time yet.
 */
function RetryRunButton({
  onRetry,
  held = false,
}: {
  onRetry: () => Promise<void>;
  held?: boolean;
}) {
  const [acted, setActed] = useState(false);
  if (held && acted) setActed(false);
  return (
    <LineAction
      disabled={acted || held}
      onClick={() => {
        setActed(true);
        void onRetry().catch(() => setActed(false));
      }}
    >
      {S.chat.retryRun}
    </LineAction>
  );
}

/** Edit can restore the same message again as soon as the previous restore settles. */
function EditStoppedButton({ onEdit }: { onEdit: () => Promise<boolean> }) {
  const [restoring, setRestoring] = useState(false);
  const finish = () => setRestoring(false);
  return (
    <LineAction
      busy={restoring}
      onClick={() => {
        setRestoring(true);
        void onEdit().then(finish, finish);
      }}
    >
      {S.chat.editStopped}
    </LineAction>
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
          <LineAction data-failure-fix={help.fix} disabled={held} onClick={press.onClick}>
            {press.label}
          </LineAction>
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
    <LineAction
      tone={reportLabel === undefined ? "quiet" : "default"}
      data-failure-details=""
      onClick={details}
    >
      {reportLabel ?? S.chat.failureReport.open}
    </LineAction>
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
    { ...standing, helps: main },
  );
  // The longest sentence this ladder has had: the next attempt may ask for no wait, and says less.
  const [room, setRoom] = useState(notice.longest);
  if ((notice.longest?.length ?? 0) > (room?.length ?? 0)) setRoom(notice.longest);
  const due = last && item.sentAgainAtMs === undefined;
  const show = ctx.onShowFailure;
  const failure = {
    ...ladderFailure(item, notice.phase),
    ...standing,
  };
  const own =
    notice.retryNow !== null || notice.stop !== null ? (
      <RetryPresses
        retry={notice.retryNow}
        secondary={notice.stop}
        attemptKey={`${item.attempt}:${notice.nextAt ?? ""}`}
      />
    ) : null;
  // A warning (a status) while it retries, an alert once it gave up; the seconds are not announced.
  // Inside a work group (`!item.gaveUp`) the row matches the horizontal inset of the thinking and
  // tool rows; a ladder that gave up sits outside the group on the transcript's own margin.
  return (
    <div data-retry-phase={notice.phase} className={AFTER_NOTICE}>
      <NoticeLine
        tone={
          notice.phase === "gaveUp" ? "error" : notice.phase === "retried" ? "settled" : "warning"
        }
        title={notice.title ?? undefined}
        actions={
          notice.help !== null
            ? failureActions(notice.help, failure, ctx, due)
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
            <span>
              {notice.help === null || due ? notice.text : S.chat.failure.tried(item.attempt)}
            </span>
          )}
        </span>
      </NoticeLine>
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
        className="font-mono underline decoration-current/40 underline-offset-3 hover:decoration-current"
      >
        {sid}
      </Link>,
    );
    last = idx + sid.length;
  });
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** The stop marker's sentence: the conversation's links in it when it names a web address. */
function abortedText(text: string): ReactNode {
  return findPlainWebUrls(text).length > 0 ? <LinkedText text={text} /> : text;
}

/**
 * The person's own words in their bubble: their web addresses are links that open as a
 * reply's do (LinkedText, the conversation's link resolver), and the Session ids in the runs
 * between them open that conversation. Only the drawing changes; the text sent, stored and
 * copied is the same string.
 */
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
}: {
  body: string;
  /**
   * Images that arrived as their own items: the live stream's links, a history page's Trace
   * references, or inline bytes.
   */
  images?: readonly string[];
  /** When it was sent. */
  atMs?: number | undefined;
}) {
  const skills = parseSkillsMessage(body);
  const { text, images: written, files } = splitAttachments(skills ? skills.rest : body);
  const shown = written.length > 0 ? written : images.map(routedUrl);
  const carried = shown.length > 0 || files.length > 0;
  return (
    <>
      {skills && <SkillsBanner names={skills.skills} />}
      {(text || carried) && (
        <SentRow>
          {carried && <SentAttachments images={shown} files={files} />}
          {text && (
            <Bubble variant="muted" align="end" className="max-w-[min(100%,42rem)]">
              <BubbleContent className="whitespace-pre-wrap wrap-anywhere">
                {/* The words in a box of their own: cut between two lines, they leave the bubble whole. */}
                <div>
                  <UserText text={text} />
                </div>
              </BubbleContent>
            </Bubble>
          )}
          <SentMessageMeta atMs={atMs} {...(text ? { copyText: text } : {})} />
        </SentRow>
      )}
    </>
  );
}

interface MessageItemProps {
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
  /** On a stop marker: the steps over it say already that the run was stopped. */
  told?: boolean;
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
}

/** One item of the transcript. Drawn again only when what it holds, or what it is given, changes. */
export function MessageItem(props: MessageItemProps) {
  return <DrawnItem {...props} state={itemState(props.item)} />;
}

const DrawnItem = memo(
  function DrawnItem({
    item,
    ctx,
    last = false,
    stopped,
    told = false,
    switchedTo,
    images: followingImages = [],
  }: MessageItemProps & { state: ChatItem }) {
    switch (item.kind) {
      case "user_text": {
        // Harness-injected completion notice of a run_in_background task: collapsed into a
        // one-line banner with the report body below it (the raw block shows on the Trace page).
        // Checked before the generic harness card: the notice carries the same stamp.
        const backgroundDone = parseBackgroundTaskDoneMessage(item.text);
        if (backgroundDone) {
          return (
            <BackgroundDoneBanner
              done={backgroundDone.done}
              body={backgroundDone.rest}
              persistKey={`bg-${item.id}`}
            />
          );
        }
        // Any other harness-injected input (a goal round's protocol, a hook's continue or
        // expansion context): a compact collapsed card, not a user bubble — nothing in it was typed.
        if (item.sender === "harness")
          return <HarnessInjectedBanner text={item.text} persistKey={`harness-${item.id}`} />;
        // Source block for a chat created via the /agent handoff: collapsed into a single-line handoff notice (the raw text isn't shown), clickable to jump back to the original chat.
        const handoff = parseHandoffMessage(item.text);
        if (handoff) return <HandoffBanner origin={handoff} />;
        // Source block for a chat opened by the /model switch: collapsed into a single-line switch notice, clickable to jump back to the source conversation.
        const modelSwitch = parseModelSwitchMessage(item.text);
        if (modelSwitch) return <ModelSwitchBanner origin={modelSwitch} />;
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
            {orgTrigger && <OrgTriggerBanner origin={orgTrigger.origin} />}
            {scheduled && <ScheduledBanner origin={scheduled.origin} />}
            <SentMessage
              body={scheduled ? scheduled.rest : afterOrgTrigger}
              images={followingImages}
              atMs={item.atMs}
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
            <BackgroundDoneBanner done={done.done} body={done.rest} persistKey={`bg-${item.id}`} />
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
        // there are any. A delivery that took the place of its queued row enters with no rise
        // (MessageItems leaves its entrance off), in the same update the row leaves.
        return <SentMessage body={item.text} images={item.images ?? []} atMs={item.atMs} />;
      case "user_image":
        // A prompt with no text: its first image, with the ones behind it. The live stream's link
        // (`/api/sessions/<id>/stream-image/<sha256>`) or a windowed history page's reference to
        // the Trace record (`/api/sessions/<id>/trace-image?…`), which the browser must fetch from
        // the machine the Session lives on; inline bytes otherwise.
        return (
          <SentRow>
            <SentAttachments
              images={[item.imageUrl, ...followingImages].map(routedUrl)}
              files={[]}
            />
            <SentMessageMeta atMs={item.atMs} />
          </SentRow>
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
          <ReplyMarkdown
            text={item.text}
            streaming={item.streaming}
            persistKey={`reveal-${item.id}`}
          >
            {/* Nested models don't produce task_stats, so preserve their existing message-level file summaries. The root conversation renders one aggregated card from task_stats instead. */}
            {ctx.origin.length > 0 && !item.streaming && ctx.onOpenFile && ctx.files && (
              <MessageFilesCard
                text={item.text}
                workspace={ctx.workspace ?? null}
                files={ctx.files}
                onOpenFile={ctx.onOpenFile}
                persistKey={`files-${item.id}`}
              />
            )}
          </ReplyMarkdown>
        );
      case "thinking":
        return <SessionThinking item={item} />;
      case "tool_call":
        return <SessionToolCall item={item} ctx={ctx} />;
      case "subagent":
        // Standalone child session (no run_subagent card to bind to): same full-width shortcut
        // bar as the bound site — the conversation itself lives in the subagents panel.
        return (
          <div className="my-2">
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
        const actions = retry ? (
          <>
            <RetryRunButton onRetry={retry} />
            {edit !== null && <EditStoppedButton onEdit={edit} />}
          </>
        ) : undefined;
        // The person stopped it and the line over this one says so: what is left are the presses.
        if (told && item.errorCode === "user_abort" && !item.errorMessage) {
          return actions && <div className="mt-2 mb-4 flex flex-wrap gap-2">{actions}</div>;
        }
        return (
          // Its own line between the reply and the reply's footer, which tucks up under prose: the
          // margins keep the marker clear of both.
          <NoticeLine tone="neutral" className="mt-3 mb-4" actions={actions}>
            {/* A cause that carries a web address shows it as the conversation's link; any other
              stays the plain sentence the line clamps. */}
            {abortedText(S.chat.aborted(item))}
          </NoticeLine>
        );
      }
      case "llm_error": {
        const standing = { switchedTo, locked: ctx.lockedSettings };
        const notice = llmErrorNotice(item, { ...standing, helps: ctx.origin.length === 0 });
        // Whether there is something to do about it still.
        const due = last && item.sentAgainAtMs === undefined;
        const failure = {
          ...fatalFailure(item),
          ...standing,
        };
        return (
          <NoticeLine
            className={AFTER_NOTICE}
            title={notice.title}
            actions={failureActions(notice.help, failure, ctx, due)}
          >
            {/* What to do is said while it is there to do. */}
            {due
              ? notice.text || null
              : item.sentAgainAtMs !== undefined
                ? S.chat.failure.sentAgain
                : null}
          </NoticeLine>
        );
      }
      case "reconnect":
        return <ReconnectLine item={item} ctx={ctx} last={last} switchedTo={switchedTo} />;
      case "compaction":
        return <CompactionBanner item={item} ctx={ctx} />;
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
          <Marker variant="separator" className="my-3 text-xs">
            <MarkerContent className="min-w-0 wrap-break-word">
              {item.handover
                ? S.chat.modelChangedByTrace(name(item.from), name(item.to))
                : S.chat.modelChanged(name(item.from), name(item.to))}
            </MarkerContent>
          </Marker>
        );
      }
      case "missing_part":
        return (
          <Marker variant="separator" className="my-3 text-xs">
            <MarkerContent className="min-w-0 wrap-break-word">{S.chat.partMissing}</MarkerContent>
          </Marker>
        );
      case "mcp_connect":
        return <McpConnectBanner item={item} />;
      case "task_stats":
        return (
          <>
            {/* Root-session file references are a Task-level summary: task_stats is emitted only after the Task closes, and assistantText aggregates every assistant segment in that Task. */}
            {ctx.origin.length === 0 &&
              ctx.onOpenFile &&
              ctx.files &&
              item.assistantText.trim() !== "" && (
                <MessageFilesCard
                  text={item.assistantText}
                  workspace={ctx.workspace ?? null}
                  files={ctx.files}
                  onOpenFile={ctx.onOpenFile}
                  persistKey={`files-${item.id}`}
                />
              )}
            {/* Memory changes sit below the file list: same Task-level summary, but sourced from
              the structured tool record (stream model) rather than the reply text, so it also
              renders when the reply never named the files. */}
            {ctx.origin.length === 0 && item.memoryChanges !== undefined && (
              <MemoryChangesCard
                rows={item.memoryChanges}
                persistKey={`memory-${item.id}`}
                {...(ctx.deletedMemoryKeys ? { deletedKeys: ctx.deletedMemoryKeys } : {})}
                {...(ctx.onLocateMemoryChange ? { onLocateChange: ctx.onLocateMemoryChange } : {})}
                {...(ctx.onOpenMemory ? { onOpenPanel: ctx.onOpenMemory } : {})}
              />
            )}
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
          </>
        );
    }
  },
  (prev, next) =>
    prev.item === next.item &&
    prev.state === next.state &&
    prev.ctx === next.ctx &&
    prev.last === next.last &&
    prev.stopped === next.stopped &&
    prev.told === next.told &&
    prev.switchedTo === next.switchedTo &&
    sameList(prev.images, next.images),
);
