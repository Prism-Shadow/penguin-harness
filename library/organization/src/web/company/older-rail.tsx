/**
 * Company mode on the collapsed rail, which is still penguin-ui's: the channels and the desks as
 * icons, each with its count or its running dot. The sidebar on the kit folds to the same rows it
 * shows open, and this file goes.
 */
import { useState } from "react";
import { NavLink, useNavigate } from "react-router";
import type { OrgChannelItem } from "@prismshadow/penguin-library-organization/types";
import { GlyphIcon, ICONS, RailDivider, RailItem, railItemClass } from "@prismshadow/penguin-ui";
import {
  api,
  S,
  toneDot,
  toneSurface,
  useAuth,
  useProject,
  useLiveSessionStatuses,
  orgChannelPath,
  orgKey,
  toastApiError,
} from "@prismshadow/penguin-web/internal";

import { useCompany } from "./company-state";
import { channelLabel, groupChannels, isAllHands } from "./channel-list";
import { EmployeeAvatar, FACE_PX } from "./older-employee-avatar";
import { deskRows, orgRowActivity, ticketSessionTitles, type OrgDeskRow } from "./org-sessions";
import { tempSessionRows, useTempSessions, type TempSessionRow } from "./temp-session";

/** A channel (the hash sign): the mark every channel but the all-hands one wears. */
const CHANNEL_ICON = ICONS.hash;

/** The all-hands channel (two people): everyone in the organization is in it. */
const ALL_HANDS_ICON = ICONS.users;

const channelGlyph = (channelId: string): string =>
  isAllHands(channelId) ? ALL_HANDS_ICON : CHANNEL_ICON;

/** What a row's badges add to its name for a reader who cannot see them. */
function badgeNote(channel: OrgChannelItem): string | null {
  if (channel.mentionsMe > 0) return S.company.channels.badgeMentions(channel.mentionsMe);
  if (channel.unread > 0) return S.company.channels.badgeUnread(channel.unread);
  return null;
}

/** One channel on the collapsed rail: its glyph, its unread count on the corner, and the selected wash while it is open. */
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
  return (
    <NavLink
      to={orgChannelPath(projectId, orgId, channel.channelId)}
      data-tooltip={name}
      data-tooltip-placement="right"
      aria-label={name}
      className={({ isActive }) => railItemClass({ active: isActive })}
    >
      <GlyphIcon d={channelGlyph(channel.channelId)} size={18} />
      {channel.unread > 0 && (
        // The count itself, not a bare dot: the rail is the whole sidebar while
        // collapsed, and "something is waiting" without "how much" sends the reader
        // back to expanding it just to look.
        <span
          aria-hidden
          className={`absolute -right-0.5 -top-0.5 min-w-[14px] rounded-[var(--ui-radius-pill)] px-1 text-xs font-semibold leading-[14px] tabular-nums ${
            channel.mentionsMe > 0
              ? toneSurface.attention
              : "bg-gray-300 text-gray-800 dark:bg-gray-700 dark:text-gray-100"
          }`}
        >
          {channel.unread > 99 ? "99+" : channel.unread}
        </span>
      )}
    </NavLink>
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
    return <RailItem label={S.company.channels.allHands} glyph={ALL_HANDS_ICON} href="" disabled />;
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
      <RailDivider />
      {rows.map((channel) => (
        <ChannelRailRow
          key={channel.channelId}
          projectId={projectId}
          orgId={orgId}
          channel={channel}
        />
      ))}
    </>
  );
}

/**
 * Opening a desk: the store's row when one exists, and otherwise the desk endpoint, which
 * creates it — the same call the org chart's card makes, so the two entry points cannot
 * disagree about what "open the desk" means. `openSession` is how a Temporary row opens its
 * session.
 */
function useOpenDesk(projectId: string, orgId: string, onNavigate?: () => void) {
  const navigate = useNavigate();
  const company = useCompany();
  const { setCurrentAgentId } = useProject();
  const [opening, setOpening] = useState<string | null>(null);

  /** Opens an existing Session: the current Agent follows it, as every other list does. */
  const openSession = (sessionId: string, agentId: string) => {
    if (agentId !== "") setCurrentAgentId(agentId);
    navigate(`/chat/${sessionId}`);
    onNavigate?.();
  };

  const openDesk = async (agentId: string, sessionId: string | null) => {
    if (opening !== null) return;
    if (sessionId !== null) {
      openSession(sessionId, agentId);
      return;
    }
    setOpening(agentId);
    try {
      const desk = await api.getOrgDesk(projectId, orgId, agentId);
      // Freshly created: the row has to learn its Session id to mark itself as the open one.
      void company.reloadOrgChart();
      void company.reloadOrgSessions();
      openSession(desk.sessionId, agentId);
    } catch (e) {
      toastApiError(e);
    } finally {
      setOpening(null);
    }
  };
  return { openDesk, openSession, opening };
}

