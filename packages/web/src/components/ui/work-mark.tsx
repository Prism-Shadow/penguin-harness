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
      // The warning tone mixed halfway to the ink (the kit's warning badge mixes its text so): a
      // pack's warning is a fill-grade tone, under 3:1 on a light sidebar alone; half holds
      // 3.1:1 on the selected fill in every pack.
      return (
        <LineIcon
          icon={HourglassIcon}
          box={14}
          className="text-[color-mix(in_oklab,var(--warning)_50%,var(--foreground))]"
        />
      );
    case "running":
      return <Spinner aria-hidden className="size-3.5 text-muted-foreground" />;
    case "compacting":
      return <LineIcon icon={ChevronsDownUpIcon} box={14} className="text-muted-foreground" />;
    case "background":
      return <LineIcon icon={ActivityIcon} box={14} className="text-muted-foreground" />;
  }
}
