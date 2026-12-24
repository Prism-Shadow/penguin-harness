/**
 * One channel: its header, the stream of the loaded days — a separator per day, one bubble per
 * message, each body rendered as Markdown with its @-mentions kept as chips (stronger when
 * they address the reader), `system` messages as centred banners in the reader's own language,
 * ticket and session references as chips that open them, an unread divider at the read
 * cursor — and the composer beneath it. The view follows the stream while it is at the bottom;
 * scrolled up, new messages collect behind a pill that returns to the latest. Sitting at the
 * bottom of today marks this channel read, which is what clears its badge in the sidebar and
 * the rail. Nothing here delivers to an employee unless it is @-mentioned, and only inside
 * this channel's membership; the empty state and the header's "?" say so.
 *
 * Opening a channel assembles its whole first screen before the first render — today's day
 * file, then earlier ones until the stream holds enough messages or the day budget runs out
 * (initialDaysToLoad) — so the reader lands at the bottom of real history rather than on a
 * blank day, and without the scroll jump a prepend after the first paint would cost. Anything
 * older stays behind "earlier", which prepends one day file per click.
 *
 * The stream is drawn the way every chat client draws one, because a channel is read the way
 * every chat is: a run is the kit's Message (avatar, name, then its Bubbles) and each message a
 * Bubble — somebody else's on the left under its avatar and name in the muted fill, the reader's
 * own on the right in the accent's tint with neither, each bubble with its own time — and this
 * view decides who is speaking, which side a run stands on, and what hangs beside the name: the
 * relay chip from the second hop on, the whole @-chain rule in its hint.
 *
 * A `system` line is one sentence, so it stays one muted line rather than a Markdown body: the
 * server writes it twice — as English text and as a structured notice — and the notice is what
 * this renders (channel-notices.ts), falling back to the text for a line written before that
 * field existed.
 *
 * A channel the reader has not joined offers Join instead of the composer — people may read
 * every channel but post only in the ones they are in; joining asks first, because it is what
 * puts this channel's @-mentions in front of the reader from then on. An archived channel says
 * it is read-only. Only the messages are essential: the chart and the Project's member list feed
 * names and the invite picker, so a hiccup there degrades names to ids rather than blocking
 * the page.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import type { OrgChannelMessage } from "@prismshadow/penguin-server/api";
import type { OrgChannelDetail } from "@prismshadow/penguin-library-organization/types";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Bubble,
  BubbleContent,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Marker,
  MarkerContent,
  MarkerIcon,
  Message,
  MessageAvatar,
  MessageContent,
  MessageHeader,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  Skeleton,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  toast,
  useMessageScroller,
  useMessageScrollerScrollable,
} from "@prismshadow/penguin-kit";
import {
  ArchiveIcon,
  ArrowDownIcon,
  BellDotIcon,
  CircleAlertIcon,
  InfoIcon,
  SquareKanbanIcon,
  UserPlusIcon,
  type LucideIcon,
} from "lucide-react";

import {
  api,
  S,
  formatDateTime,
  useDocumentTitle,
  useAuth,
  orgKey,
  toastApiError,
  failureNode,
} from "@prismshadow/penguin-web/internal";

import { useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";
import { useCompany, useCompanyEvents } from "./company-state";

import { EmployeeAvatar, FACE_PX, PersonAvatar, personAvatarKind } from "./employee-avatar";
import { useOrg } from "./org-layout";
import { principalLabel } from "./shared";

import { ChannelComposer } from "./channel-composer";
import { useChannelDraft } from "./channel-draft";
import { ChannelHeader } from "./channel-header";
import { ChannelMessageBody, ChannelReaderProvider, MentionChip } from "./channel-markdown";
import { noticeText } from "./channel-notices";
import { JoinChannelConfirm } from "./channel-dialogs";
import { CitedFilePreview, type CitedFile } from "./cited-file-preview";
import { CitedFileOpenerProvider } from "./path-capsule";
import { DEFAULT_CHANNEL_ID, channelLabel } from "./channel-list";
import {
  channelMentionCandidates,
  mentionCandidates,
  mentionIsMe,
  mentionLabel,
  mentionNameHandles,
  mentionNote,
  mentionRuns,
} from "./channel-mentions";
import {
  appendMessage,
  bubbleShape,
  buildStream,
  clockTime,
  dayKind,
  earlierDay,
  hopChipShown,
  initialDaysToLoad,
  isOwnRun,
  joinedElsewhere,
  lastMessageId,
  messageCount,
  type ChannelDay,
  type StreamItem,
} from "./channel-stream";

import { parsePrincipal } from "./principals";

/**
 * The stream's scrollport reserves a scrollbar gutter at its inline end (stable, so it is there
 * whether or not the day overflows), which pulls the bubbles' right edge in from the column's.
 * The composer below sits in the same column, so it takes that gutter as its own end inset:
 * measured, because the gutter is the platform's scrollbar width (0 where scrollbars overlay).
 * Written as `--stream-gutter` on the shared column.
 */
