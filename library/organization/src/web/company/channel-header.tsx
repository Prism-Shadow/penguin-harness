/**
 * A channel's header, above its stream: the name (the localized label for the all-hands
 * channel, never its stored name) with the "?" that says what kind of channel this is and how
 * far an @-chain relays, the channel's own purpose beside it — nothing when the all-hands
 * channel has none, since what that channel is for is in the "?" — the members as a stack of
 * avatars opening a member popover — an employee row there opens its desk session — invite,
 * and one menu with the channel's actions: rename, purpose, leave, archive and unarchive. It is
 * the kit's ChatHeader.
 *
 * Who may do what is the server's rule, not this file's: everything here is shown to a
 * person, who is a Project member and therefore may join, archive and unarchive — and may
 * invite once it is in the channel itself. The all-hands channel is the one exception the UI
 * itself enforces — it cannot be left, archived, or have its membership edited, so those
 * controls are simply absent, the missing archive row named by one muted line in the menu.
 * What that channel is stays in the header's "?", said once.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useNavigate } from "react-router";
import type {
  OrgChannelDetail,
  OrgChannelMember,
} from "@prismshadow/penguin-library-organization/types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AvatarGroup,
  Button,
  ChatHeader,
  ChatHeaderActions,
  ChatHeaderContent,
  ChatHeaderDescription,
  ChatHeaderTitle,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  InfoPopover,
  GlideHighlight,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import { DoorOpenIcon, EllipsisIcon, UserPlusIcon } from "lucide-react";

import {
  api,
  MENU_KEY,
  S,
  useProject,
  Truncated,
  toastApiError,
} from "@prismshadow/penguin-web/internal";

import { EmployeeAvatar, FACE_PX, PersonAvatar, personAvatarKind } from "./employee-avatar";
import { ChannelTextDialog } from "./channel-dialogs";
import { channelIcon } from "./shared";
import { channelLabel, inviteCandidates, isAllHands, type InviteCandidate } from "./channel-list";

import { parsePrincipal } from "./principals";

/** Opening a desk session (the open door): the member popover's employee rows, and the org chart's node menu. */
export const DESK_ICON = DoorOpenIcon;

/**
 * In a short header the name keeps 5rem. For that the row first says less, then Invite and the members
 * go into the menu, and in the shortest the channel's mark goes, which keeps its box: a fold moves by
 * it. Its place closes with the row, pixel by pixel, so the name doesn't jump into it. The row is
 * measured without the window's own buttons (window-chrome.css).
 */
const INVITE_ON_ROW = "@max-2xs/channel:hidden";
const MEMBERS_ON_ROW = "@max-3xs/channel:hidden";
const MARK =
  // ui-allow hand-width: the mark's place closes with the row's own width, pixel by pixel.
  "w-[clamp(0px,100cqi-11rem+--spacing(4),--spacing(4))] me-[clamp(--spacing(-2),100cqi-11rem+--spacing(4),0px)] @max-[11rem]/channel:opacity-0";

type ButtonRef = RefObject<HTMLButtonElement | null>;

/**
 * Where a popover stands and where its focus goes back: at its own button, or at the menu's while its
 * own is not on the row. It is asked again as the row changes under an open one.
 */
function usePlace(own: ButtonRef, menu: ButtonRef) {
  return useMemo(() => {
    const button = () => (own.current?.checkVisibility() ? own.current : menu.current);
    const anchor = {
      getBoundingClientRect: () => button()?.getBoundingClientRect() ?? new DOMRect(),
      get contextElement() {
        return menu.current?.parentElement ?? undefined;
      },
    };
    return { button, anchor };
  }, [own, menu]);
}

/** Members shown as avatars before the count takes over. */
const AVATAR_STACK = 3;

/** One member's avatar: an employee's tile, a person's default glyph. */
function MemberAvatar({
  member,
  size,
  className,
}: {
  member: OrgChannelMember;
  size: number;
  className?: string;
}) {
  const parsed = parsePrincipal(member.principal);
  if (parsed.kind === "agent") {
    return <EmployeeAvatar id={parsed.id} size={size} className={cn("rounded-md", className)} />;
  }
  return (
    <PersonAvatar
      kind={personAvatarKind(parsed.kind)}
      size={size}
      {...(className !== undefined ? { className } : {})}
    />
  );
}

