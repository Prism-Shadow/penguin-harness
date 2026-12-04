/**
 * A channel's header, above its stream: the name (the localized label for the all-hands
 * channel, never its stored name) with the "?" that says what kind of channel this is and how
 * far an @-chain relays, the channel's own purpose beside it — nothing when the all-hands
 * channel has none, since what that channel is for is in the "?" — the members as a stack of
 * avatars opening a member popover — an employee row there opens its desk session — and the
 * actions: invite, leave, and the overflow menu with rename, purpose, archive and unarchive.
 *
 * Who may do what is the server's rule, not this file's: everything here is shown to a
 * person, who is a Project member and therefore may join, archive and unarchive — and may
 * invite once it is in the channel itself. The all-hands channel is the one exception the UI
 * itself enforces — it cannot be left, archived, or have its membership edited, so those
 * controls are simply absent, the missing archive row named by one muted line in the menu.
 * What that channel is stays in the header's "?", said once.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import type { OrgChannelDetail, OrgChannelMember } from "@prismshadow/penguin-server/api";
import {
  AvatarStack,
  Heading,
  ICONS,
  UserAvatar,
  menuPanelClass,
  usePortalPanel,
  type AvatarStackItem,
} from "@prismshadow/penguin-ui";
import {
  DoorOpenIcon,
  IconGlyph,
  LogOutIcon,
  MoreHorizontalIcon,
} from "@prismshadow/penguin-ui/icons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuList,
  DropdownMenuTrigger,
  ICON_GAP,
  ICON_SIZE,
  InfoPopover,
  Input,
  noAutofill,
  toastSuccess,
} from "@prismshadow/penguin-ui/primitives";

import { api, S, useProject, Truncated, toastApiError } from "@prismshadow/penguin-web/internal";

import { EmployeeAvatar, FACE_PX, useEmployeeAvatarSrc } from "./employee-avatar";
import { ChannelTextDialog } from "./channel-dialogs";
import { channelGlyph } from "./channel-sidebar";
import { channelLabel, inviteCandidates, isAllHands, type InviteCandidate } from "./channel-list";

import { parsePrincipal } from "./principals";

/** Opening a desk session (the open door): the member popover's employee rows, and the org chart's node menu. */
export const DESK_ICON = ICONS.doorOpen;

/** Members shown as avatars before the count takes over. */
const AVATAR_STACK = 3;

const PANEL_WIDTH = 288;

/** One member as an avatar: an employee's tile keyed by its agent id, a person's initial disc. */
function memberAvatarItem(member: OrgChannelMember): AvatarStackItem {
  const parsed = parsePrincipal(member.principal);
  return parsed.kind === "agent"
    ? { id: parsed.id, name: member.name }
    : {
        id: parsed.kind === "user" ? parsed.id : member.principal,
        name: member.name,
        kind: "user",
      };
}

/** One member's avatar: an employee's tile, a person's initial disc. */
function MemberAvatar({ member, size }: { member: OrgChannelMember; size: number }) {
  const item = memberAvatarItem(member);
  if (item.kind === "user") {
    return <UserAvatar userId={item.id} displayName={item.name} size={size} />;
  }
  return <EmployeeAvatar id={item.id} size={size} className="shrink-0 rounded-md" />;
}

