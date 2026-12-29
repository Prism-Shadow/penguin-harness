/** Adding a memory: what to remember becomes a request to the Agent, opened as a chat, unsent. */
import { useId, useState } from "react";

import type { MemoryScopeInfo } from "@prismshadow/penguin-library-agent/types";
import {
  Button,
  CopyButton,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  FieldLabel,
  Textarea,
} from "@prismshadow/penguin-kit";

import { S } from "@prismshadow/penguin-web/internal";
import { buildMemoryAddPrompt } from "./memory-chat-prompts";

export function useMemoryAdd(openChat: (text: string, workspacePath: string | undefined) => void) {
  const fieldId = useId();
  const [scope, setScope] = useState<MemoryScopeInfo | null>(null);
  const [content, setContent] = useState("");
  /** Open chat was pressed with nothing to remember. */
  const [missing, setMissing] = useState(false);
  const open = (scope: MemoryScopeInfo) => {
    setContent("");
    setMissing(false);
    setScope(scope);
  };
  const prompt = scope ? buildMemoryAddPrompt(scope.kind, content) : "";
  const invalid = missing && content.trim() === "";
  const send = () => {
    if (!scope) return;
    if (content.trim() === "") {
      setMissing(true);
      document.getElementById(fieldId)?.focus();
      return;
    }
    openChat(prompt, scope.workspacePath);
  };

  const dialog = (
    <Dialog open={scope !== null} onOpenChange={(open) => !open && setScope(null)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{S.memory.addTitle}</DialogTitle>
          <DialogDescription>{S.memory.addWhy}</DialogDescription>
        </DialogHeader>
        {scope && (
          <DialogBody className="flex flex-col gap-3">
            <Field data-invalid={invalid || undefined}>
              <FieldLabel htmlFor={fieldId}>{S.memory.addContentLabel}</FieldLabel>
              <Textarea
                id={fieldId}
                required
                aria-invalid={invalid || undefined}
                rows={4}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={S.memory.addContentPlaceholder}
              />
              {invalid && <FieldError>{S.memory.addContentRequired}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${fieldId}-prompt`}>{S.memory.editPromptLabel}</FieldLabel>
              <Textarea
                id={`${fieldId}-prompt`}
                rows={6}
                readOnly
                value={prompt}
                className="text-muted-foreground"
              />
            </Field>
          </DialogBody>
        )}
        <DialogFooter>
          <CopyButton
            variant="outline"
            size="default"
            value={prompt}
            disabled={content.trim() === ""}
          >
            {S.memory.editCopyPrompt}
          </CopyButton>
          <Button onClick={send}>{S.memory.editOpenChat}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return { open, dialog };
}
