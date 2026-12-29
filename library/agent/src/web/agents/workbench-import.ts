/**
 * The prompt of the workbench import by chat: what to import, then what the Agent can't guess. It
 * reads every file first and stops at anything suspect, since a workbench's page runs inside the
 * app and its handlers on the server.
 */
import { S } from "@prismshadow/penguin-web/internal";
import { composeAiPrompt } from "@prismshadow/penguin-web/internal-hub";
import { classifyImportSource } from "./skill-import-source";

/** Lead sentence for one source: one per source kind, each embedding the trimmed source. */
export function workbenchImportLead(input: string): string {
  const source = input.trim();
  return S.workbenches.importPromptLead[classifyImportSource(source)](source);
}

/** The fixed tail for installing into `agentId` of `projectId` (shown in the dialog's prompt preview). */
export function workbenchImportTail(projectId: string, agentId: string): string {
  return S.workbenches.importPromptTail(projectId, agentId);
}

/** The whole prompt that is sent: the lead, then the tail after one blank line. */
export function buildWorkbenchImportPrompt(
  input: string,
  projectId: string,
  agentId: string,
): string {
  return composeAiPrompt(workbenchImportLead(input), workbenchImportTail(projectId, agentId));
}