/** A Temporary row with what it draws besides its entry. */
interface TempRowView extends TempSessionRow {
  /** The employee's name, for the avatar and the tooltip. */
  name: string;
  activity: ReturnType<typeof orgRowActivity>;
}

/**
 * This organization's Temporary rows for the signed-in user, with what each draws: the title the
 * organization gives the session (the ticket's listing at open time until the route names it),
 * the employee's name, and the live run state. A desk session is left to its desk row.
 */
function useTempRows(
  projectId: string,
  orgId: string,
  desks: readonly OrgDeskRow[],
  activeSessionId: string | null,
): TempRowView[] {
  const company = useCompany();
  const { user } = useAuth();
  const live = useLiveSessionStatuses();
  const list = useTempSessions(user?.userId ?? null, projectId, orgId);
  const titles = ticketSessionTitles(company.orgSessions.get(orgKey(projectId, orgId)));
  return tempSessionRows(
    list,
    desks.map((d) => d.sessionId),
    activeSessionId,
  ).map((row) => {
    const named = titles.get(row.sessionId);
    const title = named ?? (row.title !== "" ? row.title : S.company.sessionList.untitledSession);
    const name =
      company.orgChart?.employees.find((e) => e.agentId === row.agentId)?.name ?? row.agentId;
    const status = live.get(row.sessionId);
    return { ...row, title, name, activity: status === undefined ? null : orgRowActivity(status) };
  });
}

/**
 * The collapsed rail's Temporary entries, after the desks and a hairline: avatars with their
 * running dots, drawn the way the desks are.
 */
export function TempSessionRailRows({ projectId, orgId }: { projectId: string; orgId: string }) {
  const company = useCompany();
  const live = useLiveSessionStatuses();
  const desks = deskRows(company.orgChart, company.orgSessions.get(orgKey(projectId, orgId)), live);
  const rows = useTempRows(projectId, orgId, desks, null);
  const { openSession } = useOpenDesk(projectId, orgId);
  if (rows.length === 0) return null;
  return (
    <>
      <RailDivider />
      {rows.map((row) => {
        const entry = S.company.sessionList.temporaryEntry(row.title);
        const name = row.activity !== null ? `${entry} · ${S.company.sessionList.running}` : entry;
        return (
          <button
            key={row.sessionId}
            type="button"
            data-tooltip={name}
            aria-label={name}
            onClick={() => openSession(row.sessionId, row.agentId)}
            className={railItemClass()}
          >
            <EmployeeAvatar id={row.agentId} size={18} className="rounded" />
            {row.activity !== null && (
              <span
                aria-hidden
                className={`absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full ${toneDot.busy}`}
              />
            )}
          </button>
        );
      })}
    </>
  );
}

/** The collapsed rail's desks: the same rows as avatars, each with its running dot. */
export function DeskRailRows({ projectId, orgId }: { projectId: string; orgId: string }) {
  const company = useCompany();
  const live = useLiveSessionStatuses();
  const desks = deskRows(company.orgChart, company.orgSessions.get(orgKey(projectId, orgId)), live);
  const { openDesk, opening } = useOpenDesk(projectId, orgId);
  if (desks.length === 0) return null;
  return (
    <>
      {desks.map((d) => {
        const missing = d.agentMissing === true;
        const running = orgRowActivity(d.status) !== null;
        const name = missing
          ? `${S.company.sessionList.deskOf(d.name)} · ${S.company.sessionList.agentMissing}`
          : running
            ? `${S.company.sessionList.deskOf(d.name)} · ${S.company.sessionList.running}`
            : S.company.sessionList.deskOf(d.name);
        return (
          <button
            key={d.agentId}
            type="button"
            data-tooltip={name}
            aria-label={name}
            disabled={opening === d.agentId}
            {...(missing ? { "aria-disabled": true } : {})}
            onClick={() => {
              if (!missing) void openDesk(d.agentId, d.sessionId);
            }}
            className={`${railItemClass()} disabled:opacity-60${missing ? " opacity-60" : ""}`}
          >
            <EmployeeAvatar id={d.agentId} size={FACE_PX.rail} className="rounded-md" />
            {running && (
              <span
                aria-hidden
                className={`absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full ${toneDot.busy}`}
              />
            )}
          </button>
        );
      })}
    </>
  );
}
