/**
 * Import of a conversation (Settings › Storage & backup): a `.jsonl` Trace exported from another
 * install becomes a conversation of an Agent. One row: a file is chosen, then a dialog asks which
 * Project and Agent it goes to, and imports it.
 *
 * Both halves of the destination are asked for, the Project included. The endpoint is
 * per-Agent and a Trace file cannot name one: its `session_meta` carries an `agent_state`
 * path belonging to the machine that exported it. The Project is asked for rather than
 * inherited because Settings does not show which one is current, and an import that silently
 * landed in whichever Project the sidebar happened to have selected would be a hard mistake to
 * notice. It also means a Trace can be imported into a Project other than the open one, as long as
 * the viewer owns it: importing is the owner's, so the dialog lists owned Projects only, and a
 * viewer who owns none gets no row.
 *
 * Export is deliberately not here: a Trace is downloaded from the conversation it belongs to, in
 * the chat's Trace panel.
 */
import { useEffect, useId, useState } from "react";

import type { AgentSummary, ProjectSummary } from "@prismshadow/penguin-server/api";
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FileUpload,
  FileUploadTrigger,
  Spinner,
} from "@prismshadow/penguin-kit";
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
import { ChoiceSelect, SettingsCard, SettingsRow } from "./settings-kit";
import { FileTextIcon } from "kubai-icons-react/line";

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
  const { projects } = useProject();
  const labelId = useId();
  /** The file chosen, whose destination is being asked for; it stays while the dialog closes. */
  const [file, setFile] = useState<File | null>(null);
  const [open, setOpen] = useState(false);

  // Nowhere the viewer may import into: no row, rather than an import that the server would refuse.
  if (!projects.some((p) => p.role === "owner")) return null;

  return (
    <SettingsCard>
      <SettingsRow
        anchor="import-trace"
        icon={FileTextIcon}
        label={S.settings.importTrace}
        labelId={labelId}
        description={S.settings.importTraceInfo}
      >
        <FileUpload
          accept=".jsonl"
          maxSize={MAX_TRACE_BYTES}
          value={NO_FILES}
          onValueChange={(files) => {
            if (files[0] === undefined) return;
            setFile(files[0]);
            setOpen(true);
          }}
          onFileReject={(_file, reason) =>
            toastError(reason === "size" ? S.settings.importTraceTooLarge : S.common.unknownError)
          }
        >
          <FileUploadTrigger
            render={<Button size="sm" variant="outline" aria-describedby={labelId} />}
          >
            <UploadIcon />
            {S.settings.importTracePick}
          </FileUploadTrigger>
        </FileUpload>
      </SettingsRow>
      {file !== null && <ImportDialog file={file} open={open} onClose={() => setOpen(false)} />}
    </SettingsCard>
  );
}

/** Which Project and Agent the chosen file goes to, then the import. */
function ImportDialog({ file, open, onClose }: { file: File; open: boolean; onClose: () => void }) {
  const { projects, currentProject } = useProject();
  const sessions = useSessionsIfAny();
  /** Explicit picks; "" means "not chosen yet", which resolves to the defaults below. */
  const [pickedProject, setPickedProject] = useState("");
  const [pickedAgent, setPickedAgent] = useState("");
  /** The Agents of the Project they were read for; null until they are. */
  const [agents, setAgents] = useState<{ of: string; list: readonly AgentSummary[] } | null>(null);
  const [importing, setImporting] = useState(false);
  const id = useId();

  /** Destination Project, derived like the Agent below: only owned Projects are offered at all. */
  const { projects: ownedProjects, projectId } = traceImportTargets(
    projects,
    currentProject?.projectId ?? null,
    pickedProject,
  );
  const list = agents?.of === projectId ? agents.list : null;
  /**
   * Destination Agent, derived rather than stored: a pick that the selected Project has no
   * Agent for falls back on its own, so switching Project cannot leave a stale id behind.
   */
  const agentId = list?.some((a) => a.agentId === pickedAgent)
    ? pickedAgent
    : ((list?.find((a) => a.agentId === "default_agent") ?? list?.[0])?.agentId ?? "");

  // The Agent list of whichever Project is selected: the Project context only holds the open
  // Project's, and this dialog can target any of them.
  useEffect(() => {
    if (projectId === "") return;
    let cancelled = false;
    void api
      .listAgents(projectId, null)
      .then((res) => {
        // The system Agent holds no conversation to import into.
        if (!cancelled) setAgents({ of: projectId, list: res.agents.filter(isConversationAgent) });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setAgents({ of: projectId, list: [] });
        toastApiError(e);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const runImport = async () => {
    if (projectId === "" || agentId === "") return;
    setImporting(true);
    try {
      await api.importAgentTrace(projectId, agentId, { dataBase64: await base64Of(file) });
      const project = ownedProjects.find((p) => p.projectId === projectId);
      const target = `${project ? projectDisplayName(project) : projectId} › ${
        list?.find((a) => a.agentId === agentId)?.name ?? agentId
      }`;
      // Only the open Project's conversation list is on screen; refresh it so the imported
      // Session is there, and let the toast name the destination either way.
      if (projectId === currentProject?.projectId) await sessions?.reload();
      toastSuccess(S.settings.importTraceDone(target));
      onClose();
    } catch (e: unknown) {
      // Transient action failure → toast (the app's one notification rule); the dialog stays, so
      // another Agent or another try is one press away.
      toastApiError(e);
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !importing && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{S.settings.importTraceTo}</DialogTitle>
          <DialogDescription className="wrap-anywhere">{file.name}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${id}-project`}>{S.settings.importTraceProject}</FieldLabel>
              <ChoiceSelect
                id={`${id}-project`}
                aria-label={S.settings.importTraceProject}
                className="w-full"
                value={projectId}
                disabled={importing}
                options={ownedProjects.map((p) => ({
                  value: p.projectId,
                  label: projectDisplayName(p),
                }))}
                onChange={(next) => {
                  setPickedProject(next);
                  // The new Project decides the Agent; `agentId` falls back until a pick lands in it.
                  setPickedAgent("");
                }}
              />
              <FieldDescription>{S.settings.importTraceProjectHint}</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-agent`}>{S.settings.importTraceAgent}</FieldLabel>
              <ChoiceSelect
                id={`${id}-agent`}
                aria-label={S.settings.importTraceAgent}
                className="w-full"
                value={agentId}
                disabled={importing || agentId === ""}
                options={(list ?? []).map((a) => ({
                  value: a.agentId,
                  label: agentDisplayName(a),
                }))}
                onChange={setPickedAgent}
              />
              {list?.length === 0 && (
                <FieldDescription>{S.settings.importTraceNoAgent}</FieldDescription>
              )}
            </Field>
          </FieldGroup>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" disabled={importing} onClick={onClose}>
            {S.common.cancel}
          </Button>
          <Button disabled={importing || agentId === ""} onClick={() => void runImport()}>
            {importing && <Spinner data-icon="inline-start" />}
            {importing ? S.settings.importTraceRunning : S.settings.importTraceRun}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A file's bytes in base64, as the import route takes them. */
function base64Of(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string;
      resolve(url.slice(url.indexOf(",") + 1)); // strip the data:...;base64, prefix
    };
    reader.onerror = () => reject(reader.error ?? new Error(S.common.unknownError));
    reader.readAsDataURL(file);
  });
}
