/**
 * "Import agent" (the Agents page) and, in replace mode, "Replace from file…" (the settings page).
 * Importing is one of two ways, chosen at the top of the dialog: upload an exported file as it
 * is, or migrate another framework's agent through a chat with the default agent (giving it the
 * agent-porting Skill first; an update over Skills it already has asks). Each way has the
 * dialog's one footer: Cancel and its own action. Replace mode has the file alone. A taken id
 * offers another id and, to the owner, an overwrite behind one danger confirmation. What was
 * typed or picked is a draft: closing with it asks first, and switching ways keeps it.
 */
import { useId, useRef, useState } from "react";
import {
  discardUnsaved,
  toastSuccess,
  useFormDraft,
  useGuardedClose,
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
  FieldLabel,
  FileUpload,
  FileUploadTrigger,
  Input,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from "@prismshadow/penguin-kit";
import { RefreshCwIcon, TriangleAlertIcon, UploadIcon } from "lucide-react";
import { ConfirmDialog } from "./kit-parts";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  toastInstall,
  S,
  SEMANTIC_ID_PATTERN,
  toastApiError,
  agentDisplayName,
  useProject,
  pickDefaultAgent,
} from "@prismshadow/penguin-web/internal";
import { PromptFold, useAiBridge } from "@prismshadow/penguin-web/internal-hub";
import { ARCHIVE_ACCEPT, agentIdFromArchiveName } from "./archive-file";
import {
  MIGRATION_SOURCES,
  PORTING_PLUGIN,
  installPorting,
  migrationPrompt,
  portingNeed,
  sourceOf,
  type MigrationSource,
} from "./agent-migration";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

export interface AgentImportDialogProps extends DialogPresenceProps {
  projectId: string;
  /** Replace mode: the Agent whose State the file replaces. Absent, the dialog creates an Agent. */
  replace?: { agentId: string; name: string };
  /** The server the file goes to; null for this one. */
  machineId: string | null;
  onClose: () => void;
  /** An import landed: the dialog has said so and read this server's Agent list again. */
  onImported?: () => void;
}

/** The picker holds nothing itself: the draft keeps the one file picked. */
const NO_FILES: File[] = [];

interface ImportDraft {
  framework: MigrationSource;
  path: string;
  file: File | null;
  agentId: string;
}

/** What the draft is compared by: the text trimmed, the file by what identifies it. */
const normalize = (d: ImportDraft) => ({
  ...d,
  path: d.path.trim(),
  agentId: d.agentId.trim(),
  file: d.file && [d.file.name, d.file.size, d.file.lastModified],
});

