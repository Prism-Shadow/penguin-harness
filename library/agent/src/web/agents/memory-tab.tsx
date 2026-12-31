/**
 * An Agent's memories: the switch, a card for each group (the user's first, then one a Workspace),
 * and folded at the end what the model is told about them.
 *
 * The Agent writes its memories itself, so adding and changing one is a request to it, opened as a
 * new conversation, unsent. Off, every memory stays and can be read here; new Sessions are only not
 * given them.
 */
import { useCallback, useEffect, useState } from "react";

import type {
  MemoryFileInfo,
  MemoryFolderFile,
  MemoryScopeInfo,
} from "@prismshadow/penguin-library-agent/types";
import { toast } from "@prismshadow/penguin-kit";

import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  useProject,
  useAgentLocation,
  toastApiError,
  downloadArchive,
  ReadFailed,
} from "@prismshadow/penguin-web/internal";
import { useAiBridge } from "@prismshadow/penguin-web/internal-hub";
import { Loading } from "./kit-parts";
import {
  SettingsBlock,
  SettingsCard,
  SettingsSwitchRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { CardFormFooter, useCardForm } from "./agent-forms";
import { useMemoryActions, type MemoryPlace } from "./memory-actions";
import { PromptArea } from "./prompt-area";
import { PromptFold } from "./prompt-fold";
import { TemplateNotice } from "./prompt-injection-controls";
import { MemoryGroup, type ScopeGroup } from "./memory-group";
import { MemoryView, type Opened } from "./memory-view";
import { useMemoryAdd } from "./memory-add";
import { useMemoryImport } from "./memory-import";
import { useAgentListReload } from "./use-agent-list-reload";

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

export function MemoryTab({
  agentId,
  onConfigChanged,
}: {
  agentId: string;
  /** The page reads the config again: a later save there from an old copy would undo this one. */
  onConfigChanged?: () => void;
}) {
  const { openAiChat } = useAiBridge();
  const { currentProject } = useProject();
  const projectId = currentProject?.projectId ?? null;
  /** The machine the Agent lives on, where its memory is; null for this server. */
  const machineId = useAgentLocation();
  const reloadAgents = useAgentListReload(machineId);
  // Only an owner imports; the server holds to it too.
  const isOwner = currentProject?.role === "owner";

  const [enabled, setEnabled] = useState(true);
  const [templateHasMemory, setTemplateHasMemory] = useState(true);
  const [memoryDir, setMemoryDir] = useState("");
  const [groups, setGroups] = useState<ScopeGroup[] | null>(null);
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null);
  const [switchBusy, setSwitchBusy] = useState(false);
  /** The prompts as last loaded or saved: what the draft below is compared with. */
  const [storedPrompts, setStoredPrompts] = useState<MemoryPrompts | null>(null);
  // Two states: the dialog keeps its content while it fades out.
  const [viewOpen, setViewOpen] = useState(false);
  const [viewing, setViewing] = useState<Opened | null>(null);
  /** One group's files. One that can't be read says so itself; the others stay. */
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

  // The groups on screen stay until the answer replaces them.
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

  /** For an Agent whose template is older than Memory. */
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
        {
          config: {
            memory: { prompt: draft.prompt, workspacePrompt: draft.workspace },
          },
        },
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
      void reloadAgents();
    },
  });
  const editTopic = (scope: MemoryScopeInfo, file: MemoryFileInfo) => {
    setViewOpen(false);
    actions.edit({ kind: "topic", place: placeOf(scope), file });
  };

  /** A Workspace's request opens there: the Agent reads the index it is about to change. */
  const add = useMemoryAdd((text, workspacePath) =>
    openAiChat({
      agentId,
      text,
      ...(workspacePath !== undefined ? { workspace: workspacePath } : {}),
      machineId,
    }),
  );
  const afterChange = async () => {
    await load();
    // The Agents list and the Agent's own page count its memories.
    void reloadAgents();
  };
  const importing = useMemoryImport({
    projectId,
    agentId,
    machineId,
    onDone: afterChange,
  });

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

          {groups.map((group) => {
            const { scope } = group;
            return (
              <MemoryGroup
                key={scope.scopeKey}
                group={group}
                place={placeOf(scope)}
                isOwner={isOwner}
                onAdd={() => add.open(scope)}
                onExport={() => void exportScope(scope)}
                onImport={(file) => void importing.pick(scope, file)}
                onRetry={() => readAgain(scope)}
                onOpen={(file) => void openView(scope, file)}
                onOpenFile={(file) => void openFileView(scope, file, null)}
                onEdit={(file) => editTopic(scope, file)}
                onDelete={actions.remove}
              />
            );
          })}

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
                disabled={prompts.busy}
              />
            </SettingsBlock>
            <SettingsBlock>
              <PromptArea
                label={S.memory.workspacePromptLabel}
                rows={6}
                tokens={S.memory.promptPlaceholders.map(([token = ""]) => token)}
                value={prompts.form.draft.workspace}
                onChange={(workspace) => prompts.form.patch({ workspace })}
                disabled={prompts.busy}
              />
            </SettingsBlock>
          </PromptFold>
        </>
      )}

      <MemoryView
        open={viewOpen}
        onOpenChange={setViewOpen}
        viewing={viewing}
        memoryDir={memoryDir}
        placeOf={placeOf}
        onOpen={(scope, file) => void openView(scope, file)}
        onOpenFile={(scope, file, topic) => void openFileView(scope, file, topic)}
        onEdit={editTopic}
        onDelete={actions.remove}
      />
      {add.dialog}
      {importing.dialogs}
      {actions.dialogs}
    </div>
  );
}
