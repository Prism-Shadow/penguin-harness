/**
 * "Import agent" (the Agents page) and, in replace mode, "Replace from file…" (the settings page):
 * migrate another framework's agent through a chat with the default agent (giving it the
 * agent-porting Skill first; an update over Skills it already has asks), or upload an exported
 * file as it is. A taken id offers another id and, to the owner, an overwrite behind one danger
 * confirmation. What was typed or picked is a draft: closing with it asks first.
 */
import { useId, useState, type ChangeEvent } from "react";
import {
  discardUnsaved,
  toastSuccess,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-ui";
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Spinner,
  cn,
  InfoPopover,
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
import { ARCHIVE_ACCEPT, ARCHIVE_BUTTON_CLASS, agentIdFromArchiveName } from "./archive-file";
import {
  MIGRATION_SOURCES,
  PORTING_PLUGIN,
  installPorting,
  migrationPrompt,
  portingNeed,
  sourceOf,
  type MigrationSource,
} from "./agent-migration";

export interface AgentImportDialogProps {
  projectId: string;
  /** Replace mode: the Agent whose State the file replaces. Absent, the dialog creates an Agent. */
  replace?: { agentId: string; name: string };
  /** The server the file goes to; null for this one. */
  machineId: string | null;
  onClose: () => void;
  /** An import landed: the dialog has said so and read this server's Agent list again. */
  onImported?: () => void;
}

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

  const onPickFile = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    form.patch({ file: picked, agentId: agentIdFromArchiveName(picked.name) });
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
  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) requestClose();
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {replace ? S.agent.replaceTitle(replace.name) : S.agent.importAgent}
            </DialogTitle>
          </DialogHeader>
          {!replace && (
            <section className="flex flex-col gap-3">
              <h3 className="flex items-center gap-1 text-sm font-medium">
                {S.agent.migrateTitle}
                <InfoPopover subject={S.agent.migrateTitle}>{S.agent.migrateInfo}</InfoPopover>
              </h3>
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
              <Field>
                <FieldLabel htmlFor={pathId}>
                  {home ? S.agent.migratePath : S.agent.migratePathOther}
                </FieldLabel>
                <Input
                  id={pathId}
                  required={!home}
                  value={path}
                  placeholder={home ?? ""}
                  className="font-mono"
                  onChange={(e) => form.patch({ path: e.target.value })}
                />
              </Field>
              <PromptFold text={prompt ?? S.agent.migratePrompt(null, "…", projectId)} />
              <Button
                className="self-start"
                disabled={prompt === null || chatAgent === null || busy}
                onClick={() => void openChat()}
              >
                {S.skills.importOpenChat}
              </Button>
            </section>
          )}
          {!replace && <Separator />}
          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-medium">{S.agent.importFileTitle}</h3>
            <div className="flex flex-col gap-1.5">
              <div className="flex min-w-0 items-center gap-2">
                <label
                  className={cn(
                    ARCHIVE_BUTTON_CLASS,
                    "relative cursor-pointer",
                    busy && "pointer-events-none opacity-50",
                  )}
                >
                  <input
                    type="file"
                    className="sr-only"
                    accept={ARCHIVE_ACCEPT}
                    disabled={busy}
                    onChange={onPickFile}
                  />
                  <UploadIcon aria-hidden />
                  {S.agent.importPick}
                </label>
                <span className="min-w-0 truncate font-mono text-xs">{file?.name}</span>
              </div>
              <p className="text-sm text-muted-foreground">{S.agent.importFileHint}</p>
            </div>
            {!replace && file !== null && (
              <Field data-invalid={!idValid || undefined}>
                <FieldLabel htmlFor={idFieldId}>{S.agent.id}</FieldLabel>
                <Input
                  id={idFieldId}
                  required
                  value={agentId}
                  className="font-mono"
                  aria-invalid={!idValid || undefined}
                  aria-describedby={idUnder}
                  onChange={(e) => {
                    form.patch({ agentId: e.target.value });
                    setTaken(null);
                  }}
                />
                {idValid ? (
                  <FieldDescription id={idUnder}>{S.agent.idHint}</FieldDescription>
                ) : (
                  <FieldError id={idUnder}>{S.agent.idHint}</FieldError>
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
            <Button
              className="self-start"
              variant={replace ? "default" : "outline"}
              disabled={file === null || !idValid || busy}
              onClick={() => (replace ? setConfirming(true) : void send(false))}
            >
              {busy && <Spinner />}
              {busy ? S.agent.importing : replace ? S.agent.replaceAction : S.agent.importAction}
            </Button>
          </section>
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
