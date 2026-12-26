import { toast } from "@prismshadow/penguin-kit";

import { writeClipboard } from "./clipboard";
import { S } from "./strings";

/**
 * Copies `text` and says whether it reached the clipboard: a menu is gone by then, so the line is
 * all a person sees of its Copy.
 */
export async function copyAndSay(text: string): Promise<void> {
  if (await writeClipboard(text)) toast.success(S.common.copied);
  else toast.error(S.common.copyFailed);
}
