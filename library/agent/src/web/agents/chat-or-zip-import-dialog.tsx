/**
 * The import dialog behind the Import of each kind sub-page of the Agent settings Plugins tab,
 * one for each kind — Skill, hook package, workbench: two ways behind a `Segmented` choice, the
 * recommended chat import first and the zip upload second, one shown at a time with its own
 * footer (Cancel and the way's one action), as the Agent import dialog. The upload is a
 * `FileUpload` target a zip is picked or dropped on; Import then sends it. Each kind's dialog (agent-skills.tsx, agent-hooks.tsx,
 * agent-workbenches.tsx) hands in what differs by kind — the title and the words, the prompt
 * builder, the upload call with the code of the 409 that asks before overwriting, and the file
 * type the picker accepts — and the rest is the same for every kind.
 *
 * The chat import takes a source (a web page, a repository, a local path, an install command, a
 * description …) and builds a review-then-import prompt from it, which can be copied or prefilled
 * into a new chat with this Agent, on the machine the Agent lives on. Both are disabled until a
 * source is typed: a blank chat would drop the prompt the dialog just built.
 *
 * The dialog is mounted only while it is open, so every opening starts with nothing typed. The
 * source is its draft under the settings commit model (compared without the spaces around it):
 * closing the dialog with one typed (Esc, the ×, a press outside) asks first, and nothing closes
 * it while an upload is in flight. Opening the chat hands the source over, so the draft is
 * forgotten before the page moves to the conversation.
 */
import { useId, useState, type ReactNode } from "react";

import {
  discardUnsaved,
  useCopied,
  useFormDraft,
  useGuardedClose,
  useUiStrings,
} from "@prismshadow/penguin-ui";
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FileUpload,
  FileUploadDropzone,
  Input,
  Segmented,
  SegmentedItem,
  Spinner,
  Textarea,
} from "@prismshadow/penguin-kit";
import { CheckIcon, CopyIcon, UploadIcon } from "lucide-react";
import { ConfirmDialog } from "./kit-parts";
import { ApiError, useAgentLocation, S, failureNode } from "@prismshadow/penguin-web/internal";
import { useAiBridge } from "@prismshadow/penguin-web/internal-hub";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/**
 * The dialog's words, under the names each kind's dictionary section gives them, so a caller
 * passes its section (`S.skills`, `S.hooks`, `S.workbenches`) as it is. Read at render time.
 */
export interface ChatOrZipImportStrings {
  importChatTitle: string;
  importChatWhy: string;
  importSourceLabel: string;
  importSourceHint: string;
  /** Under an empty source, after Open chat: what to type there. */
  importSourceRequired: string;
  importSourcePlaceholder: string;
  /** Stands in for the source in the prompt preview until one is typed. */
  importSourceToken: string;
  importPromptLabel: string;
  importCopyPrompt: string;
  importOpenChat: string;
  importUploadTitle: string;
  importUploadDesc: string;
  importUploadAction: string;
  importUploading: string;
  importOverwriteTitle: string;
  importOverwriteBody: (name: string) => string;
  importOverwriteAction: string;
}

/** What an archive upload posts: the zip as base64, and `overwrite` once a 409 was confirmed. */
export interface ArchiveUpload {
  dataBase64: string;
  overwrite?: boolean;
}

/** A zip waiting on the overwrite confirm: the payload to resend with `overwrite`, and the name it would replace. */
interface PendingOverwrite {
  dataBase64: string;
  name: string;
}

/** The name at the end of a 409's message (`Skill is already installed: pdf`), the server's fixed tail. */
function nameAtMessageEnd(error: ApiError): string | undefined {
  return /:\s*([A-Za-z0-9_-]+)$/.exec(error.message)?.[1];
}

export interface ChatOrZipImportDialogProps<T> extends DialogPresenceProps {
  /** The dialog's title ("Import skill" …). */
  title: string;
  strings: ChatOrZipImportStrings;
  /** The source field takes several lines (a pasted config block) instead of one. */
  multilineSource?: boolean;
  /** The whole prompt for one trimmed source; the preview hands it the placeholder token. */
  buildPrompt: (source: string) => string;
  /** The Agent the chat opens with. */
  agentId: string;
  /** The picker's file type, one extension (".zip"); the picked file's name without it stands in for a name the 409 does not carry. */
  accept: string;
  /** Posts one zip to the Agent's server; resolves to what the import installed. */
  upload: (body: ArchiveUpload) => Promise<T>;
  /** The code of the 409 that asks before overwriting (`skill_exists` …). */
  conflictCode: string;
  /** The name such a 409 names; by default the tail of its message. */
  conflictName?: (error: ApiError) => string | undefined;
  onClose: () => void;
  /** A zip landed: the tab closes the dialog and reads its lists again. */
  onImported: (result: T) => void;
}

