/**
 * The notices of plugins built against `@prismshadow/penguin-ui`: `toastSuccess`, `toastError` and
 * the others land in that library's own store, where no toaster listens any more.
 * `OlderPluginToasts` forwards each to the kit's `toast()` with the same kind, for as long as that
 * library shows it. One that carries a report or an action gets the kit toast's action, which does
 * it and closes the toast; one that is taken back (`withdrawToast`) closes there too.
 */
import { useEffect } from "react";
import { toast } from "@prismshadow/penguin-kit";
// ui-allow hand-before: only for plugins built with the old library, which goes when they do
import { toastStore } from "@prismshadow/penguin-ui";
// ui-allow hand-before: only for plugins built with the old library, which goes when they do
import type { ToastItem } from "@prismshadow/penguin-ui";
import { openReport } from "../lib/report";
import { S } from "../lib/strings";

/** How long each kind stays there, ms, and one with a report or an action. */
const STAYS: Readonly<Record<ToastItem["kind"], number>> = {
  success: 2500,
  info: 4000,
  attention: 6000,
  error: 6000,
};
const ACTION_STAYS = 10_000;

const KIT_TYPE: Readonly<Record<ToastItem["kind"], "success" | "info" | "warning" | "error">> = {
  success: "success",
  info: "info",
  attention: "warning",
  error: "error",
};

export function OlderPluginToasts() {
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
          timeout: action === undefined ? STAYS[item.kind] : ACTION_STAYS,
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
