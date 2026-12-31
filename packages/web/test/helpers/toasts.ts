import { vi } from "vitest";
import { toast } from "@prismshadow/penguin-kit";
import { toastStore } from "@prismshadow/penguin-ui";

const KINDS = ["success", "info", "warning", "error"] as const;

/**
 * What is said in the app's toasts from now on, oldest first, each as its kind and its words. None
 * is drawn. Ask once per test; `vi.restoreAllMocks()` ends it. While both libraries have toasts
 * (src/kit-beside), penguin-ui's are heard too.
 */
export function hearToasts(): [kind: (typeof KINDS)[number], text: string][] {
  const heard: ReturnType<typeof hearToasts> = [];
  for (const kind of KINDS)
    vi.spyOn(toast, kind).mockImplementation((text) => String(heard.push([kind, String(text)])));
  toastStore.setState({ items: [] });
  const known = new Set<number | string>();
  const stop = toastStore.subscribe(({ items }) => {
    for (const { id, kind, text } of items) {
      if (known.has(id)) continue;
      known.add(id);
      heard.push([kind === "attention" ? "warning" : kind, String(text)]);
    }
  });
  stopHearing?.();
  stopHearing = stop;
  return heard;
}
let stopHearing: (() => void) | undefined;
