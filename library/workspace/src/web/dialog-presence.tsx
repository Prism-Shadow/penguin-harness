/**
 * Keeps a dialog a page mounts on a value (`{row && <EditDialog row={row} />}`) through its enter
 * and its exit, drawn with the last value it had:
 *
 *   <DialogPresence when={editing}>
 *     {(row, presence) => <EditDialog row={row} {...presence} onClose={…} />}
 *   </DialogPresence>
 *
 * The dialog passes `presence` to its `Dialog` / `AlertDialog` / `Sheet` root.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";

/** What a dialog under `DialogPresence` passes to its root. */
export interface DialogPresenceProps {
  open?: boolean;
  onOpenChangeComplete?: (open: boolean) => void;
}

export function DialogPresence<T>({
  when,
  children,
}: {
  when: T | null | undefined | false;
  children: (value: T, presence: Required<DialogPresenceProps>) => ReactNode;
}) {
  const live = when !== null && when !== undefined && when !== false;
  const [held, setHeld] = useState<{ value: T } | null>(live ? { value: when as T } : null);
  if (live && held?.value !== when) setHeld({ value: when as T });
  // Opened after the page is up it mounts closed and opens before the first paint, so its enter
  // plays; one that is open on load just stands there.
  const [entered, setEntered] = useState(live);
  const liveRef = useRef(live);
  liveRef.current = live;
  useLayoutEffect(() => {
    if (live && !entered) setEntered(true);
  }, [live, entered]);
  const onOpenChangeComplete = useCallback((open: boolean) => {
    if (open || liveRef.current) return;
    setHeld(null);
    setEntered(false);
  }, []);
  const open = live && entered;
  const presence = useMemo(() => ({ open, onOpenChangeComplete }), [open, onOpenChangeComplete]);
  if (held === null) return null;
  return <>{children(held.value, presence)}</>;
}
