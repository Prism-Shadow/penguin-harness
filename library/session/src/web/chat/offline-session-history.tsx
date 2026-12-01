/**
 * A conversation whose history cannot be read live: the generic half of the offline view — the
 * place it takes (the cached copy in the transcript's stream, the composer's card under it) and
 * the words it says (the copy being read, missing, unreadable, or empty). What judges the
 * conversation's machine and builds the view — the hold on the reads, the copy, the cover for
 * the composer — is contributed (ChatModule.offlineHistory, conversation-views.ts); the
 * machine's own surfaces, the cover included, live with the module that knows the machine.
 */
import { ComposerCard, EmptyState, Skeleton, WallpaperSurface } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import type { ChatOfflineView } from "@prismshadow/penguin-web-plugin";
import { MessageStream, type StreamRenderContext } from "./message-stream";

/** Nothing on a cached copy takes input: no approvals, no answers. */
export const OFFLINE_CONTEXT: StreamRenderContext = {
  pendingApprovals: new Map(),
  onApprove: async () => {},
  origin: [],
  taskRunning: false,
};

/** The messages the offline view shows, or null when it has none to show (yet). */
export function offlineItems<Item>(view: ChatOfflineView<Item> | null): readonly Item[] | null {
  return view !== null && view.copy !== null && typeof view.copy === "object"
    ? view.copy
    : null;
}

/**
 * The transcript's place while the offline view has no messages to show: the cached copy being
 * read, missing, unreadable, or empty.
 */
export function OfflineHistoryNote({ copy }: { copy: ChatOfflineView<ChatItem>["copy"] }) {
  const words = S.chat.offlineHistory;
  if (copy === null) {
    return (
      <div className="space-y-3 p-6">
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-5 w-2/3" />
      </div>
    );
  }
  return (
    <EmptyState
      title={copy === "miss" ? words.miss : copy === "failed" ? words.failed : words.empty}
    />
  );
}

/**
 * The offline view of a conversation the page has no row for yet (a link opened before the list
 * knows it): the copy, and an input box that holds nothing but the cover, where the composer
 * stands once the conversation is known.
 */
export function OfflineSessionHistory(view: ChatOfflineView<ChatItem>) {
  const items = offlineItems(view);
  return (
    <>
      <div className="relative min-h-0 flex-1">
        {items !== null && items.length > 0 ? (
          // The view's copy is the model's own items (the held transcript, or the read's window):
          // mutable under the readonly face the slot hands across modules.
          <MessageStream
            items={items as ChatItem[]}
            version={items.length}
            ctx={OFFLINE_CONTEXT}
          />
        ) : (
          <OfflineHistoryNote copy={items !== null ? { items } : view.copy} />
        )}
      </div>
      <WallpaperSurface className="shrink-0 border-t border-gray-200 bg-canvas px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 md:pb-3 dark:border-gray-800">
        <div className="mx-auto max-w-3xl">
          <ComposerCard
            textarea={{ value: "", readOnly: true, tabIndex: -1, "aria-hidden": true }}
            cover={view.cover(false)}
          />
        </div>
      </WallpaperSurface>
    </>
  );
}
