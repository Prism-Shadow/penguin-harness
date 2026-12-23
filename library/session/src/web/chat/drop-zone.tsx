/**
 * Drop target for composer attachments (#311), scoped to the chat area: dragging OS files
 * over the conversation + composer column shows a "drop to attach" overlay bounded to that
 * column, and releasing hands the batch to the composer's existing intake (images → the
 * pasted-image pipeline, everything else → the file-attachment pipeline; same validation,
 * same errors).
 *
 * Two pieces, because the region and the composer are not the same element:
 *   - `ChatDropRegion` wraps the chat column (chat-page.tsx) and publishes its DOM node
 *     through context. It is the only element a drop counts on: the sidebar, the mobile top
 *     bar, the chat toolbar and the docked Files/Subagents panels sit outside it and are
 *     inert, and pages with no chat column never render one.
 *   - `FileDropZone` stays mounted by ChatInput, which keeps "dropping works exactly when
 *     there is a composer to attach to" true by construction — chat page and draft page
 *     alike, and while a Task runs just the same. With no region above it (nothing does that
 *     today) it renders nothing and listens for nothing, rather than falling back to the
 *     window.
 *
 * The listeners are on `window` even though the target is a region, because the region only
 * needs to be the *subject* of the hit test, not the receiver: a window listener still sees
 * the drag after it has moved off the chat column — over the sidebar, over a docked panel,
 * out of the window — which is exactly when the overlay has to come down. Every event is
 * tested against the region with `contains`, so where the pointer is decides everything and
 * no state accumulates (see dropRegionAction in lib/file-drop.ts for why that matters).
 *
 * The overlay is the UI package's `DropOverlay` veil, pure feedback: `pointer-events-none` (so
 * it never becomes the drag target itself and the hit test keeps seeing the real element
 * underneath), `aria-hidden` — it exists only during a pointer drag, and the accessible entry
 * point stays the "+" menu — and `absolute inset-0` portaled into the region, on the
 * `window-overlay` layer.
 *
 * Interplay with the app-shell guard (see lib/file-drop.ts): over the chat area this
 * component claims the drag — preventDefault on dragover plus a copy cursor — so the guard's
 * no-drop fallback stands aside; everywhere else the guard alone runs, silently cancelling
 * the browser's navigate-to-file default so a stray drop is inert instead of destructive,
 * while non-file drags keep their native behavior. Both orders of the two window listeners
 * converge on the same outcome, so mount order cannot matter.
 */
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { createPortal } from "react-dom";
import { PaperclipIcon } from "lucide-react";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@prismshadow/penguin-kit";
import { S, dropRegionAction, isFileDrag } from "@prismshadow/penguin-web/internal";
import type { DragSignal, DropRegionAction } from "@prismshadow/penguin-web/internal";

/** The chat area's DOM node; null when the composer is mounted outside a region. */
const ChatDropRegionContext = createContext<RefObject<HTMLElement | null> | null>(null);

/**
 * Marks the chat column as the one region file drops apply to. `relative` is the caller's
 * job (the overlay is positioned against this element). A ref and no state: the drop zone, in
 * here, reads it in an effect, when it is there. State set by a ref has React render once more
 * before the paint, and with it runs every effect of the page that is arriving in that same frame.
 */
export function ChatDropRegion({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  const region = useRef<HTMLDivElement>(null);
  return (
    <div className={className} ref={region} data-chat-region="">
      <ChatDropRegionContext.Provider value={region}>{children}</ChatDropRegionContext.Provider>
    </div>
  );
}

export function FileDropZone({ onFiles }: { onFiles: (files: File[]) => void }) {
  const regionRef = useContext(ChatDropRegionContext);
  /** The region a file drag is over. */
  const [active, setActive] = useState<HTMLElement | null>(null);
  // Mirror of `active` the listeners can read: they are registered once per region, so they
  // close over the mount's render, not the current one.
  const activeRef = useRef(false);
  // Latest callback without re-registering the listeners.
  const onFilesRef = useRef(onFiles);
  useEffect(() => {
    onFilesRef.current = onFiles;
  });

  // Before the paint: a file dropped in the frame in which the page comes is the page's too, or the
  // browser would open it in place of the app. The region is around this and has its ref after it,
  // so it is asked for when a drag is there.
  useLayoutEffect(() => {
    if (!regionRef) return;
    /** Is this node the chat area or inside it? A null relatedTarget (drag left the window) is not. */
    const within = (node: EventTarget | null): boolean =>
      node instanceof Node && regionRef.current?.contains(node) === true;
    const apply = (signal: DragSignal, e: DragEvent, inside: boolean): DropRegionAction => {
      const action = dropRegionAction(signal, isFileDrag(e.dataTransfer?.types), inside);
      // dragover fires tens of times a second; only a real change is routed through state.
      if (activeRef.current !== action.active) {
        activeRef.current = action.active;
        setActive(action.active ? regionRef.current : null);
      }
      if (action.claim) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      }
      return action;
    };
    const onDragOver = (e: DragEvent) => {
      apply("over", e, within(e.target));
    };
    // `relatedTarget` is where the drag is going: still inside the region means an internal
    // element boundary was crossed and nothing changed.
    const onDragLeave = (e: DragEvent) => {
      apply("leave", e, within(e.relatedTarget));
    };
    const onDrop = (e: DragEvent) => {
      const action = apply("drop", e, within(e.target));
      if (!action.accept || !e.dataTransfer) return;
      const files = Array.from(e.dataTransfer.files);
      if (files.length > 0) onFilesRef.current(files);
    };
    const onDragEnd = (e: DragEvent) => {
      apply("end", e, false);
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("dragend", onDragEnd);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("dragend", onDragEnd);
      if (!activeRef.current) return;
      activeRef.current = false;
      setActive(null);
    };
  }, [regionRef]);

  if (!active) return null;
  return createPortal(
    // The veil over the chat area while a file drag is over it: decorative (the drop itself is
    // the action), so hidden from assistive tech; above the dock windows, below dialogs.
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 z-window-overlay flex items-center justify-center rounded-[inherit] bg-background/80 p-6 animate-in fade-in duration-(--duration-enter)"
    >
      <Empty className="max-w-sm flex-none border border-dashed bg-card">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <PaperclipIcon />
          </EmptyMedia>
          <EmptyTitle>{S.chat.dropFilesTitle}</EmptyTitle>
          <EmptyDescription>{S.chat.dropFilesDesc}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>,
    active,
  );
}
