/**
 * Company mode's channel list — the sidebar group that stands where development mode lists
 * conversations. Folded, the same rows stay as their icons, each with its count on the corner; what
 * stands between and beside them (the headings, a row's own actions) goes. The all-hands channel is pinned at
 * the top under its localized label, then the channels the person is in, then the ones it is
 * not (each with a Join action, which asks first — people may join any channel), then the
 * archived ones folded away. A row carries its unread count and, when a message names the
 * reader, an "@me" badge.
 *
 * "New channel" is the group's own action beside its label rather than a pinned row above the
 * list; the organization's desks follow the list as their own group (org-session-groups.tsx).
 *
 * The list itself is the store's (company-state.tsx): one listing per organization, refreshed
 * when a message event says a counter moved, so the sidebar and the channel view never
 * disagree about what is unread.
 *
 * Built from the kit's Sidebar parts, as the shell's own nav is, with Kubai line marks in the
 * text colour (sidebar-glyph.tsx).
 */
import { useRef, useState, type Ref } from "react";
import { NavLink, useMatch, useNavigate } from "react-router";
import type { OrgChannelItem } from "@prismshadow/penguin-library-organization/types";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Badge,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  toast,
} from "@prismshadow/penguin-kit";
import { ChevronDownIcon, HashIcon, LogInIcon, PlusIcon, UsersIcon } from "kubai-icons-react/line";
import { CircleAlertIcon } from "lucide-react";
import type { KubaiIconComponent } from "kubai-icons-react";
import {
  OpenOnly,
  RowFill,
  S,
  SIDEBAR_ROW,
  api,
  orgChannelPath,
  toastApiError,
  useAuth,
} from "@prismshadow/penguin-web/internal";

import { usePresence } from "@prismshadow/penguin-library-workspace/web/motion";
import { useCompany } from "./company-state";

import { JoinChannelConfirm, NewChannelDialog } from "./channel-dialogs";
import { channelLabel, groupChannels, isAllHands } from "./channel-list";
import { SidebarGlyph } from "./sidebar-glyph";

/** A channel's mark in the sidebar: the hash, or two people for the all-hands channel. */
const sidebarChannelGlyph = (channelId: string): KubaiIconComponent =>
  isAllHands(channelId) ? UsersIcon : HashIcon;

/** What a row's badges add to its name for a reader who cannot see them. */
function badgeNote(channel: OrgChannelItem): string | null {
  if (channel.mentionsMe > 0) return S.company.channels.badgeMentions(channel.mentionsMe);
  if (channel.unread > 0) return S.company.channels.badgeUnread(channel.unread);
  return null;
}

/** Whether the route is on this channel. */
function useChannelActive(projectId: string, orgId: string, channelId: string): boolean {
  return useMatch(orgChannelPath(projectId, orgId, channelId)) !== null;
}

/**
 * "New channel", the channel group's action beside its label: a channel is made rarely and
 * belongs beside the list it joins, so it is not a pinned row (development mode's pinned slot
 * holds "New chat" because a conversation is made several times a day). The folded sidebar
 * carries no counterpart for the same reason. Creating one opens it.
 */
function NewChannelButton({
  projectId,
  orgId,
  onNavigate,
}: {
  projectId: string;
  orgId: string;
  onNavigate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const company = useCompany();
  const taken = (company.channels ?? []).map((c) => c.channelId);
  const label = S.company.channels.newChannel;
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <SidebarGroupAction
              aria-label={label}
              onClick={() => setOpen(true)}
              className="text-muted-foreground"
            />
          }
        >
          <SidebarGlyph icon={PlusIcon} />
        </TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
      <NewChannelDialog
        open={open}
        projectId={projectId}
        orgId={orgId}
        taken={taken}
        onClose={() => setOpen(false)}
        onCreated={(channel) => {
          setOpen(false);
          toast.success(S.company.channels.created);
          void company.reloadChannels();
          navigate(orgChannelPath(projectId, orgId, channel.channelId));
          onNavigate?.();
        }}
      />
    </>
  );
}

/**
 * Marks that come and go as messages are read keep their place while they fade out, and fade in
 * when a message arrives (DESIGN.md §Motion, presence); a leaving count keeps its last number.
 */
function useLastWhile<T>(value: T, show: boolean): T {
  const last = useRef(value);
  if (show) last.current = value;
  return last.current;
}

