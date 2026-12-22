/**
 * Trace import (Settings › Conversations & storage): a `.jsonl` Trace exported from another
 * install becomes a conversation of the chosen Agent. One card: the destination's Project and
 * Agent as two rows, then the file pick that runs the import.
 *
 * Both halves of the destination are picked here, Project included. The endpoint is
 * per-Agent and a Trace file cannot name one: its `session_meta` carries an `agent_state`
 * path belonging to the machine that exported it. The Project is asked for rather than
 * inherited because this dialog does not show which one is current — every other row in it
 * belongs to the account or the server — and an import that silently landed in whichever
 * Project the sidebar happened to have selected would be a hard mistake to notice. It also
 * means a Trace can be imported into a Project other than the open one, as long as the viewer
 * owns it: importing is the owner's, so the picker lists owned Projects only, and a viewer who
 * owns none gets no row.
 *
 * The row sits beside the CLI-sessions filter because both decide what the conversation
 * list holds. Export is deliberately not here: a Trace is downloaded from the conversation
 * it belongs to, in the chat's Trace panel.
 */
import { useEffect, useId, useState } from "react";

import type { AgentSummary, ProjectSummary } from "@prismshadow/penguin-server/api";
import { Button, FileUpload, FileUploadTrigger, Spinner } from "@prismshadow/penguin-kit";
import { UploadIcon } from "lucide-react";
import { toastError, toastSuccess } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  isConversationAgent,
  agentDisplayName,
  projectDisplayName,
  useProject,
  useSessionsIfAny,
  toastApiError,
} from "@prismshadow/penguin-web/internal";
import { SettingsCard, SettingsRow, SettingsSelectRow } from "./settings-kit";
import { BotIcon, FileTextIcon, FolderIcon } from "kubai-icons-react/line";

/** Client-side pre-check before reading the picked file (the same cap as the server's import route). */
const MAX_TRACE_BYTES = 14 * 1024 * 1024;
/** The picker's held files: always none, so the next pick (the same file included) reads again. */
const NO_FILES: File[] = [];

/**
 * The Projects the row offers, and the one it is on. The import route answers anyone but the
 * Project's owner with 403, so a Project the viewer is only a member of is left out rather than
 * offered for an import that can only fail. The pick stands while it is still one of them;
 * otherwise the open Project, when the viewer owns it, and then the first Project they own. With
 * none owned, `projects` is empty and `projectId` is "".
 */
export function traceImportTargets(
  projects: readonly ProjectSummary[],
  currentProjectId: string | null,
  picked: string,
): { projects: ProjectSummary[]; projectId: string } {
  const owned = projects.filter((p) => p.role === "owner");
  const isOwned = (id: string | null): id is string =>
    id !== null && owned.some((p) => p.projectId === id);
  const projectId = isOwned(picked)
    ? picked
    : isOwned(currentProjectId)
      ? currentProjectId
      : (owned[0]?.projectId ?? "");
  return { projects: owned, projectId };
}