/** The first few members as overlapping avatars: an employee's face, a person's glyph. */
function MemberStack({ members }: { members: readonly OrgChannelMember[] }) {
  return (
    <AvatarGroup aria-hidden className="-space-x-1">
      {members.slice(0, AVATAR_STACK).map((member, i) => (
        <MemberAvatar
          key={member.principal}
          member={member}
          size={20}
          {...(i === 0 ? {} : { className: "@max-sm/channel:hidden" })}
        />
      ))}
    </AvatarGroup>
  );
}

/** The member list: who is in the channel, with an employee's desk session one click away. */
function MemberPopover({
  members,
  onOpenDesk,
  openingDesk,
  open,
  onOpenChange,
  trigger,
  menu,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ButtonRef;
  menu: ButtonRef;
  members: readonly OrgChannelMember[];
  /** Opens an employee's desk session; takes the member's principal. */
  onOpenDesk: (principal: string) => void;
  /** The principal whose desk is being opened, so the rows do not fire twice. */
  openingDesk: string | null;
}) {
  const place = usePlace(trigger, menu);
  const label = `${S.company.channels.memberList} · ${S.company.channels.memberCount(members.length)}`;
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              ref={trigger}
              render={
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={label}
                  className={`shrink-0 gap-1.5 px-1.5 text-muted-foreground ${MEMBERS_ON_ROW}`}
                />
              }
            >
              {/* The first few only: the count beside the stack already says how many there are. */}
              <MemberStack members={members} />
              <span className="text-xs tabular-nums @max-sm/channel:hidden">
                {S.company.channels.memberCount(members.length)}
              </span>
              {/* In a narrow header the number alone; the button's name says what it counts. */}
              <span className="hidden text-xs tabular-nums @max-sm/channel:inline">
                {members.length}
              </span>
            </PopoverTrigger>
          }
        />
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <PopoverContent
        align="end"
        anchor={place.anchor}
        finalFocus={place.button}
        aria-label={S.company.channels.memberList}
        className="max-h-80 w-72 overflow-y-auto p-1.5"
      >
        {members.length === 0 ? (
          <Item size="sm">
            <ItemContent>
              <ItemDescription>{S.company.channels.memberCount(0)}</ItemDescription>
            </ItemContent>
          </Item>
        ) : (
          // One row shape for an employee and a person: 32px, no border, the avatar and the name.
          // An employee's row carries the way to its desk at the trailing edge, shown while the
          // row is pointed at or holds the focus (always on a touch screen, which has neither).
          <GlideHighlight
            itemSelector="[data-slot=item]"
            render={<ItemGroup aria-label={S.company.channels.memberList} className="gap-0" />}
          >
            {members.map((m) => (
              <Item
                key={m.principal}
                size="xs"
                className="group/member min-h-8 flex-nowrap border-0 px-2 py-0"
              >
                <ItemMedia>
                  <MemberAvatar member={m} size={FACE_PX.row} />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>
                    <Truncated text={m.name} />
                  </ItemTitle>
                </ItemContent>
                {m.kind === "agent" && (
                  <ItemActions className="opacity-0 group-focus-within/member:opacity-100 group-hover/member:opacity-100 pointer-coarse:opacity-100">
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`${S.company.openDesk}: ${m.name}`}
                            disabled={openingDesk !== null}
                            onClick={() => onOpenDesk(m.principal)}
                          />
                        }
                      >
                        {openingDesk === m.principal ? <Spinner /> : <DoorOpenIcon />}
                      </TooltipTrigger>
                      <TooltipContent>{S.company.openDesk}</TooltipContent>
                    </Tooltip>
                  </ItemActions>
                )}
              </Item>
            ))}
          </GlideHighlight>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** The invite picker: everyone not in the channel yet, filtered by what is typed. */
