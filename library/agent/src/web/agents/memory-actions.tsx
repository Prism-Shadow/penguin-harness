/**
 * Editing and deleting a memory, the same from the Memory panel beside a conversation and from the
 * Agent's page. An Agent writes its own memories, so an edit is a request to it: the dialog takes
 * what should change and opens a new conversation with the request written, unsent. A delete asks
 * first, since nothing brings a memory back, and takes the files the memory keeps along.
 */
import { useId, useState, type ReactNode } from "react";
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
  FieldLabel,
  Textarea,
  toast,
} from "@prismshadow/penguin-kit";
import { S, api, toastApiError } from "@prismshadow/penguin-web/internal";
import type { MemoryFileInfo } from "../../types";
import { useAiBridge } from "../ai-create/ai-bridge";
import { ConfirmDialog } from "./kit-parts";
import { buildMemoryEditPrompt } from "./memory-chat-prompts";
import { memorySentence } from "./memory-text";

/** Where a memory is: its Agent, the server the Agent lives on, and the group that holds it. */
export interface MemoryPlace {
  projectId: string;
  agentId: string;
  /** The machine the Agent is on; null for this server. */
  machineId: string | null;
  scopeKey: string;
  /** The Workspace a Workspace group belongs to: an edit's conversation opens there. */
  workspacePath?: string;
}

/** What is acted on: a memory, or one file it keeps. */
export type MemoryThing =
  | {
      kind: "topic";
      place: MemoryPlace;
      file: Pick<MemoryFileInfo, "name" | "title" | "description" | "files">;
    }
  | { kind: "file"; place: MemoryPlace; path: string };

type Topic = Extract<MemoryThing, { kind: "topic" }>;

export interface MemoryActions {
  edit: (topic: Topic) => void;
  remove: (thing: MemoryThing) => void;
  /** The dialogs of both, to be drawn once wherever the hook is used. */
  dialogs: ReactNode;
}

export function useMemoryActions({
  onDeleted,
}: {
  /** The thing is gone from the server: read the list again, and close what showed it. */
  onDeleted: (thing: MemoryThing) => void;
}): MemoryActions {
  const { openAiChat } = useAiBridge();
  const id = useId();
  // The open flag and what the dialog says are apart: it keeps its words while it fades out.
  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState<Topic | null>(null);
  const [change, setChange] = useState("");
  const [removeOpen, setRemoveOpen] = useState(false);
  const [removing, setRemoving] = useState<MemoryThing | null>(null);
  const [busy, setBusy] = useState(false);

  const prompt = editing
    ? buildMemoryEditPrompt(editing.file.title, change, editing.file.name)
    : "";

  const confirmRemove = async (): Promise<void> => {
    if (removing === null) return;
    const { place } = removing;
    setBusy(true);
    try {
      await api.deleteMemoryFile(
        place.projectId,
        place.agentId,
        place.scopeKey,
        removing.kind === "topic" ? removing.file.name : removing.path,
        place.machineId,
      );
      setRemoveOpen(false);
      toast.success(S.memory.deleteDone);
      onDeleted(removing);
    } catch (err) {
      setRemoveOpen(false);
      toastApiError(err);
    } finally {
      setBusy(false);
    }
  };

  const question = (thing: MemoryThing): string => {
    if (thing.kind === "file") return S.memory.deleteFileConfirm(thing.path);
    const sentence = memorySentence(thing.file);
    const files = thing.file.files.length;
    return files > 0
      ? S.memory.deleteWithFilesConfirm(sentence, files)
      : S.memory.deleteConfirm(sentence);
  };

  return {
    edit: (topic) => {
      setChange("");
      setEditing(topic);
      setEditOpen(true);
    },
    remove: (thing) => {
      setRemoving(thing);
      setRemoveOpen(true);
    },
    dialogs: (
      <>
        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>{S.memory.editTitle}</DialogTitle>
              <DialogDescription>{S.memory.editWhy}</DialogDescription>
            </DialogHeader>
            {editing !== null && (
              <DialogBody className="flex flex-col gap-3">
                <p className="text-sm font-medium wrap-break-word">
                  {memorySentence(editing.file)}
                </p>
                <Field>
                  <FieldLabel htmlFor={`${id}-change`}>{S.memory.editRequirementLabel}</FieldLabel>
                  <Textarea
                    id={`${id}-change`}
                    rows={2}
                    value={change}
                    onChange={(e) => setChange(e.target.value)}
                    placeholder={S.memory.editRequirementPlaceholder}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${id}-prompt`}>{S.memory.editPromptLabel}</FieldLabel>
                  <Textarea
                    id={`${id}-prompt`}
                    rows={6}
                    readOnly
                    value={prompt}
                    className="text-muted-foreground"
                  />
                </Field>
              </DialogBody>
            )}
            <DialogFooter>
              <CopyButton variant="outline" size="default" value={prompt}>
                {S.memory.editCopyPrompt}
              </CopyButton>
              <Button
                onClick={() => {
                  if (editing === null) return;
                  const { agentId, machineId, workspacePath } = editing.place;
                  openAiChat({
                    agentId,
                    text: prompt,
                    machineId,
                    ...(workspacePath !== undefined ? { workspace: workspacePath } : {}),
                  });
                }}
              >
                {S.memory.editOpenChat}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <ConfirmDialog
          open={removeOpen}
          tone="danger"
          title={removing?.kind === "file" ? S.memory.deleteFileTitle : S.memory.deleteTitle}
          confirmLabel={S.memory.delete}
          busy={busy}
          onClose={() => setRemoveOpen(false)}
          onConfirm={() => void confirmRemove()}
        >
          {removing === null ? "" : question(removing)}
        </ConfirmDialog>
      </>
    ),
  };
}
