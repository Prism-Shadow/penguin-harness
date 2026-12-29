/**
 * Files dropped on the chat area (#311): dragged over it they bring up a notice bounded to that
 * column, and released they go to the composer's intake, as pasted ones do.
 *
 * `ChatDropRegion` is the column, the only element a drop counts on. `FileDropZone` is mounted by
 * the composer, so dropping works exactly when there is a composer. It listens on `window`, to
 * see the drag that has left the column and take the notice down, and tests every event against the
 * region (dropRegionAction in lib/file-drop.ts). Elsewhere the app shell's guard cancels the drop.
 * The notice takes no pointer: it would become the drag's target itself.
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
import { FileUploadOverlay } from "@prismshadow/penguin-kit";
import { S, dropRegionAction, isFileDrag } from "@prismshadow/penguin-web/internal";
import type { DragSignal, DropRegionAction } from "@prismshadow/penguin-web/internal";

/** The chat area's DOM node; null when the composer is mounted outside a region. */
const ChatDropRegionContext = createContext<RefObject<HTMLElement | null> | null>(null);

/**
 * The one region file drops apply to; the caller makes it `relative`. A ref and no state, which
 * would have React render the arriving page once more before its first paint.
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

  // Before the paint: a file dropped in the page's first frame would be gone without a word. The
  // region gets its ref after this, so it is asked for when a drag is there.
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
    // Above the dock windows, below dialogs. The drop itself is the action, so it is decorative.
    <FileUploadOverlay
      open
      icon={<PaperclipIcon />}
      title={S.chat.dropFilesTitle}
      description={S.chat.dropFilesDesc}
      className="style-penguin z-window-overlay"
    />,
    active,
  );
}