function useStreamGutter() {
  const column = useRef<HTMLDivElement | null>(null);
  const viewport = useCallback((el: HTMLDivElement | null) => {
    if (el === null) return;
    const write = () => {
      const g = el.offsetWidth - el.clientWidth;
      column.current?.style.setProperty("--stream-gutter", `${Math.max(0, g)}px`);
    };
    write();
    const observer = new ResizeObserver(write);
    observer.observe(el);
    return () => {
      observer.disconnect();
      column.current?.style.removeProperty("--stream-gutter");
    };
  }, []);
  return { column, viewport };
}

/** What the first response fixes for this channel: today, the day list, and the read cursor the divider is drawn at. */
interface StreamMeta {
  today: string;
  /** Every day of this channel with a file, newest first. */
  days: string[];
  unreadAfterId: string | null;
}

export function ChannelView() {
  const { projectId, orgId, org } = useOrg();
  const params = useParams<{ channelId: string }>();
  const channelId = params.channelId ?? DEFAULT_CHANNEL_ID;
  const navigate = useNavigate();
  const company = useCompany();
  const { user } = useAuth();
  const [detail, setDetail] = useState<OrgChannelDetail | null>(null);
  const [detailError, setDetailError] = useState<ReactNode>(null);
  const [days, setDays] = useState<ChannelDay[] | null>(null);
  const [meta, setMeta] = useState<StreamMeta | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [employees, setEmployees] = useState<
    ReadonlyArray<{ agentId: string; name: string; title: string }>
  >([]);
  const [members, setMembers] = useState<string[]>([]);
  /** The cited file previewed beside the stream, for the channel it was opened in. */
  const [cited, setCited] = useState<{ channel: string; file: CitedFile } | null>(null);
  const citedFile =
    cited !== null && cited.channel === orgKey(projectId, orgId) + channelId ? cited.file : null;
  const openCited = useCallback(
    (file: CitedFile) => setCited({ channel: orgKey(projectId, orgId) + channelId, file }),
    [projectId, orgId, channelId],
  );
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [joining, setJoining] = useState(false);
  const [confirmJoin, setConfirmJoin] = useState(false);
  /** Messages that arrived while the view was scrolled up; shown on the pill. */
  const [pendingNew, setPendingNew] = useState(0);
  const [atBottom, setAtBottom] = useState(true);
  /** The scroller's commands, handed out by the bridge inside its provider. */
  const scroller = useRef<ReturnType<typeof useMessageScroller> | null>(null);
  const gutter = useStreamGutter();
  /** The newest id already posted as read: the cursor is written once per new tail, not per render. */
  const markedRef = useRef<string | null>(null);
  /**
   * Which opening load is still the current one. The walk back through earlier days is several
   * round trips long, and a channel switched during it would otherwise be overwritten by the
   * stream of the channel the reader left.
   */
  const loadSeq = useRef(0);
  /** What the sidebar's listing last said about this reader's membership (see joinedElsewhere). */
  const listedMemberRef = useRef<boolean | null>(null);
  const me = user?.userId ?? "";
  const myPrincipal = `user:${me}`;
  const myKey = orgKey(projectId, orgId);
  const label = detail === null ? channelId : channelLabel(detail, S.company.channels.allHands);
  useDocumentTitle(org ? `${org.name} · ${label}` : label);

  // Another channel's stream must not linger while this one loads: everything the stream
  // holds is keyed on the channel, the read marker included.
  useEffect(() => {
    setDays(null);
    setMeta(null);
    setError(null);
    setDetail(null);
    setDetailError(null);
    setPendingNew(0);
    setConfirmJoin(false);
    markedRef.current = null;
    listedMemberRef.current = null;
  }, [projectId, orgId, channelId]);

  const loadDetail = useCallback(async () => {
    try {
      const res = await api.getOrgChannel(projectId, orgId, channelId);
      setDetail(res);
      setDetailError(null);
    } catch (e) {
      setDetailError(failureNode(e, { what: "a channel's details could not be read" }));
    }
  }, [projectId, orgId, channelId]);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    /** Still the load this channel wants: a later one (or another channel) supersedes it. */
    const current = () => loadSeq.current === seq;
    // Names and invite candidates are best effort: the stream must not wait on them.
    void api
      .getOrgChart(projectId, orgId)
      .then((ch) =>
        setEmployees(
          ch.employees.map((e) => ({ agentId: e.agentId, name: e.name, title: e.title })),
        ),
      )
      .catch(() => undefined);
    void api
      .listMembers(projectId)
      .then((res) => setMembers(res.members.map((m) => m.userId)))
      .catch(() => undefined);
    void loadDetail();
    try {
      const res = await api.getOrgChannelMessages(projectId, orgId, channelId);
      if (!current()) return;
      let loaded: ChannelDay[] = [{ date: res.date, messages: res.messages }];
      try {
        // Walk back one day file at a time until the first screen holds history. Sequential
        // rather than parallel: how far back to go depends on how much each day turned out
        // to hold, and a quiet channel would otherwise pay for seven requests it does not need.
        for (;;) {
          const target = initialDaysToLoad(res.days, res.date, loaded);
          if (target === null) break;
          const older = await api.getOrgChannelMessages(projectId, orgId, channelId, target);
          if (!current()) return;
          loaded = [{ date: target, messages: older.messages }, ...loaded];
        }
      } catch {
        // An earlier day that fails is not fatal — today is already in hand and "earlier"
        // stays for another attempt — so the stream renders with what the walk did reach.
      }
      setDays(loaded);
      setMeta((prev) => ({
        today: res.date,
        days: res.days,
        // The divider stays where the first load put it: marking read must not move it out
        // from under the reader.
        unreadAfterId: prev?.unreadAfterId ?? res.lastReadId ?? null,
      }));
      setError(null);
    } catch (e) {
      if (!current()) return;
      setError(failureNode(e, { what: "a channel's messages could not be loaded" }));
    }
  }, [projectId, orgId, channelId, loadDetail]);
  useEffect(() => {
    void load();
  }, [load]);

  // A Join from the sidebar's own row reloads the listing, not this detail: without this the
  // view would keep offering Join under a channel the reader is already in (joinedElsewhere).
  const listedMember = company.channels?.find((c) => c.channelId === channelId)?.isMember ?? null;
  useEffect(() => {
    // Only once there is a detail to compare against: a listing read before the first detail
    // landed is not a membership this view has ever shown.
    if (detail === null) return;
    const previous = listedMemberRef.current;
    listedMemberRef.current = listedMember;
    if (joinedElsewhere(previous, listedMember, detail.isMember)) void loadDetail();
  }, [listedMember, detail, loadDetail]);

  const loadEarlier = async () => {
    if (days === null || meta === null || loadingEarlier) return;
    const target = earlierDay(meta.days, days[0]?.date ?? meta.today);
    if (target === null) return;
    setLoadingEarlier(true);
    try {
      const res = await api.getOrgChannelMessages(projectId, orgId, channelId, target);
      setDays((prev) =>
        prev === null || prev.some((d) => d.date === target)
          ? prev
          : [{ date: target, messages: res.messages }, ...prev],
      );
    } catch (e) {
      toastApiError(e);
    } finally {
      setLoadingEarlier(false);
    }
  };

  // A new message in THIS channel lands in the stream without a refetch. While the view is
  // at the bottom it simply appears; scrolled up, it counts towards the pill. Another
  // channel's message only moves its own badge, which the store owns. The append is decided
  // here, not inside a setDays updater: bumping the pill is a side effect and an updater must
  // stay pure. It reads the latest list through a ref rather than this render's `days`, so
  // two messages arriving before React re-renders both land instead of the second
  // overwriting the first.
  const latestDays = useRef(days);
  const atBottomRef = useRef(atBottom);
  atBottomRef.current = atBottom;
  latestDays.current = days;
  useCompanyEvents((ev) => {
    if (ev.type !== "org_channel" || orgKey(ev.projectId, ev.orgId) !== myKey) return;
    if (ev.channelId !== channelId) return;
    const current = latestDays.current;
    if (meta === null || current === null) return;
    const next = appendMessage(current, meta.today, ev.message);
    // Unchanged means the message is already in the stream — the reader's own, appended on send.
    if (next === current) return;
    latestDays.current = next;
    setDays(next);
    if (!atBottomRef.current) setPendingNew((n) => n + 1);
  });

  // The kit's scroller follows the stream while it is at the end, keeps the reader's place when
  // an earlier day lands above, and says where it stands; reaching the end clears the pill.
  const onAtEnd = useCallback((end: boolean) => {
    setAtBottom(end);
    if (end) setPendingNew(0);
  }, []);

  // Sitting at the bottom of the newest day marks this channel's tail as read and clears its
  // badge; the store's copy is cleared first so the sidebar does not wait for the round trip.
  const lastId = days === null ? null : lastMessageId(days);
  const { markChannelRead } = company;
  useEffect(() => {
    if (!atBottom || lastId === null || lastId === markedRef.current) return;
    markedRef.current = lastId;
    markChannelRead(channelId);
    void api
      .readOrgChannel(projectId, orgId, channelId, { upTo: lastId })
      .then(() => markChannelRead(channelId))
      .catch(() => undefined);
  }, [atBottom, lastId, markChannelRead, projectId, orgId, channelId]);

  // The unsent text outlives the view: leaving a channel (or reloading) must not lose it.
  const draft = useChannelDraft(projectId, orgId, channelId);

  const send = async (text: string): Promise<boolean> => {
    const leaving = draft.leave();
    try {
      const saved = await leaving?.saved;
      const msg = await api.sendOrgChannelMessage(projectId, orgId, channelId, { text }, saved);
      draft.discard();
      // One's own message brings the stream back to the end, wherever it was read from.
      requestAnimationFrame(() => scroller.current?.scrollToEnd());
      setDays((prev) =>
        prev === null ? prev : appendMessage(prev, meta?.today ?? msg.time.slice(0, 10), msg),
      );
      return true;
    } catch (e) {
      toastApiError(e);
      return false;
    } finally {
      leaving?.end();
    }
  };

  const join = async () => {
    if (joining) return;
    setJoining(true);
    setConfirmJoin(false);
    try {
      await api.addOrgChannelMember(projectId, orgId, channelId, { principal: myPrincipal });
      toast.success(S.company.channels.joined);
      await loadDetail();
      void company.reloadChannels();
    } catch (e) {
      toastApiError(e);
    } finally {
      setJoining(false);
    }
  };

  const names = useMemo(() => new Map(employees.map((e) => [e.agentId, e.name])), [employees]);
  const titles = useMemo(() => new Map(employees.map((e) => [e.agentId, e.title])), [employees]);
  const nameHandles = useMemo(() => mentionNameHandles(names), [names]);
  const employeeIds = useMemo(() => new Set(employees.map((e) => e.agentId)), [employees]);
  // Who the mention chips inside the rendered bodies are measured against. Memoized because it
  // is a context value: a fresh object per render would re-render every message body.
  const reader = useMemo(
    () => ({ names, titles, me, employeeIds }),
    [names, titles, me, employeeIds],
  );
  const memberPrincipals = useMemo(
    () => (detail === null ? null : new Set(detail.members.map((m) => m.principal))),
    [detail],
  );
  const candidates = useMemo(
    () =>
      channelMentionCandidates(
        mentionCandidates(employees, members, S.company.channels.mentionAll),
        memberPrincipals,
      ),
    [employees, members, memberPrincipals],
  );
  const stream = useMemo(
    () => (days === null ? [] : buildStream(days, { unreadAfterId: meta?.unreadAfterId ?? null })),
    [days, meta],
  );
  const earlier =
    days !== null && meta !== null ? earlierDay(meta.days, days[0]?.date ?? meta.today) : null;

  // A ticket named in a message opens as the dialog over the channel: the reader stays in
  // the conversation they were reading. A session has no in-place form and still navigates.
  const openTicket = (ticketId: string) => company.openTicket(projectId, orgId, ticketId);
  const scrollToMessage = (id: string) =>
    scroller.current?.scrollToMessage(id, { align: "center" });

  const renderText = (m: OrgChannelMessage) =>
    mentionRuns(m.text, nameHandles).map((run, i) =>
      run.mention === null ? (
        <span key={i}>{run.text}</span>
      ) : (
        <MentionChip
          key={i}
          raw={run.text}
          label={mentionLabel(run.mention, names, S.company.principalAll)}
          note={mentionNote(run.mention, titles)}
          me={mentionIsMe(run.mention, me, employeeIds)}
        />
      ),
    );

  const renderRefs = (m: OrgChannelMessage) => {
    // Destructured, so each id narrows to `string` inside the chips' closures too.
    const { ticket, session, replyTo } = m.refs ?? {};
    if (ticket === undefined && session === undefined && replyTo === undefined) return null;
    return (
      <span className="mt-1 flex max-w-full min-w-0 flex-wrap items-center gap-1.5 group-data-[slot=bubble-footer]/footer:contents">
        {ticket !== undefined && (
          <RefChip onClick={() => openTicket(ticket)} icon={SquareKanbanIcon}>
            {S.company.channels.ticketRef(ticket)}
          </RefChip>
        )}
        {session !== undefined && (
          <RefChip onClick={() => navigate(`/chat/${session}`)}>
            {S.company.channels.sessionRef}
          </RefChip>
        )}
        {replyTo !== undefined && (
          <RefChip onClick={() => scrollToMessage(replyTo)} title={S.company.channels.replyToJump}>
            {S.company.channels.replyTo}
          </RefChip>
        )}
      </span>
    );
  };

  const renderItem = (item: StreamItem, i: number) => {
    if (item.kind === "day") {
      const kind = meta === null ? "other" : dayKind(item.date, meta.today);
      const dayLabel =
        kind === "today"
          ? S.company.channels.today
          : kind === "yesterday"
            ? S.company.channels.yesterday
            : null;
      return (
        <MessageScrollerItem key={`day-${item.date}`} className="py-3">
          <Marker variant="separator" className="text-xs">
            <MarkerContent>
              {dayLabel !== null ? `${dayLabel} · ${item.date}` : item.date}
            </MarkerContent>
          </Marker>
        </MessageScrollerItem>
      );
    }
    if (item.kind === "unread") {
      return (
        <MessageScrollerItem key={`unread-${i}`} className="py-2">
          {/* What waits on the reader: the warning hue, on the mark. */}
          <Marker
            variant="separator"
            role="separator"
            aria-label={S.company.channels.unreadDivider}
            className="text-xs"
          >
            <MarkerIcon className="text-warning">
              <BellDotIcon />
            </MarkerIcon>
            <MarkerContent>{S.company.channels.unreadDivider}</MarkerContent>
          </Marker>
        </MessageScrollerItem>
      );
    }
    if (item.kind === "system") {
      const m = item.message;
      // The structured notice in the reader's language; a line from before that field, or of a
      // kind this build does not know, keeps the server's English sentence with its mentions.
      const notice =
        m.notice === undefined ? null : noticeText(m.notice, names, S.company.channels.notices);
      return (
        <MessageScrollerItem key={m.id} id={m.id} messageId={m.id} className="py-2">
          <Marker className="justify-center text-xs">
            <MarkerIcon>
              <InfoIcon />
            </MarkerIcon>
            <MarkerContent>
              <span className="sr-only">{S.company.channels.systemMessage} </span>
              {notice === null ? renderText(m) : notice}
              {/* A notice addressed to people keeps their chips: the sentence names the event,
                  the chips say who has to act on it. */}
              {notice !== null &&
                m.mentions.map((principal) => (
                  <span key={principal} className="ms-1">
                    <MentionChip
                      raw={`@${principal}`}
                      label={mentionLabel(principal, names, S.company.principalAll)}
                      note={mentionNote(principal, titles)}
                      me={mentionIsMe(principal, me, employeeIds)}
                    />
                  </span>
                ))}
              <Tooltip>
                <TooltipTrigger
                  render={<span className="ms-2 tabular-nums">{clockTime(m.time)}</span>}
                />
                <TooltipContent>{formatDateTime(m.time)}</TooltipContent>
              </Tooltip>
              {renderRefs(m)}
            </MarkerContent>
          </Marker>
        </MessageScrollerItem>
      );
    }
    const first = item.messages[0]!;
    const p = parsePrincipal(item.sender);
    const own = isOwnRun(item.sender, me);
    const senderName = principalLabel(item.sender, names);
    return (
      <MessageScrollerItem key={first.id} messageId={first.id} className="py-1.5">
        <Message align={own ? "end" : "start"}>
          {!own && (
            // Top-aligned beside the name: who is speaking is one mark, and an avatar tied to the
            // run's last bubble would drift a screenful below its own name.
            <MessageAvatar
              aria-hidden
              className={`size-9 min-w-9 self-start ${p.kind === "agent" ? "rounded-lg" : "rounded-full"}`}
            >
              {p.kind === "agent" ? (
                <EmployeeAvatar id={p.id} size={FACE_PX.message} className="rounded-lg" />
              ) : (
                <PersonAvatar kind={personAvatarKind(p.kind)} size={FACE_PX.message} />
              )}
            </MessageAvatar>
          )}
          <MessageContent className={`gap-1 ${own ? "items-end" : "items-start"}`}>
            {own ? (
              // A side and a tint are not something every reader can read.
              <span className="sr-only">{S.company.channels.you}</span>
            ) : (
              <MessageHeader className="flex-wrap gap-x-2 px-1">
                <span className="truncate font-semibold">{senderName}</span>
                {/* The relay chip names what it is and carries the @-chain rule in its hint:
                  "hop 3" alone tells a reader nothing about why a message arrived. */}
                {hopChipShown(item.hop) && (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <span className="font-normal">{S.company.channels.hop(item.hop)}</span>
                      }
                    />
                    <TooltipContent>{S.company.channels.hopInfo}</TooltipContent>
                  </Tooltip>
                )}
              </MessageHeader>
            )}
            {item.messages.map((m, i) => {
              const shape = bubbleShape(item, i, me);
              return (
                <ChannelBubble
                  key={m.id}
                  id={m.id}
                  own={shape.own}
                  last={shape.last}
                  time={m.time}
                  footer={renderRefs(m)}
                >
                  <ChannelMessageBody text={m.text} projectId={projectId} />
                </ChannelBubble>
              );
            })}
          </MessageContent>
        </Message>
      </MessageScrollerItem>
    );
  };

  const canPost = detail !== null && detail.isMember && !detail.archived;
  // The placeholder bubbles, the empty note, the failure and the stream take turns in one box:
  // each arrives with a fade instead of a cut.
  const streamBox = useRef<HTMLDivElement>(null);
  useSwapFade(
    streamBox,
    days === null
      ? error !== null
        ? "error"
        : "loading"
      : messageCount(days) === 0 && earlier === null
        ? "empty"
        : `stream:${myKey}:${channelId}`,
  );

  return (
    <ChannelReaderProvider reader={reader}>
      {/* A cited file a message names opens in the preview beside the stream. */}
      <CitedFileOpenerProvider open={openCited}>
        {/* No fill of its own: the shell's column paints the page, and goes clear over a wallpaper. */}
        <div data-page-top="" className="flex h-full min-h-0 flex-col">
          <ChannelHeader
            projectId={projectId}
            orgId={orgId}
            me={myPrincipal}
            detail={detail}
            employees={employees}
            projectMembers={members}
            onChanged={() => {
              void loadDetail();
              void company.reloadChannels();
            }}
          />
          {detailError !== null && detail === null && (
            // A card of the page, clear of the content card's corners.
            <Alert variant="destructive" role="alert" className="mx-3 mt-3 w-auto shrink-0 md:mx-4">
              <CircleAlertIcon />
              <AlertDescription>
                {S.company.channels.channelLoadFailed} · {detailError}
              </AlertDescription>
            </Alert>
          )}
          <div className="relative flex min-h-0 flex-1">
            <div
              ref={gutter.column}
              className="flex min-h-0 min-w-0 flex-1 flex-col px-3 pb-3 md:px-4 md:pb-4"
            >
              <div
                ref={streamBox}
                className="relative mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col"
              >
                {days === null && error !== null ? (
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>{error}</EmptyTitle>
                    </EmptyHeader>
                    <EmptyContent>
                      <Button variant="outline" onClick={() => void load()}>
                        {S.common.retry}
                      </Button>
                    </EmptyContent>
                  </Empty>
                ) : days === null ? (
                  <StreamSkeleton />
                ) : messageCount(days) === 0 && earlier === null ? (
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>{S.company.channels.empty}</EmptyTitle>
                      <EmptyDescription>{S.company.channels.emptyHint}</EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  // Remounted per channel: a new stream opens at its end.
                  <MessageScrollerProvider key={myKey + channelId} defaultScrollPosition="end">
                    <ScrollerBridge scroller={scroller} onAtEnd={onAtEnd} />
                    <MessageScroller>
                      <MessageScrollerViewport
                        ref={gutter.viewport}
                        preserveScrollOnPrepend
                        aria-label={S.company.channels.streamLabel(label)}
                      >
                        <MessageScrollerContent>
                          <MessageScrollerItem className="py-2">
                            {earlier !== null ? (
                              <div className="flex justify-center">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={loadingEarlier}
                                  onClick={() => void loadEarlier()}
                                >
                                  {loadingEarlier && <Spinner />}
                                  {loadingEarlier
                                    ? S.common.loading
                                    : S.company.channels.earlierDays}
                                </Button>
                              </div>
                            ) : (
                              <Marker className="justify-center text-xs">
                                <MarkerContent>{S.company.channels.noEarlier}</MarkerContent>
                              </Marker>
                            )}
                          </MessageScrollerItem>
                          {stream.map(renderItem)}
                        </MessageScrollerContent>
                      </MessageScrollerViewport>
                      <MessageScrollerButton
                        variant="outline"
                        size={pendingNew > 0 ? "sm" : "icon-sm"}
                        aria-label={
                          pendingNew > 0
                            ? S.company.channels.newMessages(pendingNew)
                            : S.chat.jumpToLatest
                        }
                      >
                        {pendingNew > 0 ? (
                          <>
                            {S.company.channels.newMessages(pendingNew)}
                            <ArrowDownIcon />
                          </>
                        ) : undefined}
                      </MessageScrollerButton>
                    </MessageScroller>
                  </MessageScrollerProvider>
                )}
              </div>
              {/* Inset by the scroller's reserved gutter, so the composer ends where the bubbles end. */}
              <div className="mx-auto w-full max-w-5xl pe-(--stream-gutter,0px)">
                {canPost ? (
                  <ChannelComposer
                    // Remounted per draft: the box starts from the text this channel was left with.
                    key={draft.key ?? channelId}
                    channel={label}
                    candidates={candidates}
                    names={names}
                    initialText={draft.initial}
                    onTextChange={draft.onTextChange}
                    outsideWords={draft.outside}
                    onSend={send}
                  />
                ) : detail !== null && detail.archived ? (
                  <Alert role="status" className="mt-3">
                    <ArchiveIcon />
                    <AlertDescription>{S.company.channels.archivedNotice}</AlertDescription>
                  </Alert>
                ) : detail !== null ? (
                  <Alert variant="warning" className="mt-3">
                    <UserPlusIcon />
                    <AlertDescription>{S.company.channels.notMemberNotice}</AlertDescription>
                    <AlertAction>
                      <Button size="sm" disabled={joining} onClick={() => setConfirmJoin(true)}>
                        {joining && <Spinner />}
                        {joining ? S.company.channels.joining : S.company.channels.join}
                      </Button>
                    </AlertAction>
                  </Alert>
                ) : null}
              </div>
            </div>
            {citedFile !== null && (
              // Beside the stream from md up; over it on a phone (later in order, so it paints on top).
              <aside
                aria-label={S.company.citedFile.panel}
                className="absolute inset-0 bg-background md:static md:w-[min(36rem,45%)] md:shrink-0 md:border-s"
              >
                <CitedFilePreview
                  projectId={projectId}
                  orgId={orgId}
                  file={citedFile}
                  onClose={() => setCited(null)}
                />
              </aside>
            )}
          </div>
          <JoinChannelConfirm
            open={confirmJoin}
            busy={joining}
            onClose={() => setConfirmJoin(false)}
            onConfirm={() => void join()}
          />
        </div>
      </CitedFileOpenerProvider>
    </ChannelReaderProvider>
  );
}

