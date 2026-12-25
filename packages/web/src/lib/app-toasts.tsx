/**
 * The app's toasts, drawn by the kit's `Toaster` (p4-r1-a11y-011): one toast look, one motion and
 * one "Notifications" region on every page.
 *
 * The app raises its toasts as before — `toastSuccess`, `toastInfo`, `toastAttention`,
 * `toastError` (with a problem report), `toastApiError` — and they still land in the UI package's
 * `toastStore`, which suites read. `AppToasts` forwards every new entry to the kit's `toast()` with
 * the same kind, and the kit decides how long it stays; an error that carries a report
 * gets the kit toast's action, which opens the report and closes the toast, and so does a toast
 * with an action of its own. One the app takes back (`withdrawToast`) closes there too, and an
 * error whose cause is over (standing-errors.ts). Mount it once, beside the kit `Toaster`.
 */
import { useEffect } from "react";
import { toast } from "@prismshadow/penguin-kit";
import { toastStore } from "@prismshadow/penguin-ui";
import type { ToastItem } from "@prismshadow/penguin-ui";
import { errorToastId } from "./standing-errors";
import { openReport } from "./report";
import { S } from "./strings";

const KIT_TYPE: Readonly<Record<ToastItem["kind"], "success" | "info" | "warning" | "error">> = {
  success: "success",
  info: "info",
  attention: "warning",
  error: "error",
};

/** Forwards the app's toasts to the kit toaster. Renders nothing. */
export function AppToasts() {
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
                label: S.report.action,
                onPress: () => openReport(typeof report === "function" ? report() : report),
              };
        const id = toast.add({
          title: item.text,
          type: KIT_TYPE[item.kind],
          ...(item.kind === "error" && { id: errorToastId(item.text) }),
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