export function ChatOrZipImportDialog<T>({
  title,
  strings,
  multilineSource = false,
  buildPrompt,
  agentId,
  accept,
  upload,
  conflictCode,
  conflictName = nameAtMessageEnd,
  onClose,
  onImported,
  open = true,
  onOpenChangeComplete,
}: ChatOrZipImportDialogProps<T>) {
  const { openAiChat } = useAiBridge();
  const machineId = useAgentLocation();
  const form = useFormDraft<string>("", { normalize: (text) => text.trim() });
  const source = form.draft;
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<ReactNode>(null);
  // Non-null shows the overwrite confirm (the archive POST answered 409 `conflictCode`).
  const [overwriting, setOverwriting] = useState<PendingOverwrite | null>(null);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: uploading });
  /** Which way is shown. What was typed or picked in the other stays as it was. */
  const [way, setWay] = useState<"chat" | "zip">("chat");
  /** The zip picked for the upload, sent by Import. */
  const [file, setFile] = useState<File | null>(null);
  /** Import was pressed with no zip picked; cleared as soon as one is. */
  const [fileMissing, setFileMissing] = useState(false);
  const pickId = useId();

  // The preview substitutes the placeholder token until something is entered.
  const trimmedSource = source.trim();
  const chatPrompt = buildPrompt(trimmedSource || strings.importSourceToken);

  // Copy feedback lives at the button (the shared copy convention): its glyph flips to the check
  // while copied — no toast, and the button label never changes.
  const promptCopy = useCopied();
  const uiStrings = useUiStrings();
  const sourceId = useId();
  const sourceHintId = useId();
  const promptId = useId();

  /**
   * "Open a new chat" with this Agent: the AI bridge prefills the composer with the generated
   * prompt (parking typed-but-unsent draft text first) and clears a stale handoff target and
   * skill pre-selection along with it. The source goes with the chat, so nothing typed is left
   * to lose: it is forgotten first, or the leave guard would hold the move to the conversation.
   */
  /** Open chat was pressed with no source; cleared as soon as one is typed. */
  const [sourceMissing, setSourceMissing] = useState(false);
  const sourceError = sourceMissing && trimmedSource === "";
  const openChat = () => {
    if (trimmedSource === "") {
      // Checked on the press (the kit's Forms pattern): said under the source, caret in it.
      setSourceMissing(true);
      document.getElementById(sourceId)?.focus();
      return;
    }
    discardUnsaved(form.scope);
    openAiChat({ agentId, text: buildPrompt(trimmedSource), machineId });
    onClose();
  };

  /**
   * POST the zip. A 409 `conflictCode` pops the overwrite confirm for the name the answer carries
   * (`fallbackName` — the picked file's stem — covers an answer without one). Success hands over
   * to the tab, which closes the dialog and re-fetches its list.
   */
  const send = async (dataBase64: string, fallbackName: string, overwrite: boolean) => {
    setUploading(true);
    setUploadError(null);
    try {
      const result = await upload({ dataBase64, ...(overwrite ? { overwrite: true } : {}) });
      setOverwriting(null);
      onImported(result);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.code === conflictCode) {
        setOverwriting({ dataBase64, name: conflictName(e) ?? fallbackName });
      } else {
        setOverwriting(null);
        setUploadError(failureNode(e, { what: "an Agent archive could not be imported" }));
      }
    } finally {
      setUploading(false);
    }
  };

  /** A zip picked or dropped on the upload's target: kept until Import sends it. */
  const onPickFile = (picked: File | undefined) => {
    if (!picked) return;
    setUploadError(null);
    setFileMissing(false);
    setFile(picked);
  };

  /** Import: reads the picked zip and posts it; with none picked, says so at the target. */
  const pressImport = () => {
    if (file === null) {
      setFileMissing(true);
      document.getElementById(pickId)?.focus();
      return;
    }
    setUploadError(null);
    const fallbackName = file.name.toLowerCase().endsWith(accept.toLowerCase())
      ? file.name.slice(0, file.name.length - accept.length)
      : file.name;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      void send(dataUrl.slice(dataUrl.indexOf(",") + 1), fallbackName, false); // strip the data:...;base64, prefix
    };
    reader.onerror = () => setUploadError(S.common.unknownError);
    reader.readAsDataURL(file);
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChangeComplete={onOpenChangeComplete}
        onOpenChange={(open) => {
          if (!open) requestClose();
        }}
      >
        <DialogContent placement="top" className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            <Segmented
              value={way}
              onValueChange={(next) => setWay(next === "zip" ? "zip" : "chat")}
              aria-label={S.agent.importWayLabel}
              className="w-full"
            >
              <SegmentedItem value="chat">{S.agentPlugins.importWayChat}</SegmentedItem>
              <SegmentedItem value="zip">{S.agentPlugins.importWayZip}</SegmentedItem>
            </Segmented>
            {way === "chat" ? (
              <section aria-label={strings.importChatTitle} className="flex flex-col gap-4">
                <p className="text-sm text-pretty text-muted-foreground">{strings.importChatWhy}</p>
                <FieldGroup className="gap-4">
                  <Field data-invalid={sourceError || undefined}>
                    <FieldLabel htmlFor={sourceId}>{strings.importSourceLabel}</FieldLabel>
                    {multilineSource ? (
                      <Textarea
                        id={sourceId}
                        aria-invalid={sourceError || undefined}
                        aria-describedby={sourceHintId}
                        rows={3}
                        value={source}
                        onChange={(e) => form.setDraft(e.target.value)}
                        placeholder={strings.importSourcePlaceholder}
                      />
                    ) : (
                      <Input
                        id={sourceId}
                        aria-invalid={sourceError || undefined}
                        aria-describedby={sourceHintId}
                        value={source}
                        onChange={(e) => form.setDraft(e.target.value)}
                        placeholder={strings.importSourcePlaceholder}
                        autoComplete="off"
                      />
                    )}
                    <FieldDescription id={sourceHintId}>
                      {strings.importSourceHint}
                    </FieldDescription>
                    {sourceError && <FieldError>{strings.importSourceRequired}</FieldError>}
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={promptId}>{strings.importPromptLabel}</FieldLabel>
                    <Textarea
                      id={promptId}
                      rows={5}
                      readOnly
                      value={chatPrompt}
                      variant="code"
                      className="max-h-48"
                    />
                  </Field>
                </FieldGroup>
              </section>
            ) : (
              <section aria-label={strings.importUploadTitle} className="flex flex-col gap-3">
                <p className="text-sm text-pretty text-muted-foreground">
                  {strings.importUploadDesc}
                </p>
                <Field data-invalid={fileMissing || uploadError !== null || undefined}>
                  {/* Picked or dropped: the kit's upload target, one zip at a time. */}
                  <FileUpload
                    accept={accept}
                    value={[]}
                    disabled={uploading}
                    onValueChange={(files) => onPickFile(files[0])}
                    onFileReject={() => setUploadError(S.agentPlugins.importNotZip)}
                  >
                    <FileUploadDropzone
                      id={pickId}
                      className="gap-2 rounded-lg border border-dashed p-6"
                    >
                      {uploading ? (
                        <Spinner />
                      ) : (
                        <UploadIcon aria-hidden className="size-5 text-muted-foreground" />
                      )}
                      <span className="text-sm font-medium">
                        {uploading ? strings.importUploading : strings.importUploadAction}
                      </span>
                      {file !== null && (
                        <span className="max-w-full truncate font-mono text-xs text-muted-foreground">
                          {file.name}
                        </span>
                      )}
                    </FileUploadDropzone>
                  </FileUpload>
                  {fileMissing && file === null && (
                    <FieldError>{S.agentPlugins.importZipRequired}</FieldError>
                  )}
                  {uploadError && <FieldError>{uploadError}</FieldError>}
                </Field>
              </section>
            )}
          </DialogBody>
          <DialogFooter>
            {way === "chat" && (
              <>
                <Button
                  variant="outline"
                  className="sm:me-auto"
                  disabled={trimmedSource === ""}
                  onClick={() => promptCopy.flash(buildPrompt(trimmedSource))}
                >
                  {promptCopy.copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
                  {strings.importCopyPrompt}
                </Button>
                <span className="sr-only" aria-live="polite" aria-atomic="true">
                  {promptCopy.copied ? uiStrings.copied : ""}
                </span>
              </>
            )}
            <Button variant="outline" disabled={uploading} onClick={requestClose}>
              {S.common.cancel}
            </Button>
            {way === "chat" ? (
              <Button onClick={openChat}>{strings.importOpenChat}</Button>
            ) : (
              <Button disabled={uploading} onClick={pressImport}>
                {uploading && <Spinner data-icon="inline-start" />}
                {S.agent.importAction}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Overwrite confirmation: the import dialog stays underneath, so cancel returns to it; confirm resends the same zip with overwrite: true. */}
      <ConfirmDialog
        open={overwriting !== null}
        title={strings.importOverwriteTitle}
        tone="primary"
        confirmLabel={strings.importOverwriteAction}
        busy={uploading}
        onClose={() => setOverwriting(null)}
        onConfirm={() => {
          if (overwriting !== null) void send(overwriting.dataBase64, overwriting.name, true);
        }}
      >
        <p>{overwriting !== null ? strings.importOverwriteBody(overwriting.name) : ""}</p>
      </ConfirmDialog>
    </>
  );
}