function InvitePicker({
  candidates,
  query,
  onQuery,
  onPick,
  busy,
  open,
  onOpenChange,
  trigger,
  menu,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ButtonRef;
  menu: ButtonRef;
  candidates: readonly InviteCandidate[];
  query: string;
  onQuery: (value: string) => void;
  onPick: (candidate: InviteCandidate) => void;
  busy: boolean;
}) {
  const place = usePlace(trigger, menu);
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) onQuery("");
      }}
    >
      <PopoverTrigger
        ref={trigger}
        render={
          <Button
            variant="outline"
            size="sm"
            className={`shrink-0 ${INVITE_ON_ROW}`}
            disabled={busy}
          />
        }
      >
        <UserPlusIcon />
        {/* Icon-only in a narrow header, so the channel's name keeps the row. */}
        <span className="@max-md/channel:sr-only">{S.company.channels.invite}</span>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        anchor={place.anchor}
        finalFocus={place.button}
        aria-label={S.company.channels.inviteTitle}
        className="w-72 p-0"
      >
        {/* The candidates are filtered by inviteCandidates (names and ids, any script), so the
            command list keeps its own filter off and only lends the keyboard. */}
        <Command shouldFilter={false}>
          <CommandInput
            value={query}
            onValueChange={onQuery}
            aria-label={S.company.channels.inviteSearch}
            placeholder={S.company.channels.inviteSearch}
            autoComplete="off"
            data-1p-ignore
          />
          <CommandList className="max-h-64">
            <CommandEmpty>{S.company.channels.inviteEmpty}</CommandEmpty>
            {candidates.map((c) => (
              <CommandItem
                key={c.principal}
                value={c.principal}
                disabled={busy}
                onSelect={() => {
                  onOpenChange(false);
                  onQuery("");
                  onPick(c);
                }}
              >
                <MemberAvatar
                  member={{ principal: c.principal, name: c.name, kind: c.kind }}
                  size={FACE_PX.row}
                />
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {c.detail ?? (c.kind === "user" ? S.company.channels.members : "")}
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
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
  const [inviteOpen, setInviteOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  /** Read as the menu opens: what is a row of it, its button not being on the header. */
  const [inMenu, setInMenu] = useState({ members: false, invite: false });
  const membersButton = useRef<HTMLButtonElement>(null);
  const inviteButton = useRef<HTMLButtonElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const row = useRef<HTMLElement>(null);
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
    setInviteOpen(false);
    setMembersOpen(false);
    setQuery("");
  }, [channelId]);

  // A button that has the focus as the row gets too short for it hands it to the menu it goes into.
  useEffect(() => {
    if (row.current === null) return;
    const watch = new ResizeObserver(() => {
      const at = document.activeElement;
      const isOurs = at === membersButton.current || at === inviteButton.current;
      if (isOurs && at?.checkVisibility() === false) menuButton.current?.focus();
    });
    watch.observe(row.current);
    return () => watch.disconnect();
  }, [channelId]);

  if (detail === null) {
    return <ChatHeader data-top-row="padded" className="shrink-0 px-3 md:px-4" />;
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
  const canEditMembers = !allHands && detail.isMember && !detail.archived;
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
      toast.success(S.company.channels.invited(candidate.name));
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
      toast.success(S.company.channels.left);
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
      toast.success(archived ? S.company.channels.archived : S.company.channels.unarchived);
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
    toast.success(S.common.saved);
    onChanged();
  };

  const Glyph = channelIcon(detail.channelId);
  return (
    <>
      <ChatHeader
        ref={row}
        data-top-row="padded"
        className="@container/channel shrink-0 px-3 md:px-4"
      >
        <Glyph
          aria-hidden
          data-fold-title=""
          className={`h-4 shrink-0 text-muted-foreground ${MARK}`}
        />
        {/* One line in the window's thin bar, the topic after the name and the first to give way; a
            phone's bar has room for two. */}
        <ChatHeaderContent className="flex-row items-center gap-2 max-md:pointer-coarse:flex-col max-md:pointer-coarse:items-start max-md:pointer-coarse:gap-0">
          {/* The page's one heading, at a header row's size; the bar's title truncates and
              carries the whole name in its tooltip (the server caps a name at 100 characters). */}
          <div className="flex min-w-0 items-center gap-1.5">
            <ChatHeaderTitle aria-level={1}>{label}</ChatHeaderTitle>
            {/* The one fact the header lacks: who is in the channel and whether it can be left. */}
            <InfoPopover subject={label}>
              {allHands ? S.company.channels.allHandsInfo : S.company.channels.channelInfo}
            </InfoPopover>
          </div>
          {purpose !== null && (
            <ChatHeaderDescription className="min-w-0 shrink-[9999] max-md:pointer-coarse:max-w-full pointer-fine:@max-lg/channel:hidden">
              {purpose}
            </ChatHeaderDescription>
          )}
        </ChatHeaderContent>
        <ChatHeaderActions className="gap-1.5">
          <MemberPopover
            members={detail.members}
            onOpenDesk={(principal) => void openDesk(principal)}
            openingDesk={openingDesk}
            open={membersOpen}
            onOpenChange={setMembersOpen}
            trigger={membersButton}
            menu={menuButton}
          />
          {/* Inviting is a member's action, and never edits the all-hands channel — which
              already holds everyone, so its candidate list is empty by construction. Both
              refusals are the server's rule (`all_hands_immutable`, `not_a_member`); the
              button is absent rather than dead. */}
          {canEditMembers && (
            <InvitePicker
              candidates={candidates}
              query={query}
              onQuery={setQuery}
              onPick={(c) => void invite(c)}
              busy={busy}
              open={inviteOpen}
              onOpenChange={setInviteOpen}
              trigger={inviteButton}
              menu={menuButton}
            />
          )}
          <DropdownMenu
            open={menuOpen}
            onOpenChange={(next) => {
              if (next) {
                const isOff = ({ current }: ButtonRef) => current?.checkVisibility() === false;
                setInMenu({ members: isOff(membersButton), invite: isOff(inviteButton) });
              }
              setMenuOpen(next);
            }}
          >
            <Tooltip>
              <TooltipTrigger
                render={
                  <DropdownMenuTrigger
                    render={
                      <Button
                        ref={menuButton}
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`${S.company.channels.channelMenu}: ${label}`}
                      />
                    }
                  >
                    <EllipsisIcon />
                  </DropdownMenuTrigger>
                }
              />
              <TooltipContent>{S.company.channels.channelMenu}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="w-52">
              {inMenu.members && (
                <DropdownMenuItem hotkey={MENU_KEY.members} onSelect={() => setMembersOpen(true)}>
                  {`${S.company.channels.members} · ${detail.members.length}`}
                </DropdownMenuItem>
              )}
              {canEditMembers && inMenu.invite && (
                <DropdownMenuItem
                  hotkey={MENU_KEY.invite}
                  disabled={busy}
                  onSelect={() => setInviteOpen(true)}
                >
                  {S.company.channels.invite}
                </DropdownMenuItem>
              )}
              {!detail.archived && (
                <>
                  <DropdownMenuItem hotkey={MENU_KEY.rename} onSelect={() => setRenameOpen(true)}>
                    {S.company.channels.rename}
                  </DropdownMenuItem>
                  <DropdownMenuItem hotkey={MENU_KEY.edit} onSelect={() => setPurposeOpen(true)}>
                    {S.company.channels.editPurpose}
                  </DropdownMenuItem>
                </>
              )}
              {canEditMembers && (
                <DropdownMenuItem
                  hotkey={MENU_KEY.leave}
                  disabled={busy}
                  onSelect={() => setLeaveOpen(true)}
                >
                  {S.company.channels.leave}
                </DropdownMenuItem>
              )}
              {/* Archiving is a people-only action, and the Web App's caller is always a
                  person — an employee reaches channels through the CLI. */}
              {!allHands && (
                <>
                  <DropdownMenuSeparator />
                  {detail.archived ? (
                    <DropdownMenuItem
                      hotkey={MENU_KEY.archive}
                      onSelect={() => void setArchived(false)}
                    >
                      {S.company.channels.unarchive}
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem
                      hotkey={MENU_KEY.archive}
                      variant="destructive"
                      onSelect={() => setArchiveOpen(true)}
                    >
                      {S.company.channels.archive}
                    </DropdownMenuItem>
                  )}
                </>
              )}
              {/* The all-hands channel simply has no archive row; one short line says why it is
                  missing. What that channel IS belongs to the header's "?". */}
              {allHands && detail.archived === false && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuLabel className="font-normal">
                      {S.company.channels.allHandsNoArchive}
                    </DropdownMenuLabel>
                  </DropdownMenuGroup>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </ChatHeaderActions>
      </ChatHeader>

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
      <ConfirmAction
        open={leaveOpen}
        title={S.company.channels.leaveTitle}
        body={S.company.channels.leaveConfirm(label)}
        action={S.company.channels.leave}
        busy={busy}
        onClose={() => setLeaveOpen(false)}
        onConfirm={() => void leave(me)}
      />
      <ConfirmAction
        open={archiveOpen}
        title={S.company.channels.archiveTitle}
        body={S.company.channels.archiveConfirm(label)}
        action={S.company.channels.archive}
        busy={busy}
        onClose={() => setArchiveOpen(false)}
        onConfirm={() => void setArchived(true)}
      />
    </>
  );
}

/** A question before leaving or archiving: the kit's AlertDialog, held open while the write runs. */
function ConfirmAction({
  open,
  title,
  body,
  action,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  body: string;
  action: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={busy} onClick={onConfirm}>
            {busy && <Spinner />}
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
