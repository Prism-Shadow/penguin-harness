/**
 * An Agent's memories: the switch, a card for each group (the user's first, then one for each
 * Workspace) with its memories as rows, and folded at the end what the model is told about them.
 *
 * The Agent writes its memories itself, so adding and changing one is a request to it: the dialog
 * takes what to remember and opens a new conversation with the request written, unsent. A Workspace's
 * request opens there, so that the Agent reads the index it is about to change. Any member may export
 * a group; only an owner imports one, and an import that would lose something names it first.
 *
 * The switch writes at once and touches nothing else. Off, every memory stays and can be read here;
 * new Sessions are only not given them.
 */
import { Fragment, useCallback, useEffect, useId, useState } from "react";

import type {
  MemoryFileInfo,
  MemoryFolderFile,
  MemoryImportMode,
  MemoryScopeInfo,
} from "@prismshadow/penguin-library-agent/types";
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
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FileUpload,
  FileUploadOverlay,
  RadioGroup,
  RadioGroupItem,
  Textarea,
  toast,
  useFileUpload,
} from "@prismshadow/penguin-kit";
import { ArrowLeftIcon, PlusIcon } from "lucide-react";

import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  formatBytes,
  useLocale,
  useProject,
  useAgentLocation,
  toastApiError,
  downloadArchive,
  ReadFailed,
} from "@prismshadow/penguin-web/internal";
import { useAiBridge } from "@prismshadow/penguin-web/internal-hub";
import { ConfirmDialog, Loading } from "./kit-parts";
import {
  SettingsBlock,
  SettingsCard,
  SettingsRow,
  SettingsSwitchRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { CardFormFooter, useCardForm } from "./agent-forms";
import { useMemoryActions, type MemoryPlace } from "./memory-actions";
import { memoryDate, memoryDateInFull } from "./memory-date";
import { MemoryDetail, MemoryFileCode, MemoryRow } from "./memory-parts";
import { memorySentence } from "./memory-text";
import { PromptArea } from "./prompt-area";
import { PromptFold } from "./prompt-fold";
import { TemplateNotice } from "./prompt-injection-controls";
import { buildMemoryAddPrompt } from "./memory-chat-prompts";
import {
  MemoryDocumentError,
  importConfirmPlan,
  memoryUploadOf,
  type MemoryImportPlan,
  type MemoryUpload,
} from "./memory-transfer";
import { useAgentListReload } from "./use-agent-list-reload";

/** One scope group as the tab renders it: the overview entry plus its listed files. */
interface ScopeGroup {
  scope: MemoryScopeInfo;
  files: MemoryFileInfo[];
  /** Files in folders no memory keeps. */
  orphanFiles: MemoryFolderFile[];
  /** Its newest listing failed: the files are the ones listed before, if any. */
  failed?: { cause: unknown };
}

/** A group just read; when that failed, the files it had before stay listed. */
const keepListed = (group: ScopeGroup, before: ScopeGroup | undefined): ScopeGroup =>
  group.failed === undefined || before === undefined ? group : { ...before, failed: group.failed };

/** The two memory prompts as one draft: the always-injected half and the Workspace addendum. */
interface MemoryPrompts {
  prompt: string;
  workspace: string;
}

/** The prompts' baseline until the stored ones arrive. */
const NO_PROMPTS: MemoryPrompts = { prompt: "", workspace: "" };

/** The rows of a group that has many, before "show all". */
const FIRST = 6;

/** What the dialog shows: a memory, or a file one keeps (`topic` null for a folder no memory keeps). */
type Opened = { scope: MemoryScopeInfo; content: string } & (
  | { kind: "topic"; file: MemoryFileInfo }
  | { kind: "file"; file: MemoryFolderFile; topic: MemoryFileInfo | null }
);

export function MemoryTab({
  agentId,
  onConfigChanged,
}: {
  agentId: string;
  /** Config writes happen here directly, so the settings page must refetch its own copy — otherwise a later Prompt-tab save from stale data would silently revert them (e.g. the inserted placeholder). */
  onConfigChanged?: () => void;
}) {
  const { openAiChat } = useAiBridge();
  const { locale } = useLocale();
  const { currentProject } = useProject();
  const projectId = currentProject?.projectId ?? null;
  /** The machine the Agent lives on, where its memory is; null for this server. */
  const machineId = useAgentLocation();
  const reloadAgents = useAgentListReload(machineId);
  // Import writes a whole group at once, so it follows the Agent State snapshot's owner gate;
  // the server enforces it either way, this only keeps the control out of a member's reach.
  const isOwner = currentProject?.role === "owner";

  const [enabled, setEnabled] = useState(true);
  const [templateHasMemory, setTemplateHasMemory] = useState(true);
  const [memoryDir, setMemoryDir] = useState("");
  const [groups, setGroups] = useState<ScopeGroup[] | null>(null);
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null);
  const [switchBusy, setSwitchBusy] = useState(false);
  /** The prompts as last loaded or saved: what the draft below is compared with. */
  const [storedPrompts, setStoredPrompts] = useState<MemoryPrompts | null>(null);
  const formId = useId();
  // Open flag and content are separate: the dialog animates out on close, and nulling the
  // content with it would empty the panel mid-exit. The stale content is simply kept.
  const [viewOpen, setViewOpen] = useState(false);
  const [viewing, setViewing] = useState<Opened | null>(null);
  /** The groups shown in full. */
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState<MemoryScopeInfo | null>(null);
  const [addContent, setAddContent] = useState("");
  /** Open chat was pressed with nothing to remember; cleared as soon as something is typed. */
  const [addMissing, setAddMissing] = useState(false);
  // A picked document waiting for its mode, then the plan the user is being asked to confirm.
  const [importing, setImporting] = useState<{
    scope: MemoryScopeInfo;
    fileName: string;
    upload: MemoryUpload;
  } | null>(null);
  const [importMode, setImportMode] = useState<MemoryImportMode>("skip");
  const [importPlan, setImportPlan] = useState<MemoryImportPlan | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  /**
   * One scope's files. One that can't be read (a bad hand-made directory name, a raced delete) must
   * not blank the whole tab: its group says so.
   */
  const readScope = useCallback(
    async (scope: MemoryScopeInfo): Promise<ScopeGroup> => {
      try {
        const listed = await api.getMemoryFiles(projectId!, agentId, scope.scopeKey, machineId);
        return { scope, files: listed.files, orphanFiles: listed.orphanFiles };
      } catch (e) {
        return { scope, files: [], orphanFiles: [], failed: { cause: e } };
      }
    },
    [projectId, agentId, machineId],
  );
  const readAgain = async (scope: MemoryScopeInfo) => {
    const group = await readScope(scope);
    setGroups(
      (held) =>
        held?.map((h) => (h.scope.scopeKey === scope.scopeKey ? keepListed(group, h) : h)) ?? null,
    );
  };

  // A read after a change refreshes in place: the groups on screen stay until the answer
  // replaces them, so a delete or an import never drops the tab back to its wait.
  const load = useCallback(async () => {
    if (!projectId || !agentId) return;
    try {
      const [overview, configView] = await Promise.all([
        api.getMemoryOverview(projectId, agentId, machineId),
        api.getAgentConfig(projectId, agentId, machineId),
      ]);
      // A clean draft follows the stored prompts; one being typed keeps its text.
      setStoredPrompts({
        prompt: configView.config.memory.prompt,
        workspace: configView.config.memory.workspacePrompt,
      });
      setEnabled(overview.enabled);
      setTemplateHasMemory(overview.templateHasMemory);
      setMemoryDir(overview.memoryDir);
      // Files are the source of truth and each scope is one request; fetch them in parallel.
      const read = await Promise.all(overview.scopes.map(readScope));
      setGroups((held) =>
        read.map((group) =>
          keepListed(
            group,
            held?.find((h) => h.scope.scopeKey === group.scope.scopeKey),
          ),
        ),
      );
      setFailed(null);
    } catch (e) {
      setFailed({ cause: e });
    }
  }, [projectId, agentId, machineId, readScope]);

  useEffect(() => {
    setFailed(null);
    void load();
  }, [load]);

  const toggleEnabled = async (next: boolean) => {
    if (!projectId) return;
    setSwitchBusy(true);
    try {
      const res = await api.putAgentConfig(
        projectId,
        agentId,
        { config: { memory: { enabled: next } } },
        machineId,
      );
      setEnabled(res.config.memory.enabled);
      toast.success(S.agent.savedTakesEffect);
      onConfigChanged?.();
    } catch (e) {
      toastApiError(e);
    } finally {
      setSwitchBusy(false);
    }
  };

  /** The explicit adoption path for an agent whose template predates Memory: one idempotent config write. */
  const insertPlaceholder = async () => {
    if (!projectId) return;
    try {
      const overview = await api.insertMemoryPlaceholder(projectId, agentId, machineId);
      setTemplateHasMemory(overview.templateHasMemory);
      toast.success(S.memory.insertPlaceholderDone);
      onConfigChanged?.();
    } catch (e) {
      toastApiError(e);
    }
  };

  /** Both texts are one form; compared exactly, since whitespace is part of a prompt. */
  const prompts = useCardForm(storedPrompts ?? NO_PROMPTS, async (draft) => {
    if (!projectId) return null;
    try {
      const res = await api.putAgentConfig(
        projectId,
        agentId,
        { config: { memory: { prompt: draft.prompt, workspacePrompt: draft.workspace } } },
        machineId,
      );
      const stored = {
        prompt: res.config.memory.prompt,
        workspace: res.config.memory.workspacePrompt,
      };
      setStoredPrompts(stored);
      toast.success(S.agent.savedTakesEffect);
      onConfigChanged?.();
      return stored;
    } catch (e) {
      toastApiError(e);
      return null;
    }
  });

  const openView = async (scope: MemoryScopeInfo, file: MemoryFileInfo) => {
    if (!projectId) return;
    try {
      const res = await api.getMemoryFile(projectId, agentId, scope.scopeKey, file.name, machineId);
      setViewing({ kind: "topic", scope, file: res.file, content: res.content });
      setViewOpen(true);
    } catch (e) {
      toastApiError(e);
    }
  };

  /** Opens one kept file as code, in the same panel; from a memory's view, Back returns to it. */
  const openFileView = async (
    scope: MemoryScopeInfo,
    file: MemoryFolderFile,
    topic: MemoryFileInfo | null,
  ) => {
    if (!projectId) return;
    try {
      // The one file route answers a kept file's path as well as a topic's name.
      const res = await api.getMemoryFile(projectId, agentId, scope.scopeKey, file.path, machineId);
      const read = { path: file.path, size: res.file.size, modifiedAt: res.file.modifiedAt };
      setViewing({ kind: "file", scope, file: read, topic, content: res.content });
      setViewOpen(true);
    } catch (e) {
      toastApiError(e);
    }
  };

  /** Absolute path of a memory or of a file it keeps: `name` for a memory, `path` for a kept file. */
  const memoryFilePath = (scope: MemoryScopeInfo, scopePath: string) =>
    `${memoryDir}/${scope.scopeKey}/${scopePath}`;

  const placeOf = (scope: MemoryScopeInfo): MemoryPlace => ({
    projectId: projectId ?? "",
    agentId,
    machineId,
    scopeKey: scope.scopeKey,
    ...(scope.workspacePath !== undefined ? { workspacePath: scope.workspacePath } : {}),
  });

  /** What was deleted leaves the dialog too: a memory with its files, a file back to its memory. */
  const actions = useMemoryActions({
    onDeleted: (thing) => {
      if (viewing !== null && viewOpen) {
        const topic = viewing.kind === "topic" ? viewing.file : viewing.topic;
        if (thing.kind === "topic" || topic === null) setViewOpen(false);
        else void openView(viewing.scope, topic);
      }
      void load();
      // The Agent's own page counts its memories.
      void reloadAgents();
    },
  });
  const editTopic = (scope: MemoryScopeInfo, file: MemoryFileInfo) => {
    setViewOpen(false);
    actions.edit({ kind: "topic", place: placeOf(scope), file });
  };

  /**
   * The jump into a new conversation: the AI bridge prefills the draft with the
   * prompt and pins this Agent — and for a Workspace scope pins that Workspace too, so the
   * Session reads the very index it is about to change.
   */
  const openChatWithDraft = (text: string, workspacePath: string | undefined) => {
    openAiChat({
      agentId,
      text,
      ...(workspacePath !== undefined ? { workspace: workspacePath } : {}),
      machineId,
    });
  };

  /** Opens the add modal for one scope: content empty; Copy waits for it, Open chat checks it. */
  const openAdd = (scope: MemoryScopeInfo) => {
    setAddContent("");
    setAddMissing(false);
    setAdding(scope);
  };

  const addPrompt = adding ? buildMemoryAddPrompt(adding.kind, addContent) : "";

  const addError = addMissing && addContent.trim() === "";
  const openAddChat = () => {
    if (!adding) return;
    if (addContent.trim() === "") {
      // Checked on the press (the kit's Forms pattern): said under the field, caret in it.
      setAddMissing(true);
      document.getElementById(`${formId}-add`)?.focus();
      return;
    }
    openChatWithDraft(addPrompt, adding.workspacePath);
  };

  /** Downloads one group's folder as a zip (the shared archive download: a failure shows in the download panel, never as a saved error body). */
  const exportScope = async (scope: MemoryScopeInfo) => {
    if (!projectId) return;
    try {
      await downloadArchive(
        api.memoryScopeArchiveUrl(projectId, agentId, scope.scopeKey, machineId),
        `${agentId}-${scope.scopeKey}-memory`,
      );
    } catch (e) {
      toastApiError(e);
    }
  };

  /** Reads the picked file and opens the import modal; a file that is neither a zip nor a document never gets that far. */
  const pickImport = async (scope: MemoryScopeInfo, file: File) => {
    try {
      const upload = memoryUploadOf(new Uint8Array(await file.arrayBuffer()));
      setImportMode("skip");
      setImporting({ scope, fileName: file.name, upload });
    } catch (e) {
      toast.error(e instanceof MemoryDocumentError ? e.message : S.memory.importInvalidFile);
    }
  };

  /**
   * Sends the import. Without `confirm`, one that would destroy something comes back refused,
   * naming what is at stake: that opens the confirmation, whose button sends it again confirmed.
   */
  const runImport = async (confirm: boolean) => {
    if (!projectId || !importing) return;
    setImportBusy(true);
    try {
      const res = await api.importMemoryScope(
        projectId,
        agentId,
        importing.scope.scopeKey,
        { mode: importMode, confirm, ...importing.upload },
        machineId,
      );
      const touched = res.added.length + res.overwritten.length + res.removed.length;
      if (touched === 0) toast.success(S.memory.importNothingNew);
      else
        toast.success(
          S.memory.importDone(res.added.length, res.overwritten.length, res.removed.length),
        );
      setImportPlan(null);
      setImporting(null);
      await load();
      // The agent card's memory count changed; refresh the list provider too.
      void reloadAgents();
    } catch (e) {
      const plan = confirm ? null : importConfirmPlan(e);
      if (plan !== null) setImportPlan(plan);
      else toastApiError(e);
    } finally {
      setImportBusy(false);
    }
  };

  const scopeTitle = (scope: MemoryScopeInfo): string =>
    scope.kind === "user"
      ? S.memory.userScope
      : (scope.workspacePath?.split(/[\\/]/).filter(Boolean).at(-1) ?? scope.scopeKey);

  /** One group: its memories as rows, what lies in no memory's folder, and what can be done with it. */
  const scopeCard = ({ scope, files, orphanFiles, failed }: ScopeGroup) => {
    const title = scopeTitle(scope);
    const none = files.length === 0 && orphanFiles.length === 0;
    const all = whole.has(scope.scopeKey) || files.length <= FIRST;
    const card = (
      <SettingsCard
        title={title}
        action={
          <>
            <Button
              size="sm"
              variant="ghost"
              aria-label={S.memory.exportScopeLabel(title)}
              onClick={() => void exportScope(scope)}
            >
              {S.memory.exportScope}
            </Button>
            {isOwner && <ImportButton label={S.memory.importScopeLabel(title)} />}
            <Button
              size="sm"
              variant="outline"
              aria-label={S.memory.addScopeLabel(title)}
              onClick={() => openAdd(scope)}
            >
              <PlusIcon data-icon="inline-start" aria-hidden />
              {S.memory.add}
            </Button>
          </>
        }
        {...(scope.workspacePath !== undefined
          ? { description: <span className="font-mono break-all">{scope.workspacePath}</span> }
          : {})}
      >
        {failed && (
          <SettingsBlock>
            <ReadFailed
              title={S.readFailed.memoryScope}
              cause={failed.cause}
              context={{ what: "a group of an Agent's memories could not be read" }}
              onRetry={() => readAgain(scope)}
            />
          </SettingsBlock>
        )}
        {none && !failed && (
          <SettingsRow
            label={scope.kind === "user" ? S.memory.emptyUserScope : S.memory.emptyScope}
          />
        )}
        {(all ? files : files.slice(0, FIRST)).map((file) => (
          <MemoryRow
            key={file.name}
            title={memorySentence(file)}
            {...(file.files.length > 0 ? { note: S.memory.fileCount(file.files.length) } : {})}
            date={memoryDate(file, locale)}
            dateInFull={memoryDateInFull(file, locale)}
            onOpen={() => void openView(scope, file)}
            onEdit={() => editTopic(scope, file)}
            onDelete={() => actions.remove({ kind: "topic", place: placeOf(scope), file })}
          />
        ))}
        {orphanFiles.length > 0 && (
          <SettingsRow label={S.memory.orphanFiles} description={S.memory.orphanFilesHint} />
        )}
        {orphanFiles.map((file) => (
          <MemoryRow
            key={file.path}
            title={file.path}
            note={formatBytes(file.size)}
            date={memoryDate(file, locale)}
            dateInFull={memoryDateInFull(file, locale)}
            onOpen={() => void openFileView(scope, file, null)}
            onDelete={() =>
              actions.remove({ kind: "file", place: placeOf(scope), path: file.path })
            }
          />
        ))}
        {files.length > FIRST && (
          <SettingsBlock>
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={all}
              onClick={() =>
                setWhole((prev) => {
                  const next = new Set(prev);
                  if (!next.delete(scope.scopeKey)) next.add(scope.scopeKey);
                  return next;
                })
              }
            >
              {all ? S.agent.home.showFewer : S.agent.home.showAll(files.length)}
            </Button>
          </SettingsBlock>
        )}
      </SettingsCard>
    );
    // The owner may drop an exported zip on the group to import it; its Import browses for one.
    // Either way the import dialog asks what to do with names the group already has.
    return isOwner ? (
      <FileUpload
        key={scope.scopeKey}
        accept=".zip,application/zip,.json,application/json"
        value={[]}
        onValueChange={(picked) => {
          const file = picked[0];
          if (file !== undefined) void pickImport(scope, file);
        }}
        onFileReject={() => toast.error(S.memory.importInvalidFile)}
      >
        {card}
        <FileUploadOverlay variant="frame" title={S.memory.importScopeLabel(title)} />
      </FileUpload>
    ) : (
      <Fragment key={scope.scopeKey}>{card}</Fragment>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {failed !== null && (
        <ReadFailed
          title={groups === null ? S.readFailed.memory : S.readFailed.stale}
          cause={failed.cause}
          context={{ what: "an Agent's memory could not be loaded" }}
          onRetry={load}
        />
      )}
      {groups === null ? (
        failed === null && <Loading rows={4} />
      ) : (
        <>
          <SettingsCard footnote={S.memory.desc}>
            <SettingsSwitchRow
              label={S.memory.enable}
              checked={enabled}
              onChange={(v) => void toggleEnabled(v)}
              disabled={switchBusy}
            />
          </SettingsCard>

          {!templateHasMemory && (
            <TemplateNotice
              action={{
                label: S.memory.insertPlaceholder,
                onClick: () => void insertPlaceholder(),
              }}
            >
              {S.memory.templateMissing}
            </TemplateNotice>
          )}

          {groups.map(scopeCard)}

          <PromptFold
            id="agent-memory-prompt"
            title={S.memory.promptSection}
            unsaved={prompts.form.dirty}
            hint={S.memory.promptSectionHint}
            placeholders={S.memory.promptPlaceholders}
            footer={<CardFormFooter at={prompts} />}
          >
            <SettingsBlock>
              <PromptArea
                label={S.memory.promptLabel}
                rows={12}
                tokens={S.memory.promptPlaceholders.map(([token = ""]) => token)}
                value={prompts.form.draft.prompt}
                onChange={(prompt) => prompts.form.patch({ prompt })}
              />
            </SettingsBlock>
            <SettingsBlock>
              <PromptArea
                label={S.memory.workspacePromptLabel}
                rows={6}
                tokens={S.memory.promptPlaceholders.map(([token = ""]) => token)}
                value={prompts.form.draft.workspace}
                onChange={(workspace) => prompts.form.patch({ workspace })}
              />
            </SettingsBlock>
          </PromptFold>
        </>
      )}

      {/* As tall as what it shows; a long memory or file scrolls under its title and buttons. */}
      <Dialog open={viewOpen} onOpenChange={setViewOpen}>
        <DialogContent className={viewing?.kind === "file" ? "sm:max-w-2xl" : "sm:max-w-lg"}>
          <DialogHeader>
            <DialogTitle className="wrap-break-word">
              {viewing === null
                ? ""
                : viewing.kind === "topic"
                  ? memorySentence(viewing.file)
                  : viewing.file.path}
            </DialogTitle>
          </DialogHeader>
          {viewing && (
            <DialogBody className="flex flex-col gap-3">
              {viewing.kind === "topic" ? (
                <MemoryDetail
                  titled={false}
                  memory={viewing.file}
                  content={viewing.content}
                  facts={[scopeTitle(viewing.scope), memoryDate(viewing.file, locale)]}
                  locale={locale}
                  onOpenFile={(file) => void openFileView(viewing.scope, file, viewing.file)}
                />
              ) : (
                <>
                  <p className="font-mono text-xs break-all text-muted-foreground">
                    {memoryFilePath(viewing.scope, viewing.file.path)}
                  </p>
                  <MemoryFileCode path={viewing.file.path} code={viewing.content} />
                </>
              )}
            </DialogBody>
          )}
          {viewing && (
            <DialogFooter>
              <Button
                variant="destructive"
                className="sm:me-auto"
                onClick={() =>
                  actions.remove(
                    viewing.kind === "topic"
                      ? { kind: "topic", place: placeOf(viewing.scope), file: viewing.file }
                      : { kind: "file", place: placeOf(viewing.scope), path: viewing.file.path },
                  )
                }
              >
                {S.memory.delete}
              </Button>
              {viewing.kind === "topic" ? (
                <Button variant="outline" onClick={() => editTopic(viewing.scope, viewing.file)}>
                  {S.memory.edit}
                </Button>
              ) : (
                viewing.topic && (
                  <Button
                    variant="outline"
                    onClick={() => viewing.topic && void openView(viewing.scope, viewing.topic)}
                  >
                    <ArrowLeftIcon data-icon="inline-start" aria-hidden />
                    {S.memory.backToMemory(memorySentence(viewing.topic))}
                  </Button>
                )
              )}
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>

      {/* Add bridge dialog: the edit dialog's shape, but the content field is required — the
          prompt is meaningless without it, so both actions stay off until it is filled. */}
      <Dialog open={adding !== null} onOpenChange={(open) => !open && setAdding(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{S.memory.addTitle}</DialogTitle>
            <DialogDescription>{S.memory.addWhy}</DialogDescription>
          </DialogHeader>
          {adding && (
            <DialogBody className="flex flex-col gap-3">
              <Field data-invalid={addError || undefined}>
                <FieldLabel htmlFor={`${formId}-add`}>{S.memory.addContentLabel}</FieldLabel>
                <Textarea
                  id={`${formId}-add`}
                  required
                  aria-invalid={addError || undefined}
                  rows={4}
                  value={addContent}
                  onChange={(e) => setAddContent(e.target.value)}
                  placeholder={S.memory.addContentPlaceholder}
                />
                {addError && <FieldError>{S.memory.addContentRequired}</FieldError>}
              </Field>
              <Field>
                <FieldLabel htmlFor={`${formId}-add-prompt`}>{S.memory.editPromptLabel}</FieldLabel>
                <Textarea
                  id={`${formId}-add-prompt`}
                  rows={6}
                  readOnly
                  value={addPrompt}
                  className="text-muted-foreground"
                />
              </Field>
            </DialogBody>
          )}
          <DialogFooter>
            <CopyButton
              variant="outline"
              size="default"
              value={addPrompt}
              disabled={addContent.trim() === ""}
            >
              {S.memory.editCopyPrompt}
            </CopyButton>
            <Button onClick={openAddChat}>{S.memory.editOpenChat}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Import dialog: the file that was picked, then the one consequential choice — what to do
          with a name this group already has. The default loses nothing; the other two are held
          behind the confirmation below. */}
      <Dialog open={importing !== null} onOpenChange={(open) => !open && setImporting(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{S.memory.importTitle}</DialogTitle>
            <DialogDescription>{S.memory.importWhy}</DialogDescription>
          </DialogHeader>
          {importing && (
            <DialogBody className="flex flex-col gap-4">
              <p className="font-mono text-xs break-all text-muted-foreground">
                {importing.fileName}
              </p>
              <FieldSet>
                <FieldLegend variant="label">{S.memory.importModeLabel}</FieldLegend>
                <RadioGroup
                  name="memory-import-mode"
                  value={importMode}
                  onValueChange={(value) => setImportMode(value as MemoryImportMode)}
                >
                  {(
                    [
                      ["skip", S.memory.importModeSkip, S.memory.importModeSkipHint],
                      ["overwrite", S.memory.importModeOverwrite, S.memory.importModeOverwriteHint],
                      ["replace", S.memory.importModeReplace, S.memory.importModeReplaceHint],
                    ] as const
                  ).map(([value, label, hint]) => (
                    <Field key={value} orientation="horizontal">
                      <RadioGroupItem value={value} id={`${formId}-mode-${value}`} />
                      <FieldContent>
                        <FieldLabel htmlFor={`${formId}-mode-${value}`}>{label}</FieldLabel>
                        <FieldDescription>{hint}</FieldDescription>
                      </FieldContent>
                    </Field>
                  ))}
                </RadioGroup>
              </FieldSet>
            </DialogBody>
          )}
          <DialogFooter>
            <Button disabled={importBusy} onClick={() => void runImport(false)}>
              {S.memory.importAction}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* What the chosen mode costs, memory by memory, before it runs. The import dialog stays
          underneath, so cancelling comes back to the mode choice rather than to an empty tab. */}
      <ConfirmDialog
        open={importPlan !== null}
        tone="danger"
        title={S.memory.importConfirmTitle}
        confirmLabel={S.memory.importAction}
        busy={importBusy}
        onClose={() => setImportPlan(null)}
        onConfirm={() => void runImport(true)}
      >
        <div className="flex flex-col gap-1.5">
          {importPlan && importPlan.overwritten.length > 0 && (
            <p className="wrap-break-word">
              {S.memory.importWillOverwrite(importPlan.overwritten)}
            </p>
          )}
          {importPlan && importPlan.removed.length > 0 && (
            <p className="wrap-break-word">{S.memory.importWillRemove(importPlan.removed)}</p>
          )}
          {importPlan?.replacesIndex && <p>{S.memory.importWillReplaceIndex}</p>}
          <p>{S.memory.importIrreversible}</p>
        </div>
      </ConfirmDialog>

      {actions.dialogs}
    </div>
  );
}

/** A group's Import: browses for an exported file through the FileUpload around the group. */
function ImportButton({ label }: { label: string }) {
  const upload = useFileUpload();
  return (
    <Button size="sm" variant="ghost" aria-label={label} onClick={upload.open}>
      {S.memory.importScope}
    </Button>
  );
}
