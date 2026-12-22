/**
 * The line over the message box of a conversation whose folder was deleted (use-folder-gone.ts):
 * which folder, its whole path on hover, and the one way on. A Session keeps its folder for good,
 * so the way on is a new conversation in a folder chosen here, which takes along what is typed and
 * attached in the box. A message the server refused for the folder moves the focus to that button.
 */
import { useEffect, useRef } from "react";
import { Button, ComposerBanner } from "@prismshadow/penguin-ui";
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
    <div ref={line} data-folder-gone="">
      <ComposerBanner
        trigger={
          onMove !== undefined && (
            <WorkspaceSelect
              projectId={projectId}
              workspace=""
              machineId={machineId}
              agentId={agentId}
              chooseMachine
              onChange={(path, on) => onMove(path, on ?? null)}
              trigger={(open, toggle) => (
                <Button
                  size="sm"
                  variant="primary"
                  data-folder-gone-move=""
                  aria-haspopup="dialog"
                  aria-expanded={open}
                  onClick={toggle}
                >
                  {t.move}
                </Button>
              )}
            />
          )
        }
      >
        {t.before}
        <span
          data-tooltip={workspace}
          data-tooltip-content="code"
          data-tooltip-extra=""
          className="font-medium wrap-anywhere"
        >
          {workspace.split(/[\\/]/).filter(Boolean).at(-1) ?? workspace}
        </span>
        {t.after}
      </ComposerBanner>
    </div>
  );
}
