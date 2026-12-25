import { vi } from "vitest";
import { toast } from "@prismshadow/penguin-kit";

const KINDS = ["success", "info", "warning", "error"] as const;

/**
 * What is said in the kit's toasts from now on, oldest first, each as its kind and its words. None
 * is drawn. Ask once per test; `vi.restoreAllMocks()` ends it.
 */
export function hearToasts(): [kind: (typeof KINDS)[number], text: string][] {
  const heard: ReturnType<typeof hearToasts> = [];
  for (const kind of KINDS)
    vi.spyOn(toast, kind).mockImplementation((text) => String(heard.push([kind, String(text)])));
  return heard;
}
