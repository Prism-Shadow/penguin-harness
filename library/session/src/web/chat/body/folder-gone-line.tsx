/**
 * The line over the message box of a conversation whose folder was deleted (use-folder-gone.ts):
 * which folder, its whole path on hover, and the one way on. A Session keeps its folder for good,
 * so the way on is a new conversation in a folder chosen here, which takes along what is typed and
 * attached in the box. A message the server refused for the folder moves the focus to that button.
 */
import { useEffect, useRef } from "react";
import {
  AlertAction,
  AlertBanner,
  AlertDescription,
  Button,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { FolderXIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";
import { WorkspaceSelect } from "@prismshadow/penguin-web/internal-hub";

export function FolderGoneLine({
  projectId,
  agentId,
  workspace,
  machineId,
  refusals,
  onMove,
}: {
  projectId: string;
  agentId: string;
  /** The folder that is gone, as the Session names it. */
  workspace: string;
  machineId: string | null;
  refusals: number;
  /** Starts the new conversation in the folder chosen; "" is a temporary one. Absent, no way on. */
  onMove?: ((workspace: string, machineId: string | null) => void) | undefined;
}) {
  const t = S.chat.folderGone;
  const line = useRef<HTMLDivElement>(null);
  const answered = useRef(refusals);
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
    <AlertBanner ref={line} variant="warning" data-slot="banner" data-folder-gone="">
      <FolderXIcon />
      <AlertDescription>
        {t.before}
        <Tooltip>
          <TooltipTrigger
            render={<span tabIndex={0} className="font-medium wrap-anywhere text-foreground" />}
          >
            {workspace.split(/[\\/]/).filter(Boolean).at(-1) ?? workspace}
          </TooltipTrigger>
          <TooltipContent className="max-w-96 font-mono wrap-anywhere">{workspace}</TooltipContent>
        </Tooltip>
        {t.after}
      </AlertDescription>
      {onMove !== undefined && (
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
    </AlertBanner>
  );
}