/**
 * What the body inside a bubble adds to the kit's Markdown: a spacer after the last block's last
 * line, so the time in the bubble's corner lands beside the words or under them and never over
 * them, and the inline-code chip one step deeper than the bubble's own fill (the Markdown prints
 * it in the same muted tint the bubble is drawn in).
 */
const BUBBLE_CODE = "[&_:not(pre)>code]:bg-foreground/10";
const BUBBLE_BODY = `[&_[data-slot=markdown]>:last-child]:after:inline-block [&_[data-slot=markdown]>:last-child]:after:w-12 [&_[data-slot=markdown]>:last-child]:after:content-[''] ${BUBBLE_CODE}`;

/**
 * One message of a run: the kit's Bubble — the muted fill for somebody else's, the accent's tint
 * for the reader's own (which side wrote it is an identity, not a judgement) — with the body, the
 * chips for what it refers to, and its own time at the end, so every message in a long run is
 * stamped and a touch reader sees it too. The last bubble of a run squares the corner nearest the
 * run's tail.
 */
/**
 * Inside the scroller's provider: hands its commands to the view and reports whether the
 * stream sits at its end (where reading marks the channel read and the pill clears).
 */
function ScrollerBridge({
  scroller,
  onAtEnd,
}: {
  scroller: { current: ReturnType<typeof useMessageScroller> | null };
  onAtEnd: (end: boolean) => void;
}) {
  const commands = useMessageScroller();
  const scrollable = useMessageScrollerScrollable();
  scroller.current = commands;
  const end = !scrollable.end;
  useEffect(() => onAtEnd(end), [end, onAtEnd]);
  return null;
}

