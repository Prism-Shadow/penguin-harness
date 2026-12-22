/**
 * The line above a conversation's composer while the disk refuses some of its Trace: that part is
 * on this page and in the server's memory only. It says why, and stays until all of it is saved,
 * which the server sees to by itself.
 */
import type { SessionUnsaved } from "@prismshadow/penguin-server/api";
import { Alert, AlertDescription } from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";

export function UnsavedNotice({ unsaved }: { unsaved: SessionUnsaved }) {
  return (
    <Alert variant="warning" role="status" className="mb-2">
      <TriangleAlertIcon />
      <AlertDescription>{S.chat.unsaved[unsaved.reason]}</AlertDescription>
    </Alert>
  );
}
