/**
 * The app's toasts, drawn by the kit's `Toaster` (p4-r1-a11y-011): one toast look, one motion and
 * one "Notifications" region on every page.
 *
 * The app raises its toasts as before — `toastSuccess`, `toastInfo`, `toastAttention`,
 * `toastError` (with a problem report), `toastApiError` — and they still land in the UI package's
 * `toastStore`, which suites read and which times each one out. `AppToasts` forwards every new
 * entry to the kit's `toast()` with the same kind and lifetime; an error that carries a report
 * gets the kit toast's action, which opens the report and closes the toast. Mount it once, beside
 * the kit `Toaster`.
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
/** An error that carries a report stays long enough to reach its action. */
const REPORT_DURATION = 10_000;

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
    const forwarded = new Set<number>();
    const forward = (items: readonly ToastItem[]) => {
      for (const item of items) {
        if (forwarded.has(item.id) || item.leaving) continue;
        forwarded.add(item.id);
        const { report } = item;
        const id = toast.add({
          title: item.text,
          type: KIT_TYPE[item.kind],
          timeout: report === undefined ? DURATION[item.kind] : REPORT_DURATION,
          ...(report !== undefined && {
            actionProps: {
              children: reportLabel.current,
              onClick: () => {
                openReport(typeof report === "function" ? report() : report);
                toast.close(id);
              },
            },
          }),
        });
      }
      // Ids leave the set once the store has dropped them, so it stays as small as the stack.
      const live = new Set(items.map((i) => i.id));
      for (const id of forwarded) if (!live.has(id)) forwarded.delete(id);
    };
    forward(toastStore.getState().items);
    return toastStore.subscribe((state) => forward(state.items));
  }, []);
  return null;
}