function ChannelBubble({
  id,
  own,
  last,
  time,
  footer,
  children,
}: {
  id: string;
  own: boolean;
  last: boolean;
  /** The message's ISO time. */
  time: string;
  footer: ReactNode;
  children: ReactNode;
}) {
  const at = formatDateTime(time);
  const tail = last ? (own ? "rounded-br-sm" : "rounded-bl-sm") : "";
  const hasFooter = footer != null && footer !== false;
  const timestamp = (
    <Tooltip>
      <TooltipTrigger
        render={
          // On the reader's own, tinted bubble the muted ink falls under 4.5:1: the time
          // takes the bubble's ink there, small enough to stay quiet.
          <span
            className={`whitespace-nowrap text-xs tabular-nums ${hasFooter ? "ms-auto shrink-0 self-end" : "absolute end-3 bottom-1.5"} ${own ? "" : "text-muted-foreground"}`}
          >
            <span className="sr-only">{S.company.channels.sentAt(at)}</span>
            <span aria-hidden>{clockTime(time)}</span>
          </span>
        }
      />
      <TooltipContent>{at}</TooltipContent>
    </Tooltip>
  );
  return (
    <Bubble
      id={id}
      variant={own ? "tinted" : "muted"}
      align={own ? "end" : "start"}
      className="max-w-[88%] min-w-0 sm:max-w-[75%]"
    >
      <BubbleContent
        className={`relative max-w-full min-w-0 rounded-2xl px-3 py-1.5 ${tail} ${hasFooter ? BUBBLE_CODE : BUBBLE_BODY}`}
      >
        <div className="min-w-0">{children}</div>
        {hasFooter ? (
          <div
            data-slot="bubble-footer"
            className="group/footer mt-1 flex max-w-full min-w-0 flex-wrap items-center gap-1.5"
          >
            {footer}
            {timestamp}
          </div>
        ) : (
          timestamp
        )}
      </BubbleContent>
    </Bubble>
  );
}

