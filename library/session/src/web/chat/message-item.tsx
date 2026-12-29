/**
 * One item of a conversation as its row: which one becomes what. A message the person sent is the
 * kit's bubble, a reply its Markdown, a step one of the transcript's own lines; a block that the
 * harness put into a text folds into a line that names it.
 */
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import { memo, useState } from "react";
import { Link } from "react-router";
import type { ReactNode } from "react";
import {
  Bubble,
  BubbleContent,
  CopyButton,
  KeepRoom,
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

/** A sent message's time, and a copy button when there is text to copy. */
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

/** What a message carried: its images in one row above the text, its files in the next. */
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

/** The person's side of the conversation. */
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
 * The Retry on the line a run ended on: on the stream's last item, while no Task runs, and in the
 * main conversation, as the route knows no subagent's run.
 */
function retryOffer(ctx: StreamRenderContext, last: boolean): StreamRenderContext["onRetry"] {
  return last && ctx.origin.length === 0 && !ctx.taskRunning ? ctx.onRetry : undefined;
}

/**
 * Held from the press until the run it started takes it away, or is over with nothing sent. After a
 * refusal, which the page has said, it can be pressed again. `held`: it is not time yet.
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
 * What the button does that helps with a failed request; null where the page can't. `again`: the
 * Retry of its line.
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
 * where that is something else, then the details. A run is over a moment after its line stands: the
 * presses come with the line and are held that long.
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
 * The presses after such a line: its own, then its details. A fault of ours has its report there
 * (`reportLabel`), and that comes first.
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
 * A model request that is sent again and again: one line for all its attempts, which counts down to
 * the next one. A press belongs to one attempt: the line stays the same through all of them, so the
 * attempt is in the key that arms its presses anew. Only the main conversation has them, as the
 * routes know no subagent. Once it has given up, it ended the run, and helps like any line that
 * did.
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
  // The seconds are not announced. In a work group it stands as far in as the steps do.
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
        <KeepRoom room={notice.longest === null ? null : room}>
          {notice.countdown !== null && target !== null && left !== null && left > 0 ? (
            <CountdownText sentence={notice.countdown} seconds={left} wait={target} />
          ) : notice.help === null || due ? (
            notice.text
          ) : (
            S.chat.failure.tried(item.attempt)
          )}
        </KeepRoom>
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
 * The person's own words: web addresses and Session ids in them are links. The text that is copied
 * is the same.
 */
function UserText({ text }: { text: string }) {
  return <LinkedText text={text} plain={linkifySessionIds} />;
}

/**
 * A message the person sent, a prompt or a steer: the skills it calls, what it carried, its text
 * and its footer. `body` is the text as sent, without a line that says where it came from. Its
 * files are path lines in the text. Images are too, but for old Traces, which have them only as
 * items of their own (`images`); where there are both, the lines are drawn.
 */
export function SentMessage({
  body,
  images = [],
  atMs,
}: {
  body: string;
  /** Images that came as items of their own. */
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
            <Bubble variant="muted" align="end" className="max-w-2xl">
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
   * The stream's last item, but for the stats after it: a line a run ended on offers Retry there.
   */
  last?: boolean;
  /**
   * The message its stopped run holds, which a stop marker offers to put back in the message box.
   */
  stopped?: StoppedMessage;
  /** On a stop marker: the steps over it say already that the run was stopped. */
  told?: boolean;
  /**
   * The model the conversation has gone on to since: a request that failed on another can be sent
   * again.
   */
  switchedTo?: ModelRefDto;
  /** A prompt's images that came as items behind it. */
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
        // First: this notice carries the harness's stamp too.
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
        const orgTrigger = parseOrgTriggerMessage(item.text);
        const afterOrgTrigger = orgTrigger ? orgTrigger.rest : item.text;
        // Source block for a scheduled-task trigger: collapsed into a single-line notice, with the task's prompt body rendered as usual (verbatim on the Trace page).
        const scheduled = parseScheduledMessage(afterOrgTrigger);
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
        // It came into the running Task: the same line, and no new turn.
        const done = parseBackgroundTaskDoneMessage(item.text);
        if (done)
          return (
            <BackgroundDoneBanner done={done.done} body={done.rest} persistKey={`bg-${item.id}`} />
          );
        return null; // unreachable: the reducer only creates this kind from a parsed notice
      }
      case "user_steering":
        // A steer is the person's message, where the Agent received it. Its images came both ways,
        // or, in an old Trace, only as items.
        return <SentMessage body={item.text} images={item.images ?? []} atMs={item.atMs} />;
      case "user_image":
        // A prompt with no text. The browser asks the machine the Session lives on for its images.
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
        // With no footer: the turn's stats line has its time, and copies all of the turn's text.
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
        // One model id under two providers is told apart by the pair.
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
