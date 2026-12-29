/**
 * "Create with AI" as a dialog: the prompt lands in a new conversation's composer, to be read and
 * sent there. Its body is new on every opening.
 */
import { useState } from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@prismshadow/penguin-kit";
import { WandSparklesIcon } from "lucide-react";
import {
  ListFailedNotice,
  S,
  inOpenDialog,
  pickDefaultAgent,
  useAgentsRead,
} from "@prismshadow/penguin-web/internal";
import { useAiBridge } from "./ai-bridge";
import { AiCreatePanel, type AiCreatePanelProps } from "./ai-create-panel";

import { composeAiPrompt } from "./ai-create-prompt";

export interface AiCreateModalProps extends Omit<
  AiCreatePanelProps,
  "value" | "onChange" | "agents" | "agentsFailed" | "agentId" | "onAgentChange"
> {
  open: boolean;
  onClose: () => void;
  title: string;
  /** One line under the title saying what the agent will create. */
  description?: string;
  /** Seeds the draft each time the dialog opens. */
  initialValue?: string;
  /** The preselected agent; defaults to pickDefaultAgent of the server's. */
  agentId?: string | null;
  /** Pins the new conversation's Workspace ("" is the temporary Workspace). */
  workspace?: string;
  /** Skills to preselect in the new conversation's composer. */
  skills?: string[];
  /** The machine whose Agents do the work: the conversation opens there (see AiChatRequest). */
  machineId?: string | null;
}

export function AiCreateModal(props: AiCreateModalProps) {
  // A new body on every open, so its state (draft, agent pick) starts fresh every time.
  const [opens, setOpens] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.open);
  if (props.open !== wasOpen) {
    setWasOpen(props.open);
    if (props.open) setOpens((n) => n + 1);
  }
  return (
    <Dialog
      open={props.open}
      onOpenChange={(next) => {
        if (!next) props.onClose();
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <AiCreateBody key={opens} {...props} />
      </DialogContent>
    </Dialog>
  );
}

function AiCreateBody({
  open: _open,
  onClose,
  title,
  description,
  initialValue,
  agentId: initialAgentId,
  workspace,
  skills,
  machineId,
  tail,
  ...panel
}: AiCreateModalProps) {
  const { openAiChat } = useAiBridge();
  const { agents, failure, retry } = useAgentsRead(machineId ?? null);
  const [value, setValue] = useState(initialValue ?? "");
  const [picked, setPicked] = useState<string | null>(null);
  // An explicit pick wins, then the caller's choice, then the Project's default agent — resolved
  // on every render, so an agent list that loads after the dialog opened still yields one.
  const agentId = picked ?? initialAgentId ?? pickDefaultAgent(agents ?? [])?.agentId ?? null;
  // The exit checks the prompt when pressed (the kit's Forms pattern); with no Agent at all
  // there is nothing the form can fix, and the panel's lead line says so.
  const [tried, setTried] = useState(false);
  const promptError = tried && value.trim() === "" ? S.aiCreate.promptRequired : undefined;

  const go = () => {
    if (agentId === null) return;
    if (value.trim() === "") {
      setTried(true);
      inOpenDialog("textarea")?.focus();
      return;
    }
    openAiChat({
      agentId,
      text: composeAiPrompt(value, tail),
      ...(workspace !== undefined ? { workspace } : {}),
      ...(skills !== undefined ? { skills } : {}),
      ...(machineId !== undefined && machineId !== null ? { machineId } : {}),
    });
    onClose();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description !== undefined && <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>
      <DialogBody>
        <AiCreatePanel
          {...panel}
          agents={agents}
          {...(failure !== null
            ? {
                agentsFailed: (
                  <ListFailedNotice of="agents" onRetry={retry}>
                    {failure}
                  </ListFailedNotice>
                ),
              }
            : {})}
          value={value}
          onChange={setValue}
          agentId={agentId}
          onAgentChange={setPicked}
          {...(tail !== undefined ? { tail } : {})}
          {...(promptError !== undefined ? { error: promptError } : {})}
        />
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          {S.common.cancel}
        </Button>
        {/* It says where the prompt goes; Send is the person's own press on the next page. */}
        <Button disabled={agentId === null} onClick={go}>
          <WandSparklesIcon aria-hidden />
          {S.aiCreate.editInChat}
        </Button>
      </DialogFooter>
    </>
  );
}
