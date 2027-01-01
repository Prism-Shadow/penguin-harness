import type { WorkbenchInfo } from "@prismshadow/penguin-library-workbench";
import { api, S } from "@prismshadow/penguin-web/internal";
import { ChatOrZipImportDialog } from "./chat-or-zip-import-dialog";
import { buildWorkbenchImportPrompt } from "./workbench-import";

/**
 * The "Import workbench" dialog: the shared chat-or-zip import, whose chat prompt leads with a
 * sentence for the kind of source and ends with the review, layout and install steps
 * (workbench-import.ts), and whose zip goes to the workbench archive endpoint. A 409
 * `workbench_exists` asks before overwriting, for the id the answer's `details.workbenchId`
 * names (the picked file's stem covers an answer without it).
 */
export function WorkbenchImportDialog({
  title = S.workbenches.importTitle,
  projectId,
  agentId,
  machineId,
  onClose,
  onImported,
}: {
  title?: string;
  projectId: string;
  agentId: string;
  machineId: string | null;
  onClose: () => void;
  /** A zip landed, as its load left the workbench: the sub-page closes the dialog and reads the lists again. */
  onImported: (workbench: WorkbenchInfo) => void;
}) {
  return (
    <ChatOrZipImportDialog
      title={title}
      strings={S.workbenches}
      buildPrompt={(source) => buildWorkbenchImportPrompt(source, projectId, agentId)}
      agentId={agentId}
      accept=".zip"
      upload={async (body) =>
        (await api.installWorkbenchArchive(projectId, agentId, body, machineId)).workbench
      }
      conflictCode="workbench_exists"
      conflictName={(err) => err.details?.workbenchId}
      onClose={onClose}
      onImported={onImported}
    />
  );
}
