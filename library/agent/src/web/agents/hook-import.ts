/**
 * The prompt of the hook import by chat: what to import, then what the Agent can't guess: the
 * review, the package's format, the scripts' contract and where to install it.
 */
import { S } from "@prismshadow/penguin-web/internal";
import { composeAiPrompt } from "@prismshadow/penguin-web/internal-hub";
import { classifyImportSource } from "./skill-import-source";

/** A link, repository or path is something to fetch; anything else is taken as written. */
export function hookImportLead(input: string): string {
  const source = input.trim();
  const kind = classifyImportSource(source);
  if (kind === "webUrl" || kind === "repoUrl" || kind === "localPath") {
    return S.hooks.importPromptLead(source);
  }
  return source;
}

/** The fixed tail for installing into `agentId` of `projectId` (shown in the dialog's prompt preview). */
export function hookImportTail(projectId: string, agentId: string): string {
  return S.hooks.importPromptTail(projectId, agentId);
}

/** The whole prompt that is sent: the lead, then the tail after one blank line. */
export function buildHookImportPrompt(input: string, projectId: string, agentId: string): string {
  return composeAiPrompt(hookImportLead(input), hookImportTail(projectId, agentId));
}
