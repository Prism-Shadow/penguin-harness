/**
 * "Create with AI" for the conversation on screen: the prompt goes into its own message box, since
 * its Agent knows what this is about, and a task made there is bound to it. Sending is up to the
 * person.
 */
import { useState } from "react";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { WandSparklesIcon } from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@prismshadow/penguin-kit";
import { S, agentDisplayName } from "@prismshadow/penguin-web/internal";
import { AiCreatePanel, composeAiPrompt } from "@prismshadow/penguin-library-agent/web/ai-create";
import { scheduleExamples } from "./schedule-suggestions";

export interface ScheduleAiModalProps {
  open: boolean;
  onClose: () => void;
  /** Seeds the draft each time the dialog opens (a suggestion's prompt). */
  initialValue?: string;
  agents: readonly AgentSummary[];
  /** The Session's own agent: no choice is offered, the task lands in this conversation. */
  agentId: string;
  /** Writes the composed prompt into this conversation's composer (the chat page's ComposerControl). */
  onPrefill: (text: string) => void;
}

export function ScheduleAiModal(props: ScheduleAiModalProps) {
  // Mounted only while open, so the draft starts from `initialValue` every time.
  return props.open ? <ScheduleAiDialog {...props} /> : null;
}

function ScheduleAiDialog({
  open,
  onClose,
  initialValue,
  agents,
  agentId,
  onPrefill,
}: ScheduleAiModalProps) {
  const [value, setValue] = useState(initialValue ?? "");
  const tail = S.schedule.aiCreateInSessionTail;
  const agent = agents.find((a) => a.agentId === agentId) ?? null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{S.schedule.aiCreateTitle}</DialogTitle>
          <DialogDescription>{S.schedule.aiCreateInSessionDesc}</DialogDescription>
        </DialogHeader>
        <AiCreatePanel
          value={value}
          onChange={setValue}
          examples={scheduleExamples("session")}
          tail={tail}
          agents={agents}
          agentId={agentId}
          byLine={agent !== null ? S.schedule.byAgentInSession(agentDisplayName(agent)) : null}
        />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {S.common.cancel}
          </Button>
          <Button
            disabled={value.trim() === ""}
            onClick={() => {
              onPrefill(composeAiPrompt(value, tail));
              onClose();
            }}
          >
            <WandSparklesIcon data-icon="inline-start" />
            {S.schedule.editInSession}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
