/**
 * The line above a conversation's composer while the disk refuses its Trace: what was said since
 * then is on this page and in the server's memory only. It says why, and stays until all of it is
 * saved, which the server sees to by itself.
 */
import type { SessionUnsaved } from "@prismshadow/penguin-server/api";
import { Notice } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";

export function UnsavedNotice({ unsaved }: { unsaved: SessionUnsaved }) {
  return (
    <Notice tone="attention" role="status" className="mb-2">
      {S.chat.unsaved[unsaved.reason]}
    </Notice>
  );
}