/**
 * A small outline chip that opens what a message refers to. The message bubble itself is inert
 * — these chips are the only way out of it. A chip whose own text already names where it lands
 * ("工单 T-3", "查看会话") has no hint; one whose text does not ("回复") says where in its tooltip.
 */
function RefChip({
  onClick,
  icon: Icon,
  title,
  children,
}: {
  onClick: () => void;
  icon?: LucideIcon;
  /** Where the chip goes, as its hint reads it, when its text does not say so. */
  title?: string;
  children: string;
}) {
  const chip = (
    <Button
      variant="outline"
      size="xs"
      onClick={onClick}
      className="h-auto min-h-6 max-w-full min-w-0 rounded-full bg-background/60 px-2 font-normal"
    >
      {Icon !== undefined && <Icon className="shrink-0" />}
      <span className="min-w-0 wrap-anywhere whitespace-normal">{children}</span>
    </Button>
  );
  if (title === undefined) return chip;
  return (
    <Tooltip>
      <TooltipTrigger render={chip} />
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  );
}

/** Three bubble-shaped bands while the first day loads, on the side each will land on. */
function StreamSkeleton() {
  return (
    <div className="space-y-4 py-2" aria-busy="true">
      {[0, 1, 2].map((i) => {
        const own = i === 1;
        return (
          <div key={i} className="flex items-start gap-3">
            {!own && <Skeleton className="size-9 shrink-0 rounded-lg" />}
            <div className={`flex flex-1 flex-col gap-1 ${own ? "items-end" : "items-start"}`}>
              {!own && <Skeleton className="h-3 w-24" />}
              <Skeleton className={`h-8 rounded-2xl ${own ? "w-1/2" : "w-3/5"}`} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
