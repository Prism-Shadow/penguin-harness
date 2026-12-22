/**
 * The app's toasts, drawn by the kit's `Toaster` (p4-r1-a11y-011): one toast look, one motion and
 * one "Notifications" region on every page.
 *
 * The app raises its toasts as before — `toastSuccess`, `toastInfo`, `toastAttention`,
 * `toastError` (with a problem report), `toastApiError` — and they still land in the UI package's
 * `toastStore`, which suites read and which times each one out. `AppToasts` forwards every new
 * entry to the kit's `toast()` with the same kind and lifetime; an error that carries a report
 * gets the kit toast's action, which opens the report and closes the toast, and so does a toast
 * with an action of its own (Undo). One the app takes back (`withdrawToast`) closes there too;
 * otherwise the kit's own timer closes it, which waits while the pointer is on it. Mount it once,
 * beside the kit `Toaster`.
 */
import { useEffect, useRef } from "react";
import { toast } from "@prismshadow/penguin-kit";
import { openReport, toastStore, useUiStrings } from "@prismshadow/penguin-ui";
import type { ToastItem } from "@prismshadow/penguin-ui";

/** How long each kind stays, ms: the UI package's lifetimes, so a toast reads as long as before. */
const DURATION: Readonly<Record<ToastItem["kind"], number>> = {
  success: 2500,
  info: 4000,
  attention: 6000,
  error: 6000,
};
/** A toast with a report or an action stays long enough to reach it. */
const ACTION_DURATION = 10_000;

const KIT_TYPE: Readonly<Record<ToastItem["kind"], "success" | "info" | "warning" | "error">> = {
  success: "success",
  info: "info",
  attention: "warning",
  error: "error",
};

/** Forwards the app's toasts to the kit toaster. Renders nothing. */
export function AppToasts() {
  // Read when a toast is raised, so a language switch neither re-sends the stack nor goes stale.
  const reportLabel = useRef("");
  reportLabel.current = useUiStrings().report.action;
  useEffect(() => {
    /** The kit's toast for each of the store's, by the store's id. */
    const forwarded = new Map<number, string>();
    const forward = (items: readonly ToastItem[]) => {
      for (const item of items) {
        const shown = forwarded.get(item.id);
        if (shown !== undefined && item.withdrawn) toast.close(shown);
        if (shown !== undefined || item.leaving) continue;
        const { report } = item;
        const action =
          report === undefined
            ? item.action
            : {
                label: reportLabel.current,
                onPress: () => openReport(typeof report === "function" ? report() : report),
              };
        const id = toast.add({
          title: item.text,
          type: KIT_TYPE[item.kind],
          timeout: action === undefined ? DURATION[item.kind] : ACTION_DURATION,
          ...(action !== undefined && {
            actionProps: {
              children: action.label,
              onClick: () => {
                action.onPress();
                toast.close(id);
              },
            },
          }),
        });
        forwarded.set(item.id, id);
      }
      // Ids leave the set once the store has dropped them, so it stays as small as the stack.
      const live = new Set(items.map((i) => i.id));
      for (const id of forwarded.keys()) if (!live.has(id)) forwarded.delete(id);
    };
    forward(toastStore.getState().items);
    return toastStore.subscribe((state) => forward(state.items));
  }, []);
  return null;
}
