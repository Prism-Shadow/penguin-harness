/**
 * The line over the message box of a conversation whose folder can't be used (use-folder-gone.ts):
 * which folder and why, its whole path on hover, and the one way on. A Session keeps its folder for good,
 * so the way on is a new conversation in a folder chosen here, which takes along what is typed and
 * attached in the box. An organization's desk has none: its folder is set in the chart. A message
 * the server refused for the folder moves the focus to that button.
 */
import { useEffect, useRef } from "react";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Button,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import type { SessionInfo, WorkspaceTrouble } from "@prismshadow/penguin-server/api";
import { FolderXIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";
import { WorkspaceSelect } from "@prismshadow/penguin-web/internal-hub";

export function FolderGoneLine({
  projectId,
  session: { agentId, workspace, orgId },
  trouble,
  machineId,
  refusals,
  onMove,
}: {
  projectId: string;
  session: Pick<SessionInfo, "agentId" | "workspace" | "orgId">;
  trouble: WorkspaceTrouble;
  machineId: string | null;
  refusals: number;
  /** Starts the new conversation in the folder chosen; "" is a temporary one. */
  onMove: (workspace: string, machineId: string | null) => void;
}) {
  const t = S.chat.folderGone;
  const line = useRef<HTMLDivElement>(null);
  // The line may come with a refusal, before it was known that anything was wrong.
  const answered = useRef(0);
  useEffect(() => {
    if (answered.current === refusals) return;
    answered.current = refusals;
    // The box takes the focus back as its send ends; the button has it after that.
    const frame = requestAnimationFrame(() =>
      line.current?.querySelector<HTMLElement>("[data-folder-gone-move]")?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [refusals]);
  return (
    <Alert
      ref={line}
      variant="warning"
      role="status"
      data-slot="banner"
      data-folder-gone=""
      className="mb-2"
    >
      <FolderXIcon />
      <AlertDescription>
        {t.before[trouble]}
        <Tooltip>
          <TooltipTrigger
            render={<span tabIndex={0} className="font-medium wrap-anywhere text-foreground" />}
          >
            {workspace.split(/[\\/]/).filter(Boolean).at(-1) ?? workspace}
          </TooltipTrigger>
          <TooltipContent className="max-w-96 font-mono wrap-anywhere">{workspace}</TooltipContent>
        </Tooltip>
        {t.after[trouble]}
      </AlertDescription>
      {orgId === undefined && (
        <AlertAction>
          <WorkspaceSelect
            projectId={projectId}
            workspace=""
            machineId={machineId}
            agentId={agentId}
            chooseMachine
            onChange={(path, on) => onMove(path, on ?? null)}
            trigger={(open, toggle) => (
              <Button
                type="button"
                size="xs"
                data-folder-gone-move=""
                aria-haspopup="dialog"
                aria-expanded={open}
                onClick={toggle}
              >
                {t.move}
              </Button>
            )}
          />
        </AlertAction>
      )}
    </Alert>
  );
}
