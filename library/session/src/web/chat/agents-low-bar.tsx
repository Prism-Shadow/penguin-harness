/**
 * The Agents panel where it is too low for the call graph over a conversation (the bottom panel of
 * a narrow window, above all): one line in place of the graph and the identity strip. It names the
 * subagent on display with what it is doing, and its menu lists them all. Which of the two shows is
 * the panel's height to say, in CSS (agents-low.ts), so a question that arrives moves
 * nothing.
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
import { NodeMark, labelsShared, nodeState } from "./agent-topology-view";
import { SHOWN_WHEN_LOW } from "./agents-low";

/**
 * The way to a subagent that waits while another one is on display: the sidebar's mark with its
 * words where the panel is wide enough for them, always in the button's name and hint. Its room is
 * kept while nobody waits, so the name beside it is not cut shorter as a question arrives.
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
  avatarFor: (node: TopologyNode) => string | undefined;
  waitingOf: (node: TopologyNode) => number;
  onSelect: (node: TopologyNode) => void;
  /** Opens the one on display as a full chat; absent for the main conversation. */
  onOpenAsSession?: (() => void) | undefined;
  sign?: ReactNode;
  pager?: ReactNode;
}) {
  // Titled as the graph titles its nodes: by the task where siblings share their Agent's name.
  const shared = labelsShared(nodes, labelFor);
  const titleOf = (node: TopologyNode) => {
    const label = labelFor(node);
    return node.description !== null && shared.has(label) ? node.description : label;
  };
  const avatar = (node: TopologyNode) => (
    <AgentAvatar id={node.agentId ?? node.sessionId} src={avatarFor(node)} size={16} />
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
                  : `${S.subagentPanel.chooseAgent} · ${titleOf(shown)} · ${nodeState(shown, waitingOf(shown))}`
              }
              className="-ms-1.5 min-w-0 shrink justify-start gap-1.5 px-1.5 disabled:opacity-100"
            />
          }
        >
          {shown === null ? (
            <span className="min-w-0 truncate">{S.subagentPanel.chooseAgent}</span>
          ) : (
            <>
              {avatar(shown)}
              <span className="min-w-0 truncate">{titleOf(shown)}</span>
              <NodeMark node={shown} waiting={waitingOf(shown)} />
            </>
          )}
          <ChevronDownIcon aria-hidden className="size-3.5 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-80 max-w-(--available-width)">
          <DropdownMenuRadioGroup value={shown?.sessionId ?? ""}>
            {nodes.map((node) => (
              <DropdownMenuRadioItem
                key={node.sessionId}
                value={node.sessionId}
                closeOnClick
                data-waiting={waitingOf(node) > 0 ? "" : undefined}
                onClick={() => onSelect(node)}
              >
                {avatar(node)}
                <span className="min-w-0 flex-1 truncate">{titleOf(node)}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {nodeState(node, waitingOf(node))}
                </span>
                <NodeMark node={node} waiting={waitingOf(node)} />
              </DropdownMenuRadioItem>
            ))}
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
