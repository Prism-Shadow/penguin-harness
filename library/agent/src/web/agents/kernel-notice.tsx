/** This server's Agents behind the current defaults: said once above the list, updated together. */
import { useRef, useState } from "react";

import type { AgentSummary } from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertAction,
  AlertTitle,
  Button,
  Item,
  ItemContent,
  ItemGroup,
  ItemTitle,
  Spinner,
  toast,
} from "@prismshadow/penguin-kit";
import { RefreshCwIcon, XIcon } from "lucide-react";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  apiErrorText,
  bulkOutcome,
  failedList,
  firstFailure,
  noticeCounts,
  useUpdateBadges,
  dismissTodo,
  agentDisplayName,
  useProject,
  toastApiError,
} from "@prismshadow/penguin-web/internal";
import { IconAction } from "@prismshadow/penguin-library-setting/web/settings-kit";
import { ConfirmDialog } from "./kit-parts";
import { usePresence } from "@prismshadow/penguin-library-workspace/web/motion";

export function useKernelUpdates() {
  const { currentProject, agents, reloadAgents } = useProject();
  const projectId = currentProject?.projectId;
  const kernelTodo = useUpdateBadges().todos.agents;
  // Drawn on while it fades out.
  const kernelNoticeRef = useRef<HTMLDivElement>(null);
  const kernelNoticeShown = usePresence(kernelNoticeRef, kernelTodo !== undefined);
  // A ref, so that the fading notice keeps its text: the badge is a new object on every render.
  const heldKernelTodo = useRef(kernelTodo);
  if (kernelTodo !== undefined) heldKernelTodo.current = kernelTodo;
  const kernelNotice = kernelTodo ?? heldKernelTodo.current;
  const [kernelConfirmOpen, setKernelConfirmOpen] = useState(false);
  const [kernelRunning, setKernelRunning] = useState(false);
  /** Updates every Agent the notice counts, and names the ones that failed. */
  const runKernelUpdates = async (targets: readonly string[]) => {
    if (!projectId || targets.length === 0) return;
    setKernelRunning(true);
    const labels = targets.map((agentId) => {
      const agent = agents.find((a) => a.agentId === agentId);
      return agent ? agentDisplayName(agent) : agentId;
    });
    const results = await Promise.allSettled(
      targets.map((agentId) => api.kernelUpdateAgentConfig(projectId, agentId, null)),
    );
    const outcome = bulkOutcome(labels, results);
    if (outcome.allOk) toast.success(S.todo.bulkDone(outcome.ok));
    else {
      const failure = firstFailure(results);
      toastApiError(failure, {
        text: `${S.todo.bulkPartial(outcome.ok, failedList(outcome.failed, S.todo.listSeparator))} — ${apiErrorText(failure)}`,
      });
    }
    // The mark goes once the list is read again, some of them moved even if others failed. A failed
    // read must not leave the dialog's Cancel disabled.
    try {
      await reloadAgents();
    } catch (e) {
      toastApiError(e);
    } finally {
      setKernelRunning(false);
      setKernelConfirmOpen(false);
    }
  };

  const notice = kernelNoticeShown && kernelNotice && (
    <Alert ref={kernelNoticeRef} variant="info">
      <RefreshCwIcon aria-hidden />
      <AlertTitle className="font-normal">
        {S.todo.agentsOutdated(noticeCounts(kernelNotice).updated)}
      </AlertTitle>
      <AlertAction className="flex items-center gap-1">
        <Button
          size="sm"
          variant="outline"
          disabled={kernelRunning}
          onClick={() => setKernelConfirmOpen(true)}
        >
          {kernelRunning && <Spinner />}
          {S.todo.agentsUpdate}
        </Button>
        <IconAction
          label={S.todo.dismiss}
          className="text-muted-foreground hover:text-foreground"
          disabled={kernelRunning}
          onClick={() => dismissTodo(projectId ?? null, "agents", kernelNotice.signature)}
        >
          <XIcon aria-hidden />
        </IconAction>
      </AlertAction>
    </Alert>
  );
  const dialog = (
    <ConfirmDialog
      open={kernelTodo !== undefined && kernelConfirmOpen}
      title={S.todo.agentsConfirmTitle(kernelTodo?.count ?? 0)}
      tone="primary"
      icon={RefreshCwIcon}
      confirmLabel={S.todo.agentsUpdate}
      busy={kernelRunning}
      onClose={() => setKernelConfirmOpen(false)}
      onConfirm={() => {
        if (kernelTodo) void runKernelUpdates(kernelTodo.items);
      }}
    >
      <div className="flex flex-col gap-3">
        <p>{S.agent.kernelUpdateConfirmBody}</p>
        <p>{S.todo.willTouch}</p>
        <ItemGroup variant="outline" className="max-h-60 text-foreground">
          {(kernelTodo?.items ?? []).map((id) => {
            const agent = agents.find((a) => a.agentId === id);
            return (
              <Item key={id} size="xs">
                <ItemContent>
                  <ItemTitle className="font-normal">
                    {agent ? agentDisplayName(agent) : id}
                  </ItemTitle>
                </ItemContent>
              </Item>
            );
          })}
        </ItemGroup>
      </div>
    </ConfirmDialog>
  );
  return { notice, dialog };
}