export function AgentImportDialog(props: AgentImportDialogProps) {
  const { projectId, replace, machineId, onClose, onImported } = props;
  const { currentProject, agents, reloadAgents } = useProject();
  const { openAiChat } = useAiBridge();
  const form = useFormDraft<ImportDraft>(
    { framework: "claude-code", path: "", file: null, agentId: "" },
    { normalize },
  );
  const { framework, path, file, agentId } = form.draft;
  /** Which way in: the file (the only one in replace mode) or a migration through a chat. */
  const [way, setWay] = useState<"file" | "framework">("file");
  const [busy, setBusy] = useState(false);
  /** The id a 409 `agent_exists` named; cleared by the next edit of the id or the file. */
  const [taken, setTaken] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  /** The plugin update the chat waits on, which overwrites the Agent's copies of its Skills. */
  const [confirmingUpdate, setConfirmingUpdate] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const idFieldId = useId();
  const frameworkId = useId();
  const pathId = useId();
  const idUnder = `${idFieldId}-under`;
  const fileHintId = useId();
  const pathRef = useRef<HTMLInputElement>(null);
  const pickId = useId();
  // Each section is checked when its button is pressed (the kit's Forms pattern); after that,
  // as its fields change.
  const [chatPressed, setChatPressed] = useState(false);
  const [importPressed, setImportPressed] = useState(false);
  /** The last picked or dropped file was not a package the server takes. */
  const [wrongType, setWrongType] = useState(false);
  const frameworks = [
    ...MIGRATION_SOURCES.map((source) => ({ value: source.id, label: source.name })),
    { value: "other", label: S.agent.migrateOther },
  ];
  const id = replace?.agentId ?? agentId.trim();
  const chatAgent = pickDefaultAgent(agents);
  const prompt = migrationPrompt(framework, path, projectId);
  const home = sourceOf(framework)?.home;

  /** `updateConfirmed`: the update confirmation was answered. */
  const openChat = async (updateConfirmed = false) => {
    if (prompt === null || chatAgent === null) return;
    setBusy(true);
    try {
      const need = updateConfirmed ? "update" : await portingNeed(projectId, chatAgent.agentId);
      if (need === "update" && !updateConfirmed) {
        setConfirmingUpdate(true);
        setBusy(false);
        return;
      }
      if (need !== "ready") {
        const done = await installPorting(projectId, chatAgent.agentId);
        toastInstall(
          S.plugins.installedToast(PORTING_PLUGIN, agentDisplayName(chatAgent)),
          PORTING_PLUGIN,
          done.modules,
        );
      }
      discardUnsaved(form.scope);
      openAiChat({ agentId: chatAgent.agentId, text: prompt });
      onClose();
    } catch (e) {
      toastApiError(e);
      setBusy(false);
    }
  };

  const onPickFile = (picked: File | undefined) => {
    if (!picked) return;
    form.patch({ file: picked, agentId: agentIdFromArchiveName(picked.name) });
    setWrongType(false);
    setTaken(null);
  };

  /** Uploads the file as Agent `id`; `overwrite` replaces that Agent's State. */
  const send = async (overwrite: boolean) => {
    if (file === null) return;
    setBusy(true);
    try {
      const res = await api.importAgentArchive(
        projectId,
        file,
        { agentId: id, overwrite },
        machineId,
      );
      const name = res.agent.name ?? res.agent.agentId;
      const { imported, skipped } = res.sessions;
      toastSuccess(S.agent.importDone(name, res.mode === "overwritten", imported, skipped.length));
      discardUnsaved(form.scope);
      if (machineId === null) void reloadAgents().catch(() => {});
      onImported?.();
      onClose();
    } catch (e) {
      if (!overwrite && e instanceof ApiError && e.code === "agent_exists") {
        setTaken(e.details?.agentId ?? id);
      } else toastApiError(e);
      setBusy(false);
      setConfirming(false);
    }
  };
  const updatePortingAndChat = () => void openChat(true);
  /** The confirmation's action: the same file again, replacing the existing Agent's State. */
  const overwriteFromFile = () => void send(true);

  const idValid = SEMANTIC_ID_PATTERN.test(id);
  const pathMissing = prompt === null;
  const pathError = chatPressed && pathMissing ? S.agent.migratePathRequired : undefined;
  const fileError = wrongType
    ? S.agent.importFileType
    : importPressed && file === null
      ? S.agent.importFileRequired
      : undefined;
  const idError =
    importPressed && file !== null && !replace && !idValid ? S.agent.idHint : undefined;

  const pressChat = () => {
    setChatPressed(true);
    if (pathMissing) return pathRef.current?.focus();
    void openChat();
  };
  const pressImport = () => {
    setImportPressed(true);
    if (file === null) return document.getElementById(pickId)?.focus();
    if (!replace && !idValid) return document.getElementById(idFieldId)?.focus();
    if (replace) setConfirming(true);
    else void send(false);
  };
  return (
    <>
      <Dialog
        open={props.open ?? true}
        onOpenChangeComplete={props.onOpenChangeComplete}
        onOpenChange={(open) => {
          if (!open) requestClose();
        }}
      >
        <DialogContent placement="top" className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {replace ? S.agent.replaceTitle(replace.name) : S.agent.importAgent}
            </DialogTitle>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            {!replace && (
              <Segmented
                value={way}
                onValueChange={(next) => setWay(next === "framework" ? "framework" : "file")}
                aria-label={S.agent.importWayLabel}
                className="w-full"
              >
                <SegmentedItem value="file">{S.agent.importWayFile}</SegmentedItem>
                <SegmentedItem value="framework">{S.agent.importWayFramework}</SegmentedItem>
              </Segmented>
            )}
            {way === "framework" && !replace ? (
              <section aria-label={S.agent.migrateTitle} className="flex flex-col gap-3">
                <p className="text-sm text-pretty text-muted-foreground">{S.agent.migrateInfo}</p>
                <Field>
                  <FieldLabel htmlFor={frameworkId}>{S.agent.migrateFramework}</FieldLabel>
                  <Select
                    items={frameworks}
                    value={framework}
                    onValueChange={(next) => {
                      if (next !== null) form.patch({ framework: next as MigrationSource });
                    }}
                  >
                    <SelectTrigger id={frameworkId} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {frameworks.map((f) => (
                        <SelectItem key={f.value} value={f.value}>
                          {f.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field data-invalid={pathError !== undefined || undefined}>
                  <FieldLabel htmlFor={pathId} optional={home !== undefined}>
                    {home ? S.agent.migratePath : S.agent.migratePathOther}
                  </FieldLabel>
                  <Input
                    ref={pathRef}
                    id={pathId}
                    required={!home}
                    value={path}
                    placeholder={home ?? ""}
                    className="font-mono"
                    aria-invalid={pathError !== undefined || undefined}
                    onChange={(e) => form.patch({ path: e.target.value })}
                  />
                  {pathError !== undefined && <FieldError>{pathError}</FieldError>}
                </Field>
                <PromptFold text={prompt ?? S.agent.migratePrompt(null, "…", projectId)} />
              </section>
            ) : (
              <section
                aria-label={replace ? S.agent.importFileTitle : S.agent.importWayFile}
                className="flex flex-col gap-3"
              >
                <Field data-invalid={fileError !== undefined || undefined}>
                  {/* The picker, and a drop target for a package dragged onto it. */}
                  <FileUpload
                    className="flex-row items-center gap-2"
                    accept={ARCHIVE_ACCEPT}
                    disabled={busy}
                    value={NO_FILES}
                    onValueChange={(files) => onPickFile(files[0])}
                    onFileReject={() => setWrongType(true)}
                  >
                    <FileUploadTrigger
                      id={pickId}
                      aria-describedby={fileHintId}
                      render={<Button variant="outline" className="shrink-0" />}
                    >
                      <UploadIcon aria-hidden />
                      {S.agent.importPick}
                    </FileUploadTrigger>
                    <span className="min-w-0 truncate font-mono text-xs">{file?.name}</span>
                  </FileUpload>
                  <FieldDescription id={fileHintId}>{S.agent.importFileHint}</FieldDescription>
                  {fileError !== undefined && <FieldError>{fileError}</FieldError>}
                </Field>
                {!replace && file !== null && (
                  <Field data-invalid={idError !== undefined || undefined}>
                    <FieldLabel htmlFor={idFieldId}>{S.agent.id}</FieldLabel>
                    <Input
                      id={idFieldId}
                      required
                      value={agentId}
                      className="font-mono"
                      aria-invalid={idError !== undefined || undefined}
                      aria-describedby={idUnder}
                      onChange={(e) => {
                        form.patch({ agentId: e.target.value });
                        setTaken(null);
                      }}
                    />
                    {idError === undefined ? (
                      <FieldDescription id={idUnder}>{S.agent.idHint}</FieldDescription>
                    ) : (
                      <FieldError id={idUnder}>{idError}</FieldError>
                    )}
                    {taken !== null && (
                      <div
                        role="alert"
                        className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
                      >
                        <span className="flex items-center gap-1.5">
                          <TriangleAlertIcon aria-hidden className="size-4 shrink-0 text-warning" />
                          {S.agent.importExists(taken)}
                        </span>
                        <Button
                          size="sm"
                          variant="link"
                          className="h-auto px-0"
                          onClick={() => document.getElementById(idFieldId)?.focus()}
                        >
                          {S.agent.importRename}
                        </Button>
                        {currentProject?.role === "owner" && (
                          <Button
                            size="sm"
                            variant="link"
                            className="h-auto px-0"
                            onClick={() => setConfirming(true)}
                          >
                            {S.agent.importOverwrite}
                          </Button>
                        )}
                      </div>
                    )}
                  </Field>
                )}
              </section>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={requestClose}>
              {S.common.cancel}
            </Button>
            {way === "framework" && !replace ? (
              <Button disabled={chatAgent === null || busy} onClick={pressChat}>
                {busy && <Spinner />}
                {S.skills.importOpenChat}
              </Button>
            ) : (
              <Button disabled={busy} onClick={pressImport}>
                {busy && <Spinner />}
                {busy ? S.agent.importing : replace ? S.agent.replaceAction : S.agent.importAction}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirmingUpdate}
        title={S.plugins.updateConfirmTitle(PORTING_PLUGIN)}
        tone="primary"
        icon={RefreshCwIcon}
        busy={busy}
        confirmLabel={S.skills.updateAction}
        onClose={() => setConfirmingUpdate(false)}
        onConfirm={updatePortingAndChat}
      >
        {S.plugins.updateConfirmWarning(PORTING_PLUGIN)}
      </ConfirmDialog>
      <ConfirmDialog
        open={confirming && file !== null}
        title={S.agent.overwriteTitle}
        busy={busy}
        confirmLabel={replace ? S.agent.replaceAction : S.agent.importOverwrite}
        onClose={() => setConfirming(false)}
        onConfirm={overwriteFromFile}
      >
        {S.agent.overwriteBody(id, file?.name ?? "")}
      </ConfirmDialog>
    </>
  );
}
