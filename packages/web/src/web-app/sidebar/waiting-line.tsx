/**
 * Which conversation waits for the person, where a glance finds it: a line at the sidebar's foot,
 * over the account row, while a conversation other than the open one asks for an approval. It names
 * the one that has waited longest and says how many wait; a click opens it, and the line goes on to
 * the next or goes. The foot grows upward, so the account row stays where it is and the list only
 * gets shorter. The folded sidebar keeps the hourglass alone, its words in the hint; on a phone the
 * menu button wears it (PhoneTopBar).
 */
import { useEffect, useRef, useState } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { cn, SidebarMenuButton, SidebarMenuItem } from "@prismshadow/penguin-kit";
import { HourglassIcon } from "kubai-icons-react/line";
import { S } from "../../lib/strings";
import { waitingSessions } from "../../lib/waiting-sessions";
import { useSessions } from "../../state/sessions";
import { useOpenWaiting, useWaitingSessions } from "../../state/use-waiting-sessions";
import { ControlIcon } from "./nav-icon";

const titleOf = (session: SessionInfo) => session.title ?? S.chat.defaultSessionTitle;

/** The whole line in words: the title, that it waits, and how many do. */
export const waitingWords = (waiting: readonly SessionInfo[]): string | null =>
  waiting[0] === undefined ? null : S.nav.waiting(titleOf(waiting[0]), waiting.length);

/** The hourglass a waiting conversation's own row wears, in the same tone (main-session-row.tsx). */
export const WaitingIcon = ({ box }: { box?: number }) => (
  <ControlIcon
    icon={HourglassIcon}
    {...(box === undefined ? {} : { box })}
    style={{ color: "color-mix(in oklab, var(--warning) 50%, var(--foreground))" }}
  />
);

const FILL = "anim-fade bg-warning/12 hover:not-data-active:bg-warning/20 active:bg-warning/25";

export function WaitingLine({ onNavigate }: { onNavigate?: (() => void) | undefined }) {
  const waiting = useWaitingSessions();
  const open = useOpenWaiting();
  const first = waiting[0];
  if (first === undefined) return null;
  return (
    <SidebarMenuButton
      size="compact"
      data-slot="waiting-line"
      aria-label={waitingWords(waiting)!}
      className={FILL}
      onClick={() => {
        open(first);
        onNavigate?.();
      }}
    >
      <WaitingIcon />
      <span className="min-w-0 truncate">{titleOf(first)}</span>
      {/* What the title leaves is the words' room: whole, or not at all (they wrap out of sight
          past the empty first item), and the count alone then says it. */}
      <span className="flex h-lh min-w-0 flex-1 flex-wrap justify-end overflow-hidden text-xs text-sidebar-foreground/75">
        <span className="h-lh" />
        <span className="ps-2 whitespace-nowrap">
          {S.chat.start.waiting}
          {waiting.length > 1 && " ·"}
        </span>
      </span>
      {waiting.length > 1 && (
        <span className="-ms-1 shrink-0 text-xs text-sidebar-foreground/75 tabular-nums">
          {waiting.length}
        </span>
      )}
    </SidebarMenuButton>
  );
}

/** The folded sidebar's: the hourglass over the footer's buttons. */
export function RailWaiting({ className }: { className?: string }) {
  const waiting = useWaitingSessions();
  const open = useOpenWaiting();
  const words = waitingWords(waiting);
  if (words === null) return null;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        data-slot="waiting-line"
        aria-label={words}
        tooltip={words}
        className={cn(FILL, className)}
        onClick={() => open(waiting[0]!)}
      >
        <WaitingIcon />
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/**
 * Tells a screen reader once, politely, that another conversation started to wait. It is always
 * there, so that a sidebar that folds or a phone's closed sheet neither silences nor repeats it.
 */
export function WaitingStatus() {
  const { sessions } = useSessions();
  const others = useWaitingSessions();
  const told = useRef<ReadonlySet<string>>(new Set());
  const [said, setSaid] = useState("");
  useEffect(() => {
    const fresh = others.filter((s) => !told.current.has(s.sessionId));
    // The open one counts as told: its own card says it (and still does as the reader leaves it).
    told.current = new Set(waitingSessions(sessions).map((s) => s.sessionId));
    if (fresh[0]) setSaid(S.nav.waiting(titleOf(fresh[0]), others.length));
    else if (others.length === 0) setSaid("");
  }, [sessions, others]);
  return (
    <span role="status" className="sr-only">
      {said}
    </span>
  );
}
