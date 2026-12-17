/**
 * "Create with AI" for the conversation on screen: AiCreatePanel with the schedule examples
 * and the in-Session instruction tail, prefilled into THIS conversation's composer rather than
 * a new one's — the built-in Scheduled Tasks guidance binds a task created from inside a
 * conversation to that conversation by default, so the agent that already holds the context is
 * the one asked. Like every other "Create with AI" surface, the dialog composes the prompt and
 * stops there (the panel's own fold is where it is copied from): pressing Send is the user's
 * move, on text they have read. Mounted fresh on every open, like AiCreateModal.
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
  const filled = value.trim() !== "";
  const agent = agents.find((a) => a.agentId === agentId) ?? null;

  const go = () => {
    onPrefill(composeAiPrompt(value, tail));
    onClose();
  };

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
          {/*
            One exit, and its label says where the prompt goes rather than what happens to it.
            Copying lives on the prompt fold's own CopyButton (AiCreatePanel), which flips its
            icon in place; a second copy control here would answer with a toast instead.
          */}
          <Button disabled={!filled} onClick={go}>
            <WandSparklesIcon data-icon="inline-start" />
            {S.schedule.editInSession}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
