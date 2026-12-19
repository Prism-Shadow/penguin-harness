/**
 * Presence for a dialog a page mounts on a value (DESIGN.md §Motion, ML4): `{x !== null &&
 * <XDialog x={x} />}` mounts the dialog already open and drops it on close, so Base UI plays
 * neither its enter nor its exit. `DialogPresence` keeps it:
 *
 *   <DialogPresence when={editing}>
 *     {(row, presence) => <EditDialog row={row} {...presence} onClose={…} />}
 *   </DialogPresence>
 *
 * - It renders `children` with the last value `when` held (not null, undefined or false), so the
 *   content stays as it was while the dialog closes.
 * - `presence` is the dialog root's `open` and `onOpenChangeComplete`: the dialog passes both to
 *   its `Dialog` / `AlertDialog` / `Sheet` root (`DialogPresenceProps`).
 * - A dialog opened after the page is up mounts closed and opens on the next frame, so the kit's
 *   modal enter plays; one that is open on load opens at once (nothing animates on load).
 * - When `when` clears, the dialog closes with the kit's modal exit and unmounts once that exit
 *   has ended.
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
  // Open on load: open at once. Opened later: mount closed, open before the first paint so Base
  // UI plays its enter immediately without wasting an extra empty paint frame.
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
