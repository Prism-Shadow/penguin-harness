/**
 * The chat module's interfaces. `ChatDrafts` is the seam between the chat page's drafts and the
 * surfaces that start or list them — the sidebar's New chat, the collapsed rail, the `chat.new`
 * shortcut and the session list's parked drafts. The chat module provides it (chat-drafts.ts); a
 * consumer `@Use`s it and hands it to its components through its own deps, so none of them
 * imports the chat page's draft files.
 *
 * `Chat` carries the page's slots: `sessionHandovers`, what another module keeps under a
 * conversation's id and moves when the conversation takes a new one (session-handover.ts);
 * `linkActions`, rows another module adds to the stream's menu for a web link (link-actions.ts);
 * `composerNotices`, notices another module stands above the composer while its subject is in
 * play (conversation-views.ts); `sessionCovers`, the cover another module lays over a
 * conversation's composer while its subject keeps it from being written in (conversation-views.ts);
 * and `offlineHistory`, the hooks another module answers when a conversation's history read
 * stands still for its subject (conversation-views.ts). All take the plugin face's types.
 */
import { Interface, type Slot } from "@prismshadow/penguin-core/kernel";
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import type {
  ChatComposerCover,
  ChatComposerNotice,
  ChatConversationViews,
  LinkAction,
  Ordered,
  SessionHandover,
} from "@prismshadow/penguin-web-plugin";

/** One parked draft as a list shows it: unsent new-chat text set aside for later. */
export interface ParkedDraft {
  /** Route id (`draft-<8 hex>`): the draft reopens at `/chat/<id>`. */
  id: string;
  /** The first non-empty line of its text, capped; "" when it has none. */
  title: string;
}

@Interface()
export abstract class ChatDrafts {
  /** The new-chat draft page's route id: the page is `/chat/<newChatId>`. */
  abstract readonly newChatId: string;
  /** A user × Project's parked drafts, newest first — a React hook, re-rendering when they change. */
  abstract useParked(userId: string | null, projectId: string | null): readonly ParkedDraft[];
  /** Drops a parked draft (sent or deleted). Idempotent. */
  abstract removeParked(userId: string, projectId: string, id: string): void;
  /** Drops a deleted conversation's unsent composer text, so no orphaned key is left behind. */
  abstract forgetSession(userId: string, sessionId: string): void;
  /** Clears the active new-chat slot for an entry point about to open it: typed text is parked first. */
  abstract prepareNewChat(userId: string, projectId: string): void;
  /** The generic New chat as a hook: prepares the slot, then opens the draft page on the Project's defaults. */
  abstract useNewChat(): () => void;
}

/** Carries nothing: the kernel hangs the chat module's slot on an interface it provides. */
@Interface()
export abstract class Chat {}

export interface ChatSlots {
  /** Moves what its module keeps under a conversation's old id to its new one, in `order`. */
  sessionHandovers: Slot<Ordered, SessionHandover>;
  /** A row of the stream's menu for a web link, before the app's own rows, in `order`. */
  linkActions: Slot<Ordered, LinkAction>;
  /** A notice above the composer while the contributor's subject is in play, in `order`. */
  composerNotices: Slot<Ordered, ChatComposerNotice>;
  /** A cover for the composer while the contributor's subject keeps it from being written in. */
  sessionCovers: Slot<Ordered, ChatComposerCover>;
  /** The hooks a conversation view calls when its history read stands still, first in `order`. */
  offlineHistory: Slot<Ordered, ChatConversationViews<ChatItem>>;
}
