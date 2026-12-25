/**
 * What goes on in a conversation (lib/session-activity.ts `sessionWork`), as the one mark at the
 * end of its row, the same in every list of conversations: the sidebar's, the archived chats'.
 * Each kind has a shape of its own; its words are the caller's to say (`sessionWorkLabel`).
 */
import { ActivityIcon, ChevronsDownUpIcon, HourglassIcon } from "kubai-icons-react/line";
import { Spinner } from "@prismshadow/penguin-kit";

import type { SessionWork } from "../../lib/session-activity";
import { LineIcon } from "./group-list";

export function WorkMark({ kind }: { kind: SessionWork["kind"] }) {
  switch (kind) {
    case "approvals":
      // The tone's ink: a pack's warning is a fill, under 3:1 on a light sidebar.
      return <LineIcon icon={HourglassIcon} box={14} className="text-warning-ink" />;
    case "running":
      return <Spinner aria-hidden className="size-3.5 text-muted-foreground" />;
    case "compacting":
      return <LineIcon icon={ChevronsDownUpIcon} box={14} className="text-muted-foreground" />;
    case "background":
      return <LineIcon icon={ActivityIcon} box={14} className="text-muted-foreground" />;
  }
}
