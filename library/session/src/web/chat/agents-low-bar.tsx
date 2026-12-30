/**
 * The Agents panel where it is too low for the call graph over a conversation: one line that names
 * the subagent on display, with all of them in its menu. The panel's height decides, in CSS
 * (agents-low.ts), so a question that arrives moves nothing.
 */
import type { ReactNode } from "react";
import { ChevronDownIcon, SquareArrowOutUpRightIcon } from "lucide-react";
import {
  AgentAvatar,
  Button,
  DockSubBar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { S, WorkMark, sessionWorkLabel } from "@prismshadow/penguin-web/internal";

import type { TopologyNode } from "./agent-topology";
import { NameComing, NodeMark, labelsShared, nodeState, nodeWords } from "./agent-topology-view";
import { SHOWN_WHEN_LOW } from "./agents-low";

/**
 * The way to a subagent that waits while another is on display. Its room is kept while none does,
 * so the name beside it isn't cut as a question arrives.
 */
export function WaitingSign({ count, onShow }: { count: number; onShow: () => void }) {
  const words = sessionWorkLabel({ kind: "approvals", count: Math.max(1, count) });
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="xs"
            data-testid="agents-waiting-sign"
            aria-label={`${words} · ${S.subagentPanel.showWaiting}`}
            className={cn("shrink-0 whitespace-nowrap", count === 0 && "invisible")}
            inert={count === 0}
            onClick={onShow}
          />
        }
      >
        <WorkMark kind="approvals" />
        <span className="hidden @lg/agents:inline">{words}</span>
      </TooltipTrigger>
      <TooltipContent>{`${words} · ${S.subagentPanel.showWaiting}`}</TooltipContent>
    </Tooltip>
  );
}

export function AgentsLowBar({
  nodes,
  shown,
  labelFor,
  nameComing,
  avatarFor,
  waitingOf,
  onSelect,
  onOpenAsSession,
  sign,
  pager,
}: {
  nodes: readonly TopologyNode[];
  /** The one on display; null while none is. */
  shown: TopologyNode | null;
  labelFor: (node: TopologyNode) => string;
  /** The name is still being read, and the label only an id. */
  nameComing?: ((node: TopologyNode) => boolean) | undefined;
  avatarFor: (node: TopologyNode) => string | undefined;
  waitingOf: (node: TopologyNode) => number;
  onSelect: (node: TopologyNode) => void;
  /** Opens the one on display as a full chat; absent for the main conversation. */
  onOpenAsSession?: (() => void) | undefined;
  sign?: ReactNode;
  pager?: ReactNode;
}) {
  // Named as the tree names its rows.
  const shared = labelsShared(nodes, labelFor);
  const wordsOf = (node: TopologyNode) => {
    const { name, task, byTask } = nodeWords(node, labelFor(node), shared);
    const coming = !byTask && nameComing?.(node) === true;
    return { name: coming ? null : name, task };
  };
  const onDisplay = shown === null ? null : wordsOf(shown);
  const avatar = (node: TopologyNode) => (
    <AgentAvatar id={node.agentId ?? node.sessionId} src={avatarFor(node)} size="xs" />
  );
  return (
    <DockSubBar size="sm" data-testid="agents-low-bar" className={cn("gap-1", SHOWN_WHEN_LOW)}>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={nodes.length < 2}
          render={
            <Button
              variant="ghost"
              size="xs"
              aria-label={
                shown === null
                  ? S.subagentPanel.chooseAgent
                  : [
                      S.subagentPanel.chooseAgent,
                      onDisplay?.name,
                      onDisplay?.task,
                      nodeState(shown, waitingOf(shown)),
                    ]
                      .filter(Boolean)
                      .join(" · ")
              }
              className="-ms-2 min-w-0 shrink justify-start gap-1.5 disabled:opacity-100"
            />
          }
        >
          {shown === null ? (
            <span className="min-w-0 truncate">{S.subagentPanel.chooseAgent}</span>
          ) : (
            <>
              {avatar(shown)}
              {onDisplay?.name == null ? (
                <NameComing />
              ) : (
                <span className="min-w-0 truncate">{onDisplay.name}</span>
              )}
              {onDisplay?.task != null && (
                <span className="hidden min-w-0 shrink-[4] truncate font-normal text-muted-foreground @lg/agents:inline">
                  {onDisplay.task}
                </span>
              )}
              <NodeMark node={shown} waiting={waitingOf(shown)} />
            </>
          )}
          <ChevronDownIcon aria-hidden className="size-3.5 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-80 max-w-(--available-width)">
          <DropdownMenuRadioGroup value={shown?.sessionId ?? ""}>
            {nodes.map((node) => {
              const { name, task } = wordsOf(node);
              return (
                <DropdownMenuRadioItem
                  key={node.sessionId}
                  value={node.sessionId}
                  closeOnClick
                  data-waiting={waitingOf(node) > 0 ? "" : undefined}
                  onClick={() => onSelect(node)}
                >
                  {avatar(node)}
                  <span className="flex min-w-0 flex-1 flex-col">
                    {name === null ? (
                      <span className="flex h-lh items-center">
                        <NameComing />
                      </span>
                    ) : (
                      <span className="truncate">{name}</span>
                    )}
                    {task !== null && (
                      <span className="truncate text-xs text-muted-foreground">{task}</span>
                    )}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {nodeState(node, waitingOf(node))}
                  </span>
                  <NodeMark node={node} waiting={waitingOf(node)} />
                </DropdownMenuRadioItem>
              );
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="min-w-0 flex-1" />
      {sign}
      {pager}
      {onOpenAsSession && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={S.subagentPanel.openAsSession}
                className="shrink-0"
                onClick={onOpenAsSession}
              />
            }
          >
            <SquareArrowOutUpRightIcon />
          </TooltipTrigger>
          <TooltipContent>{S.subagentPanel.openAsSession}</TooltipContent>
        </Tooltip>
      )}
    </DockSubBar>
  );
}
