import { useState } from "react";
import { settingsVisit } from "../settings-visit";

/**
 * A fold's state, for the kit's `Fold`: left open, it is open again when the reader comes back to
 * the page, also after a reload. `id` is unique among all of Settings: `<page>-<fold>`.
 */
export function useKeptFold(id: string) {
  const [open, setOpen] = useState(() => settingsVisit.foldOpen(id));
  const onOpenChange = (next: boolean) => {
    setOpen(next);
    settingsVisit.keepFold(id, next);
  };
  return { open, onOpenChange };
}
