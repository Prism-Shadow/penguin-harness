/**
 * The notices of plugins built against `@prismshadow/penguin-ui`: `toastSuccess`, `toastError` and
 * the others land in that library's own store, where no toaster listens any more.
 * `OlderPluginToasts` forwards each to the kit's `toast()` with the same kind, for as long as that
 * library shows it. One that carries a report gets the kit toast's action, which opens it and closes
 * the toast.
 */
import { useEffect } from "react";
import { toast } from "@prismshadow/penguin-kit";
// ui-allow hand-before: only for plugins built with the old library, which goes when they do
import { toastStore } from "@prismshadow/penguin-ui";
// ui-allow hand-before: only for plugins built with the old library, which goes when they do
import type { ToastItem } from "@prismshadow/penguin-ui";
import { openReport } from "../lib/report";
import { S } from "../lib/strings";

/** How long each kind stays there, ms, and one with a report. */
const STAYS: Readonly<Record<ToastItem["kind"], number>> = {
  success: 2500,
  info: 4000,
  attention: 6000,
  error: 6000,
};
const REPORT_STAYS = 10_000;

const KIT_TYPE: Readonly<Record<ToastItem["kind"], "success" | "info" | "warning" | "error">> = {
  success: "success",
  info: "info",
  attention: "warning",
  error: "error",
};

export function OlderPluginToasts() {
  useEffect(() => {
    /** The store's ids that have their kit toast. */
    const forwarded = new Set<number>();
    const forward = (items: readonly ToastItem[]) => {
      for (const item of items) {
        if (forwarded.has(item.id) || item.leaving) continue;
        const { report } = item;
        const id = toast.add({
          title: item.text,
          type: KIT_TYPE[item.kind],
          timeout: report === undefined ? STAYS[item.kind] : REPORT_STAYS,
          ...(report !== undefined && {
            actionProps: {
              children: S.report.action,
              onClick: () => {
                openReport(typeof report === "function" ? report() : report);
                toast.close(id);
              },
            },
          }),
        });
        forwarded.add(item.id);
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
