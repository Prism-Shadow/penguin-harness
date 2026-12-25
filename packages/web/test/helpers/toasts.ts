import { vi } from "vitest";
import { toast } from "@prismshadow/penguin-kit";
import { toastStore, type ToastItem } from "@prismshadow/penguin-ui";

const KINDS = ["success", "info", "warning", "error"] as const;
type Kind = (typeof KINDS)[number];

let stop: (() => void) | undefined;

/**
 * What is said in the app's toasts from now on, oldest first, each as its kind and its words. None
 * is drawn. Ask once per test; `vi.restoreAllMocks()` ends it. `toastApiError` still goes the older
 * way (src/lib/app-toasts.tsx) and is heard too.
 */
export function hearToasts(): [kind: Kind, text: string][] {
  const heard: ReturnType<typeof hearToasts> = [];
  for (const kind of KINDS)
    vi.spyOn(toast, kind).mockImplementation((text) => String(heard.push([kind, String(text)])));
  stop?.();
  toastStore.setState({ items: [] });
  const known = new Set<number>();
  const older = (item: ToastItem): Kind => (item.kind === "attention" ? "warning" : item.kind);
  stop = toastStore.subscribe(({ items }) => {
    for (const item of items) {
      if (known.has(item.id)) continue;
      known.add(item.id);
      heard.push([older(item), item.text]);
    }
  });
  return heard;
}