/** The member list: who is in the channel, with an employee's desk session one click away. */
function MemberPopover({
  members,
  onOpenDesk,
  openingDesk,
}: {
  members: readonly OrgChannelMember[];
  /** Opens an employee's desk session; takes the member's principal. */
  onOpenDesk: (principal: string) => void;
  /** The principal whose desk is being opened, so the rows do not fire twice. */
  openingDesk: string | null;
}) {
  const [open, setOpen] = useState(false);
  const pictureOf = useEmployeeAvatarSrc();
  const { triggerRef, panelRef, position } = usePortalPanel({
    open,
    onClose: () => setOpen(false),
    estimatedHeight: Math.min(320, members.length * 32 + 24),
    panelWidth: PANEL_WIDTH,
  });
  const label = `${S.company.channels.memberList} · ${S.company.channels.memberCount(members.length)}`;
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-tooltip={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs text-gray-600 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-gray-100"
      >
        {/* The first few only: the count beside the stack already says how many there are. */}
        <AvatarStack
          items={members.slice(0, AVATAR_STACK).map((member) => {
            const item = memberAvatarItem(member);
            const src = item.kind === "user" ? undefined : pictureOf(item.id);
            return src === undefined ? item : { ...item, src };
          })}
          size={ICON_SIZE.groupHeaderAvatar}
        />
        <span className="tabular-nums">{S.company.channels.memberCount(members.length)}</span>
      </button>
      {open &&
        position &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={S.company.channels.memberList}
            style={{
              position: "fixed",
              top: position.topPx,
              bottom: position.bottomPx,
              left: position.left,
              width: PANEL_WIDTH,
            }}
            className={`${menuPanelClass} z-popover max-h-[60vh]`}
          >
            {members.length === 0 ? (
              <p className="px-2.5 py-1.5 text-xs text-gray-400 dark:text-gray-500">
                {S.company.channels.memberCount(0)}
              </p>
            ) : (
              members.map((m) => (
                <div
                  key={m.principal}
                  className={`flex items-center ${ICON_GAP.row} px-2.5 py-1.5 text-xs`}
                >
                  <MemberAvatar member={m} size={FACE_PX.row} />
                  <Truncated text={m.name} className="min-w-0 flex-1" />
                  {m.kind === "agent" && (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="shrink-0"
                      disabled={openingDesk !== null}
                      onClick={() => onOpenDesk(m.principal)}
                      leading={<DoorOpenIcon size={ICON_SIZE.inlineGlyph} />}
                    >
                      {S.company.openDesk}
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

/** The invite picker: everyone not in the channel yet, filtered by what is typed. */
function InvitePicker({
  candidates,
  query,
  onQuery,
  onPick,
  busy,
}: {
  candidates: readonly InviteCandidate[];
  query: string;
  onQuery: (value: string) => void;
  onPick: (candidate: InviteCandidate) => void;
  busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) onQuery("");
      }}
      className="shrink-0"
    >
      <DropdownMenuTrigger>
        <Button size="sm" onClick={() => setOpen(!open)} disabled={busy}>
          {S.company.channels.invite}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent bare portal={{ direction: "down", align: "right" }} menuClass="w-72">
        <div role="dialog" aria-label={S.company.channels.inviteTitle}>
          <div className="px-2 pb-1 pt-1.5">
            <Input
              size="sm"
              value={query}
              aria-label={S.company.channels.inviteSearch}
              placeholder={S.company.channels.inviteSearch}
              {...noAutofill}
              onChange={(e) => onQuery(e.target.value)}
            />
          </div>
          <div className="max-h-64 overflow-y-auto">
            {candidates.length === 0 ? (
              <p className="px-2.5 py-1.5 text-xs text-gray-400 dark:text-gray-500">
                {S.company.channels.inviteEmpty}
              </p>
            ) : (
              candidates.map((c) => (
                <DropdownMenuItem
                  key={c.principal}
                  density="sm"
                  disabled={busy}
                  onSelect={() => {
                    setOpen(false);
                    onQuery("");
                    onPick(c);
                  }}
                  glyph={
                    <MemberAvatar
                      member={{ principal: c.principal, name: c.name, kind: c.kind }}
                      size={FACE_PX.row}
                    />
                  }
                  trailing={c.detail ?? (c.kind === "user" ? S.company.channels.members : "")}
                >
                  {c.name}
                </DropdownMenuItem>
              ))
            )}
          </div>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ChannelHeader({
  projectId,
  orgId,
  me,
  detail,
  employees,
  projectMembers,
  onChanged,
}: {
  projectId: string;
  orgId: string;
  /** The reader's own principal (`user:<id>`) — what leaving removes. */
  me: string;
  /** The channel as the server last described it, members included; null while it loads. */
  detail: OrgChannelDetail | null;
  employees: ReadonlyArray<{ agentId: string; name: string; title: string }>;
  projectMembers: readonly string[];
  /** Re-read the channel (and the sidebar's listing) after a write. */
  onChanged: () => void;
}) {
  const navigate = useNavigate();
  const { setCurrentAgentId } = useProject();
  const [renameOpen, setRenameOpen] = useState(false);
  const [purposeOpen, setPurposeOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [openingDesk, setOpeningDesk] = useState<string | null>(null);

  // A channel switch must not leave the previous one's dialogs standing.
  const channelId = detail?.channelId ?? null;
  useEffect(() => {
    setRenameOpen(false);
    setPurposeOpen(false);
    setLeaveOpen(false);
    setArchiveOpen(false);
    setMenuOpen(false);
    setQuery("");
  }, [channelId]);

  if (detail === null) {
    return (
      <div className="flex h-12 shrink-0 items-center border-b border-gray-200 px-3 md:px-4 dark:border-gray-800" />
    );
  }

  const allHands = isAllHands(detail.channelId);
  const label = channelLabel(detail, S.company.channels.allHands);
  // The subtitle is the channel's own purpose and nothing else. The all-hands channel is seeded
  // without one and stays blank until somebody writes one: what it is for is the kind of channel
  // it is, which is the "?" beside the name, and standing text there would be a sentence the
  // reader re-reads on every visit to a channel it can never change. An invited channel without
  // a purpose says so instead, because writing one is a menu row away.
  const purpose =
    detail.purpose !== "" ? detail.purpose : allHands ? null : S.company.channels.purposeEmpty;
  const candidates = inviteCandidates(employees, projectMembers, detail.members, query);

  const openDesk = async (principal: string) => {
    const parsed = parsePrincipal(principal);
    if (parsed.kind !== "agent" || openingDesk !== null) return;
    const agentId = parsed.id;
    setOpeningDesk(principal);
    try {
      const desk = await api.getOrgDesk(projectId, orgId, agentId);
      setCurrentAgentId(agentId);
      navigate(`/chat/${desk.sessionId}`);
    } catch (e) {
      toastApiError(e);
    } finally {
      setOpeningDesk(null);
    }
  };

  const invite = async (candidate: InviteCandidate) => {
    setBusy(true);
    try {
      await api.addOrgChannelMember(projectId, orgId, detail.channelId, {
        principal: candidate.principal,
      });
      toastSuccess(S.company.channels.invited(candidate.name));
      onChanged();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  const leave = async (principal: string) => {
    setBusy(true);
    try {
      await api.removeOrgChannelMember(projectId, orgId, detail.channelId, principal);
      setLeaveOpen(false);
      toastSuccess(S.company.channels.left);
      onChanged();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  const setArchived = async (archived: boolean) => {
    setBusy(true);
    try {
      await api.patchOrgChannel(projectId, orgId, detail.channelId, { archived });
      setArchiveOpen(false);
      toastSuccess(archived ? S.company.channels.archived : S.company.channels.unarchived);
      onChanged();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  const patchText = async (body: { name?: string; purpose?: string }) => {
    await api.patchOrgChannel(projectId, orgId, detail.channelId, body);
    setRenameOpen(false);
    setPurposeOpen(false);
    toastSuccess(S.common.saved);
    onChanged();
  };

  return (
    <>
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-gray-200 px-3 py-1.5 md:px-4 dark:border-gray-800">
        <div className="flex min-w-0 flex-1 items-baseline gap-x-3 gap-y-1">
          {/* The name is a direct child of the heading, with the "?" right after it — the
              anchoring every other title in the app uses (OrgPage's own header included), and
              what test/disclosure-anchor.test.ts reads. The page's one h1, set on the h4 rung:
              a header row's title, not a page's display title. The row clips rather than wraps:
              the server caps a channel name at 100 characters and the tooltip carries it whole. */}
          <Heading
            level={4}
            as="h1"
            data-tooltip={label}
            className={`flex min-w-0 items-center overflow-hidden whitespace-nowrap ${ICON_GAP.row}`}
          >
            <span className="shrink-0 text-gray-400 dark:text-gray-500">
              <IconGlyph d={channelGlyph(detail.channelId)} size={FACE_PX.row} />
            </span>
            {label}
            {/* Two paragraphs, not one string per channel kind: what a hop is has to be
                readable here as well as from a relay chip's tooltip, and only the first half
                differs between the all-hands channel and an invited one. */}
            <InfoPopover label={label}>
              <span className="block">
                {allHands ? S.company.channels.allHandsInfo : S.company.channels.channelInfo}
              </span>
              <span className="mt-1.5 block">{S.company.channels.hopSummary}</span>
            </InfoPopover>
          </Heading>
          {/* The purpose reads as a subtitle on the same line, so the header stays one row. */}
          {purpose !== null && (
            <span
              data-tooltip={purpose}
              data-tooltip-content="text"
              className="hidden min-w-0 flex-1 truncate text-xs text-gray-500 sm:block dark:text-gray-400"
            >
              {purpose}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <MemberPopover
            members={detail.members}
            onOpenDesk={(principal) => void openDesk(principal)}
            openingDesk={openingDesk}
          />
          {/* Inviting is a member's action, and never edits the all-hands channel — which
              already holds everyone, so its candidate list is empty by construction. Both
              refusals are the server's rule (`all_hands_immutable`, `not_a_member`); the
              button is absent rather than dead. */}
          {!allHands && detail.isMember && !detail.archived && (
            <InvitePicker
              candidates={candidates}
              query={query}
              onQuery={setQuery}
              onPick={(c) => void invite(c)}
              busy={busy}
            />
          )}
          {!allHands && detail.isMember && !detail.archived && (
            <Button size="sm" disabled={busy} onClick={() => setLeaveOpen(true)}>
              <span className={`flex items-center ${ICON_GAP.tight}`}>
                <LogOutIcon size={ICON_SIZE.inlineGlyph} />
                {S.company.channels.leave}
              </span>
            </Button>
          )}
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen} className="shrink-0">
            <DropdownMenuTrigger>
              <button
                type="button"
                data-tooltip={S.company.channels.channelMenu}
                aria-label={`${S.company.channels.channelMenu}: ${label}`}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen(!menuOpen)}
                className="flex h-7 w-7 items-center justify-center rounded text-gray-400 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-700 dark:text-gray-500 dark:hover:bg-gray-800 dark:hover:text-gray-200"
              >
                <MoreHorizontalIcon size={ICON_SIZE.iconButton} filled />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              bare
              portal={{ direction: "down", align: "right" }}
              menuClass="w-44"
            >
              <DropdownMenuList density="sm">
                {!detail.archived && (
                  <>
                    <DropdownMenuItem
                      glyph={ICONS.pencil}
                      onSelect={() => {
                        setMenuOpen(false);
                        setRenameOpen(true);
                      }}
                    >
                      {S.company.channels.rename}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      glyph={ICONS.textLines}
                      onSelect={() => {
                        setMenuOpen(false);
                        setPurposeOpen(true);
                      }}
                    >
                      {S.company.channels.editPurpose}
                    </DropdownMenuItem>
                  </>
                )}
                {/* Archiving is a people-only action, and the Web App's caller is always a
                    person — an employee reaches channels through the CLI. */}
                {!allHands &&
                  (detail.archived ? (
                    <DropdownMenuItem
                      glyph={ICONS.archiveRestore}
                      onSelect={() => {
                        setMenuOpen(false);
                        void setArchived(false);
                      }}
                    >
                      {S.company.channels.unarchive}
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem
                      glyph={ICONS.archive}
                      onSelect={() => {
                        setMenuOpen(false);
                        setArchiveOpen(true);
                      }}
                    >
                      {S.company.channels.archive}
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuList>
              {/* The all-hands channel simply has no archive row; one short line says why it is
                  missing. What that channel IS belongs to the header's "?", and repeating the
                  whole paragraph here made a menu out of an explanation. */}
              {allHands && detail.archived === false && (
                <p className="px-2.5 py-1.5 text-xs text-fg-subtle">
                  {S.company.channels.allHandsNoArchive}
                </p>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <ChannelTextDialog
        open={renameOpen}
        title={S.company.channels.renameTitle}
        label={S.company.channels.nameField}
        initial={detail.name}
        required
        onClose={() => setRenameOpen(false)}
        onSubmit={(value) => patchText({ name: value })}
      />
      <ChannelTextDialog
        open={purposeOpen}
        title={S.company.channels.purposeTitle}
        label={S.company.channels.purpose}
        info={S.company.channels.purposeHint}
        initial={detail.purpose}
        multiline
        onClose={() => setPurposeOpen(false)}
        onSubmit={(value) => patchText({ purpose: value })}
      />
      <AlertDialog open={leaveOpen} onClose={() => (busy ? undefined : setLeaveOpen(false))}>
        <AlertDialogContent title={S.company.channels.leaveTitle}>
          <AlertDialogBody>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {S.company.channels.leaveConfirm(label)}
            </p>
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => (busy ? undefined : setLeaveOpen(false))}
              disabled={busy}
            >
              {S.common.cancel}
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => void leave(me)} disabled={busy}>
              {S.company.channels.leave}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={archiveOpen} onClose={() => (busy ? undefined : setArchiveOpen(false))}>
        <AlertDialogContent title={S.company.channels.archiveTitle}>
          <AlertDialogBody>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {S.company.channels.archiveConfirm(label)}
            </p>
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => (busy ? undefined : setArchiveOpen(false))}
              disabled={busy}
            >
              {S.common.cancel}
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => void setArchived(true)} disabled={busy}>
              {S.company.channels.archive}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
