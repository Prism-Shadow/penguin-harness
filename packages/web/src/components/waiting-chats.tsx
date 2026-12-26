/**
 * The conversations that wait for the person, in one row: one waiting opens it, more say how many
 * and open a list of them. The start page has it just above the composer, and Settings › Archived
 * chats above its list, for those that were archived while they worked.
 */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
  AgentAvatar,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Item,
} from "@prismshadow/penguin-kit";
import { ChevronDownIcon, ChevronRightIcon, HourglassIcon } from "lucide-react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { useAgentAvatarSrc } from "../lib/agent-avatar";
import { waitsForPerson } from "../lib/session-grouping";
import { machineForSession } from "../lib/session-machines";
import { S } from "../lib/strings";
import { useSessions } from "../state/sessions";

/** Those of this Project, most recently active first; `archived`: only the archived ones. */
export function useWaitingChats({ archived = false } = {}): SessionInfo[] {
  const { sessions } = useSessions();
  return useMemo(
    () =>
      sessions
        .filter((s) => waitsForPerson(s) && (!archived || s.archived))
        .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt)),
    [sessions, archived],
  );
}

/** Nothing waiting, it draws nothing. */
export function WaitingChats({
  chats,
  className,
}: {
  chats: readonly SessionInfo[];
  className?: string;
}) {
  const navigate = useNavigate();
  const [listed, setListed] = useState(false);
  const avatarSrc = useAgentAvatarSrc();
  const first = chats[0];
  if (first === undefined) return null;
  const open = (id: string) => navigate(`/chat/${encodeURIComponent(id)}`);
  const title = (s: SessionInfo) => s.title ?? S.chat.defaultSessionTitle;
  const avatar = (s: SessionInfo) => (
    <AgentAvatar
      id={s.agentId}
      src={avatarSrc(s.agentId, machineForSession(s.sessionId))}
      size={16}
    />
  );
  const label = chats.length === 1 ? S.chat.start.waiting : S.chat.start.waitingCount(chats.length);
  const row = {
    variant: "outline",
    size: "sm",
    className: cn("flex-nowrap", className),
    "aria-label": `${label}: ${title(first)}`,
  } as const;
  const body = (menu: boolean) => (
    <>
      <HourglassIcon className="size-4 shrink-0 text-warning-mark" />
      <span className="shrink-0 font-medium">{label}</span>
      <span aria-hidden className="flex shrink-0">
        {avatar(first)}
      </span>
      <span className="min-w-0 flex-1 truncate text-start">{title(first)}</span>
      <span className="shrink-0 text-muted-foreground max-sm:hidden">{S.chat.start.review}</span>
      {menu ? (
        <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
      ) : (
        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" />
      )}
    </>
  );
  if (chats.length === 1) {
    return (
      <Item {...row} render={<button type="button" onClick={() => open(first.sessionId)} />}>
        {body(false)}
      </Item>
    );
  }
  return (
    <DropdownMenu open={listed} onOpenChange={setListed}>
      <DropdownMenuTrigger
        render={<Item {...row} selected={listed} render={<button type="button" />} />}
      >
        {body(true)}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {chats.map((s) => (
          <DropdownMenuItem key={s.sessionId} onClick={() => open(s.sessionId)}>
            {avatar(s)}
            <span className="min-w-0 flex-1 truncate">{title(s)}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {s.pendingApprovalCount}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
