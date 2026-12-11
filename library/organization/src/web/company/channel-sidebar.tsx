/**
 * Company mode's channel list — the sidebar group that stands where development mode lists
 * conversations, and the collapsed rail's icon-only twin. The all-hands channel is pinned at
 * the top under its localized label, then the channels the person is in, then the ones it is
 * not (each with a Join action, which asks first — people may join any channel), then the
 * archived ones folded away. A row carries its unread count and, when a message names the
 * reader, an "@me" badge.
 *
 * "New channel" is the group's own action beside its label rather than a pinned row above the
 * list; the organization's desks follow the list as their own group (org-session-groups.tsx).
 *
 * The list itself is the store's (company-state.tsx): one listing per organization, refreshed
 * when a message event says a counter moved, so the sidebar, the rail and the channel view
 * never disagree about what is unread.
 *
 * Built from the kit's Sidebar parts, as the shell's own nav is, with Kubai line marks in the
 * text colour (sidebar-glyph.tsx).
 */
import { useState } from "react";
import { NavLink, useMatch, useNavigate } from "react-router";
import type { OrgChannelItem } from "@prismshadow/penguin-library-organization/types";
import {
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
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarSeparator,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  toast,
} from "@prismshadow/penguin-kit";
import { ChevronRightIcon, HashIcon, PlusIcon, UsersIcon } from "kubai-icons-react/line";
import type { KubaiIconComponent } from "kubai-icons-react";
import { api, S, useAuth, orgChannelPath, toastApiError } from "@prismshadow/penguin-web/internal";

import { useCompany } from "./company-state";

import { JoinChannelConfirm, NewChannelDialog } from "./channel-dialogs";
import { channelLabel, groupChannels, isAllHands } from "./channel-list";
import { SidebarGlyph } from "./sidebar-glyph";

/** A channel's mark in the sidebar: the hash, or two people for the all-hands channel. */
export const sidebarChannelGlyph = (channelId: string): KubaiIconComponent =>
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
 * holds "New chat" because a conversation is made several times a day). The collapsed rail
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
  const link = (
    <SidebarMenuButton
      isActive={active}
      render={<NavLink to={orgChannelPath(projectId, orgId, channel.channelId)} />}
      onClick={() => onNavigate?.()}
      aria-label={note !== null ? `${label} · ${note}` : label}
      className={unread ? "font-medium text-sidebar-foreground" : "text-muted-foreground"}
    />
  );
  const content = (
    <>
      <SidebarGlyph icon={sidebarChannelGlyph(channel.channelId)} className="text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {channel.mentionsMe > 0 && (
        <Badge variant="warning" className="h-4 px-1.5">
          {S.company.channels.mentionChip}
        </Badge>
      )}
      {unread && (
        <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">
          {channel.unread > 99 ? "99+" : channel.unread}
        </span>
      )}
    </>
  );
  return (
    <SidebarMenuItem>
      {/* The purpose is not on screen: the hint carries it beside the name. */}
      {channel.purpose !== "" ? (
        <Tooltip>
          <TooltipTrigger render={link}>{content}</TooltipTrigger>
          <TooltipContent side="right">{`${label} · ${channel.purpose}`}</TooltipContent>
        </Tooltip>
      ) : (
        <SidebarMenuButton
          isActive={active}
          render={<NavLink to={orgChannelPath(projectId, orgId, channel.channelId)} />}
          onClick={() => onNavigate?.()}
          aria-label={note !== null ? `${label} · ${note}` : label}
          className={unread ? "font-medium text-sidebar-foreground" : "text-muted-foreground"}
        >
          {content}
        </SidebarMenuButton>
      )}
      {join !== undefined && (
        /* Shown on hover and on focus, so a keyboard reaches it; the row's label keeps its
           width at rest. */
        <SidebarMenuAction
          showOnHover
          onClick={join}
          className="w-auto rounded-md bg-sidebar-accent px-1.5 text-xs font-medium"
        >
          {S.company.channels.join}
        </SidebarMenuAction>
      )}
    </SidebarMenuItem>
  );
}

