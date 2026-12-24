/**
 * What the sidebar module binds into the column (lib/module-deps.tsx): its slots'
 * contributions, read once at boot (modes.ts), and the chat drafts its New chat entries open.
 */
import { useMatch } from "react-router";
import { S } from "../../lib/strings";
import { createDeps } from "../../lib/module-deps";
import type { ChatDrafts } from "@prismshadow/penguin-library-session/web";
import { joinedNote, type NavNote } from "../../lib/nav-note";
import type { ModeState } from "../../lib/sidebar-contributions";
import { useArchivedWaiting, useListedWaiting } from "../../state/sessions";
import type { SidebarColumnState } from "./iface";
import { type BadgeEntry, type ModeEntry, type SectionEntry, currentModeIndex } from "./modes";

export interface SidebarDeps {
  sections: readonly SectionEntry[];
  modes: readonly ModeEntry[];
  badges: readonly BadgeEntry[];
  /** Every contributed mode's state, in `modes` order (a hook). */
  useModes: () => readonly ModeState[];
  /** The note on each badged anchor (a hook). */
  useNotes: () => ReadonlyMap<string, NavNote>;
  drafts: ChatDrafts;
}

/** What the button to the archived chats says while `waiting` of them wait for the person. */
export const archivedLabel = (waiting: number): string =>
  waiting === 0
    ? S.nav.archivedChats
    : `${S.nav.archivedChats}: ${S.chat.start.waitingCount(waiting)}`;

export const sidebarDeps = createDeps<SidebarDeps>();

/** The column's state for the layout around it (a hook over the deps' hooks). */
export function useColumnStateOf(deps: SidebarDeps): SidebarColumnState {
  const states = deps.useModes();
  const notes = deps.useNotes();
  const at = currentModeIndex(states);
  // The conversations that wait: a mark on each one's row in the list, and a count of the archived
  // ones on the foot's button.
  const listed = useListedWaiting(useMatch("/chat/:sessionId")?.params.sessionId);
  const archived = useArchivedWaiting();
  const hidden: NavNote[] = [];
  if (at < 0 && listed > 0)
    hidden.push({ text: S.chat.start.waitingCount(listed), count: listed, updates: false });
  hidden.push(...["sidebar", "menu"].flatMap((anchor) => notes.get(anchor) ?? []));
  if (archived > 0) hidden.push({ text: archivedLabel(archived), count: archived, updates: false });
  return {
    inDefaultMode: at < 0,
    listName: at < 0 ? S.chat.sessionList : deps.modes[at]!.mode.listName(),
    menuNote: notes.get("menu") ?? null,
    hiddenNote: joinedNote(hidden),
  };
}