/** The "@me" badge on a row whose channel names the reader. */
function MentionBadge({ show }: { show: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  if (!usePresence(ref, show)) return null;
  return (
    <Badge ref={ref} variant="secondary" className="h-4 px-1.5">
      {S.company.channels.mentionChip}
    </Badge>
  );
}

/** The row's unread count. */
function UnreadBadge({ show, count }: { show: boolean; count: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = useLastWhile(count, show);
  if (!usePresence(ref, show)) return null;
  return (
    <SidebarMenuBadge ref={ref} aria-hidden>
      {shown > 99 ? "99+" : shown}
    </SidebarMenuBadge>
  );
}

/** One row: the channel's mark and label, its unread count, and the "@me" badge when a message names the reader. */
function ChannelRow({
  projectId,
  orgId,
  channel,
  onNavigate,
  join,
}: {
  projectId: string;
  orgId: string;
  channel: OrgChannelItem;
  onNavigate?: () => void;
  /** Offered beside the row for a channel the person has not joined. */
  join?: () => void;
}) {
  const label = channelLabel(channel, S.company.channels.allHands);
  const note = badgeNote(channel);
  const unread = channel.unread > 0;
  const active = useChannelActive(projectId, orgId, channel.channelId);
  const name = note !== null ? `${label} · ${note}` : label;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="compact"
        isActive={active}
        render={<NavLink to={orgChannelPath(projectId, orgId, channel.channelId)} />}
        onClick={() => onNavigate?.()}
        aria-label={name}
        // The purpose is not on screen: the hint carries it beside the name.
        tooltip={
          channel.purpose !== ""
            ? { hidden: false, children: `${label} · ${channel.purpose}` }
            : name
        }
        className={`${SIDEBAR_ROW} ${unread ? "font-medium text-sidebar-foreground" : "text-muted-foreground"}`}
      >
        <RowFill
          icon={
            <>
              <SidebarGlyph icon={sidebarChannelGlyph(channel.channelId)} />
              <span data-fold="rail" className="absolute inset-0">
                <RailCount count={channel.unread} mention={channel.mentionsMe > 0} />
              </span>
            </>
          }
        >
          <span className="min-w-0 flex-1 truncate">{label}</span>
          <MentionBadge show={channel.mentionsMe > 0} />
        </RowFill>
      </SidebarMenuButton>
      <OpenOnly>
        <UnreadBadge show={unread && join === undefined} count={channel.unread} />
        {join !== undefined && (
          /* Shown on hover and on focus, so a keyboard reaches it; the row's label keeps its
             width at rest. */
          <Tooltip>
            <TooltipTrigger
              render={
                <SidebarMenuAction
                  showOnHover
                  onClick={join}
                  aria-label={`${S.company.channels.join} · ${label}`}
                />
              }
            >
              <SidebarGlyph icon={LogInIcon} />
            </TooltipTrigger>
            <TooltipContent side="right">{S.company.channels.join}</TooltipContent>
          </Tooltip>
        )}
      </OpenOnly>
    </SidebarMenuItem>
  );
}

export function ChannelSidebar({
  projectId,
  orgId,
  onNavigate,
}: {
  projectId: string;
  orgId: string;
  onNavigate?: () => void;
}) {
  const company = useCompany();
  const { user } = useAuth();
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [joining, setJoining] = useState<string | null>(null);
  /** The channel whose Join was clicked, waiting on the prompt; null when nothing is asked. */
  const [pendingJoin, setPendingJoin] = useState<OrgChannelItem | null>(null);
  const channels = company.channels;

  const join = async (channel: OrgChannelItem) => {
    if (joining !== null) return;
    setJoining(channel.channelId);
    setPendingJoin(null);
    try {
      await api.addOrgChannelMember(projectId, orgId, channel.channelId, {
        principal: `user:${user?.userId ?? ""}`,
      });
      toast.success(S.company.channels.joined);
      // The listing is what the open channel's view watches to re-read its own detail, so
      // this one reload replaces the Join prompt there too (channel-stream.joinedElsewhere).
      await company.reloadChannels();
    } catch (e) {
      toastApiError(e);
    } finally {
      setJoining(null);
    }
  };

  const groups = groupChannels(channels ?? [], S.company.channels.allHands);
  const row = (channel: OrgChannelItem, joinable = false) => (
    <ChannelRow
      key={channel.channelId}
      projectId={projectId}
      orgId={orgId}
      channel={channel}
      {...(onNavigate ? { onNavigate } : {})}
      {...(joinable ? { join: () => setPendingJoin(channel) } : {})}
    />
  );

  const loaded = channels !== null;
  const nothing =
    loaded &&
    groups.allHands === null &&
    groups.mine.length === 0 &&
    groups.others.length === 0 &&
    groups.archived.length === 0;

  // Every group sits flush in the column (`px-0`): the shell's scroll area already insets its
  // rows, so a channel or a desk row has the nav rows' x, width and selected fill, and the
  // marks of all three share one axis.
  return (
    <>
      <SidebarGroup className="px-0">
        <OpenOnly>
          <SidebarGroupLabel>{S.company.channels.listTitle}</SidebarGroupLabel>
          <NewChannelButton
            projectId={projectId}
            orgId={orgId}
            {...(onNavigate ? { onNavigate } : {})}
          />
        </OpenOnly>
        <SidebarGroupContent>
          {!loaded || nothing ? (
            <OpenOnly>
              {loaded ? (
                <p className="px-2 text-xs text-muted-foreground">
                  {S.company.channels.noChannels}
                </p>
              ) : company.channelsError !== null ? (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertDescription>{company.channelsError}</AlertDescription>
                  <AlertAction>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => void company.reloadChannels()}
                    >
                      {S.common.retry}
                    </Button>
                  </AlertAction>
                </Alert>
              ) : (
                <SidebarMenu aria-busy="true">
                  {[0, 1, 2].map((i) => (
                    <SidebarMenuItem key={i}>
                      <SidebarMenuSkeleton showIcon />
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              )}
            </OpenOnly>
          ) : (
            <SidebarMenu compact>
              {groups.allHands !== null && row(groups.allHands)}
              {groups.mine.map((c) => row(c))}
            </SidebarMenu>
          )}
        </SidebarGroupContent>
      </SidebarGroup>
      {groups.others.length > 0 && (
        <SidebarGroup className="px-0">
          <OpenOnly>
            <SidebarGroupLabel className="gap-1.5">
              {S.company.channels.others}
              <span className="tabular-nums">{groups.others.length}</span>
            </SidebarGroupLabel>
          </OpenOnly>
          <SidebarGroupContent>
            <SidebarMenu compact>{groups.others.map((c) => row(c, true))}</SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      )}
      {groups.archived.length > 0 && (
        <Collapsible
          open={archivedOpen}
          onOpenChange={setArchivedOpen}
          className="group/collapsible"
        >
          <SidebarGroup className="px-0">
            <OpenOnly>
              <SidebarGroupLabel render={<CollapsibleTrigger />} className="w-full gap-1.5">
                {S.company.channels.archivedGroup}
                <span className="tabular-nums">{groups.archived.length}</span>
                <SidebarGlyph
                  icon={ChevronDownIcon}
                  className="ml-auto motion-chevron group-data-open/collapsible:rotate-180"
                />
              </SidebarGroupLabel>
            </OpenOnly>
            <CollapsibleContent>
              <SidebarGroupContent>
                <SidebarMenu compact>{groups.archived.map((c) => row(c))}</SidebarMenu>
              </SidebarGroupContent>
            </CollapsibleContent>
          </SidebarGroup>
        </Collapsible>
      )}
      <JoinChannelConfirm
        open={pendingJoin !== null}
        busy={joining !== null}
        onClose={() => setPendingJoin(null)}
        onConfirm={() => {
          if (pendingJoin !== null) void join(pendingJoin);
        }}
      />
    </>
  );
}

/**
 * The count on a folded row's corner, not a bare dot: the icons are the whole sidebar then, and
 * "something is waiting" without "how much" sends the reader back to unfolding it just to look. A
 * mention takes the warning hue; the row's name says it in words.
 */
function RailCount({ count, mention }: { count: number; mention: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const show = count > 0;
  const last = useLastWhile({ count, mention }, show);
  if (!usePresence(ref, show)) return null;
  return <RailCountMark ref={ref} count={last.count} mention={last.mention} />;
}

function RailCountMark({
  ref,
  count,
  mention,
}: {
  ref: Ref<HTMLSpanElement>;
  count: number;
  mention: boolean;
}) {
  return (
    <span
      ref={ref}
      aria-hidden
      className={`pointer-events-none absolute end-0 top-0 min-w-4 rounded-full px-1 text-center text-xs leading-4 font-semibold tabular-nums transition-colors duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) ${
        mention ? "bg-warning text-background" : "bg-muted-foreground/25 text-foreground"
      }`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