/** A run's title inside the list (My channels / Other channels), with how many it holds. */
function GroupTitle({ label, count }: { label: string; count: number }) {
  return (
    <li className="mt-1.5 flex h-7 items-center gap-1.5 px-2 text-xs font-medium text-muted-foreground first:mt-0.5">
      <span className="min-w-0 truncate">{label}</span>
      <span className="tabular-nums">{count}</span>
    </li>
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

  return (
    <SidebarGroup className="px-0">
      <SidebarGroupLabel>{S.company.channels.listTitle}</SidebarGroupLabel>
      <NewChannelButton projectId={projectId} orgId={orgId} {...(onNavigate ? { onNavigate } : {})} />
      <SidebarGroupContent>
        {channels === null ? (
          company.channelsError !== null ? (
            <div role="alert" className="flex items-center justify-between gap-2 px-2 py-1">
              <span className="min-w-0 text-xs text-destructive">{company.channelsError}</span>
              <Button size="xs" variant="outline" onClick={() => void company.reloadChannels()}>
                {S.common.retry}
              </Button>
            </div>
          ) : (
            <SidebarMenu aria-busy="true">
              {[0, 1, 2].map((i) => (
                <SidebarMenuItem key={i}>
                  <SidebarMenuSkeleton showIcon />
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          )
        ) : (
          <>
            <SidebarMenu>
              {groups.allHands !== null && row(groups.allHands)}
              {groups.mine.length > 0 && (
                <GroupTitle label={S.company.channels.mine} count={groups.mine.length} />
              )}
              {groups.mine.map((c) => row(c))}
              {groups.others.length > 0 && (
                <GroupTitle label={S.company.channels.others} count={groups.others.length} />
              )}
              {groups.others.map((c) => row(c, true))}
            </SidebarMenu>
            {groups.archived.length > 0 && (
              <Collapsible open={archivedOpen} onOpenChange={setArchivedOpen}>
                <CollapsibleTrigger
                  render={
                    <button
                      type="button"
                      className="mt-1.5 flex h-7 w-full items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  }
                >
                  <SidebarGlyph
                    icon={ChevronRightIcon}
                    box={14}
                    className={`motion-chevron ${archivedOpen ? "rotate-90" : ""}`}
                  />
                  <span className="min-w-0 truncate">
                    {`${S.company.channels.archivedGroup} (${groups.archived.length})`}
                  </span>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <SidebarMenu>{groups.archived.map((c) => row(c))}</SidebarMenu>
                </CollapsibleContent>
              </Collapsible>
            )}
            {groups.allHands === null &&
              groups.mine.length === 0 &&
              groups.others.length === 0 &&
              groups.archived.length === 0 && (
                <p className="px-2 pt-2 text-xs text-muted-foreground">
                  {S.company.channels.noChannels}
                </p>
              )}
          </>
        )}
      </SidebarGroupContent>
      <JoinChannelConfirm
        open={pendingJoin !== null}
        busy={joining !== null}
        onClose={() => setPendingJoin(null)}
        onConfirm={() => {
          if (pendingJoin !== null) void join(pendingJoin);
        }}
      />
    </SidebarGroup>
  );
}

/**
 * The count on a rail entry's corner, not a bare dot: the rail is the whole sidebar while
 * collapsed, and "something is waiting" without "how much" sends the reader back to expanding
 * it just to look. A mention takes the warning hue; the entry's name says it in words.
 */
export function RailCount({ count, mention }: { count: number; mention: boolean }) {
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute -end-0.5 -top-0.5 min-w-4 rounded-full px-1 text-center text-xs leading-4 font-semibold tabular-nums ${
        mention ? "bg-warning text-background" : "bg-muted-foreground/25 text-foreground"
      }`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

/** One channel on the collapsed rail: its mark, its unread count on the corner, and the selected fill while it is open. */
function ChannelRailRow({
  projectId,
  orgId,
  channel,
}: {
  projectId: string;
  orgId: string;
  channel: OrgChannelItem;
}) {
  const label = channelLabel(channel, S.company.channels.allHands);
  const note = badgeNote(channel);
  const name = note !== null ? `${label} · ${note}` : label;
  const active = useChannelActive(projectId, orgId, channel.channelId);
  return (
    <SidebarMenuButton
      aria-label={name}
      tooltip={name}
      isActive={active}
      render={<NavLink to={orgChannelPath(projectId, orgId, channel.channelId)} />}
      className="relative overflow-visible"
    >
      <SidebarGlyph icon={sidebarChannelGlyph(channel.channelId)} />
      {channel.unread > 0 && <RailCount count={channel.unread} mention={channel.mentionsMe > 0} />}
    </SidebarMenuButton>
  );
}

/**
 * The all-hands channel in the collapsed rail's top slot, the place development mode gives to
 * "last conversation": in company mode the place to go back to is the channel everyone is in.
 * With no organization yet, or before the organization's channels have been listed, the slot
 * keeps its place with the all-hands mark disabled, the way the rail mutes a page entry with
 * nowhere to go, so the entries below it never shift up and back down.
 */
export function DefaultChannelRailRow({
  org,
}: {
  org: { projectId: string; orgId: string } | null;
}) {
  const company = useCompany();
  const allHands = groupChannels(company.channels ?? []).allHands;
  if (org === null || allHands === null) {
    return (
      <SidebarMenuButton
        aria-label={S.company.channels.allHands}
        tooltip={S.company.channels.allHands}
        disabled
      >
        <SidebarGlyph icon={UsersIcon} />
      </SidebarMenuButton>
    );
  }
  return <ChannelRailRow projectId={org.projectId} orgId={org.orgId} channel={allHands} />;
}

/**
 * The collapsed rail's other channels, after a hairline: the same rows as icons, each carrying
 * its own count. The all-hands channel is not among them, since it holds the rail's top slot
 * (DefaultChannelRailRow). An organization with no other channel draws nothing here, not even
 * the hairline, so two hairlines never meet over an empty run.
 */
export function ChannelRailRows({ projectId, orgId }: { projectId: string; orgId: string }) {
  const company = useCompany();
  const groups = groupChannels(company.channels ?? [], S.company.channels.allHands);
  const rows = [...groups.mine, ...groups.others];
  if (rows.length === 0) return null;
  return (
    <>
      <SidebarSeparator />
      <SidebarMenu className="p-2">
        {rows.map((channel) => (
          <SidebarMenuItem key={channel.channelId}>
            <ChannelRailRow projectId={projectId} orgId={orgId} channel={channel} />
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </>
  );
}