export function TraceImportCard() {
  const { projects, currentProject } = useProject();
  const sessions = useSessionsIfAny();
  /** Explicit picks; "" means "not chosen yet", which resolves to the defaults below. */
  const [pickedProject, setPickedProject] = useState("");
  const [pickedAgent, setPickedAgent] = useState("");
  const [agents, setAgents] = useState<readonly AgentSummary[]>([]);
  const [importing, setImporting] = useState(false);
  const labelId = useId();

  /** Destination Project, derived like the Agent below: only owned Projects are offered at all. */
  const { projects: ownedProjects, projectId } = traceImportTargets(
    projects,
    currentProject?.projectId ?? null,
    pickedProject,
  );
  /**
   * Destination Agent, derived rather than stored: a pick that the selected Project has no
   * Agent for falls back on its own, so switching Project cannot leave a stale id behind.
   */
  const agentId = agents.some((a) => a.agentId === pickedAgent)
    ? pickedAgent
    : ((agents.find((a) => a.agentId === "default_agent") ?? agents[0])?.agentId ?? "");

  // The Agent list of whichever Project is selected — the Project context only holds the
  // open Project's, and this row can target any of them.
  useEffect(() => {
    if (projectId === "") return;
    let cancelled = false;
    void api
      .listAgents(projectId, null)
      .then((res) => {
        // The system Agent holds no conversation to import into.
        if (!cancelled) setAgents(res.agents.filter(isConversationAgent));
      })
      .catch(() => {
        // Unreachable list: the row disables itself rather than offering an empty picker.
        if (!cancelled) setAgents([]);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const busy = importing || agentId === "";

  const runImport = async (dataBase64: string) => {
    if (projectId === "" || agentId === "") return;
    setImporting(true);
    try {
      await api.importAgentTrace(projectId, agentId, { dataBase64 });
      const project = ownedProjects.find((p) => p.projectId === projectId);
      const target = `${project ? projectDisplayName(project) : projectId} · ${
        agents.find((a) => a.agentId === agentId)?.name ?? agentId
      }`;
      // Only the open Project's conversation list is on screen behind the dialog; refresh it
      // so the imported Session is there, and let the toast name the destination either way.
      if (projectId === currentProject?.projectId) await sessions?.reload();
      toastSuccess(S.settings.importTraceDone(target));
    } catch (e: unknown) {
      // Transient action failure → toast (the app's one notification rule).
      toastApiError(e);
    } finally {
      setImporting(false);
    }
  };

  /** The picked file, read and sent. The picker has already refused one over the size cap. */
  const readPicked = (file: File | undefined) => {
    if (!file || agentId === "") return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string;
      void runImport(url.slice(url.indexOf(",") + 1)); // strip the data:...;base64, prefix
    };
    reader.onerror = () => toastError(S.common.unknownError);
    reader.readAsDataURL(file);
  };

  // Nowhere the viewer may import into: no row, rather than pickers for an import that the
  // server would refuse.
  if (ownedProjects.length === 0) return null;

  return (
    <SettingsCard
      anchor="import-trace"
      title={S.settings.importTrace}
      description={S.settings.importTraceInfo}
    >
      <SettingsSelectRow
        icon={FolderIcon}
        label={S.settings.importTraceProject}
        description={S.settingsPage.hints.traceProject}
        value={projectId}
        disabled={importing}
        options={ownedProjects.map((p) => ({ value: p.projectId, label: projectDisplayName(p) }))}
        onChange={(next) => {
          setPickedProject(next);
          // The new Project decides the Agent; `agentId` falls back until a pick lands in it.
          setPickedAgent("");
        }}
      />
      <SettingsSelectRow
        icon={BotIcon}
        label={S.settings.importTraceAgent}
        description={S.settingsPage.hints.traceAgent}
        value={agentId}
        disabled={busy}
        options={agents.map((a) => ({ value: a.agentId, label: agentDisplayName(a) }))}
        onChange={setPickedAgent}
      />
      {/* The file pick doubles as the confirm action: each pick is imported at once. */}
      <SettingsRow
        icon={FileTextIcon}
        label={S.settingsPage.traceFile}
        labelId={labelId}
        description={S.settingsPage.hints.traceFile}
      >
        <FileUpload
          accept=".jsonl"
          maxSize={MAX_TRACE_BYTES}
          disabled={busy}
          value={NO_FILES}
          onValueChange={(files) => readPicked(files[0])}
          onFileReject={(_file, reason) =>
            toastError(reason === "size" ? S.settings.importTraceTooLarge : S.common.unknownError)
          }
        >
          <FileUploadTrigger
            render={<Button size="sm" variant="outline" aria-labelledby={labelId} />}
          >
            {importing ? <Spinner /> : <UploadIcon />}
            {importing ? S.settings.importTraceRunning : S.settings.importTracePick}
          </FileUploadTrigger>
        </FileUpload>
      </SettingsRow>
    </SettingsCard>
  );
}
