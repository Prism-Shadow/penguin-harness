/**
 * What kind of source was pasted into the Skill import: it only picks the prompt's first sentence,
 * so a miss still gives a safe, workable instruction. The part that asks to review before
 * installing is always added.
 */
import { S } from "@prismshadow/penguin-web/internal";

/** How the pasted source should be approached by the agent (one lead sentence per kind in S.skills.importPromptLead). */
export type ImportSourceKind = "webUrl" | "repoUrl" | "localPath" | "command" | "reference";

/** Hosts whose URLs point at a repository or a directory within one (clone / fetch and locate SKILL.md dirs). */
const REPO_HOSTS = /^(www\.)?(github|gitlab|gitee|bitbucket)\.(com|org)$/i;

export function classifyImportSource(input: string): ImportSourceKind {
  const s = input.trim();
  if (/^git@[\w.-]+:/.test(s) || /\.git$/i.test(s)) return "repoUrl";
  if (/^https?:\/\//i.test(s)) {
    try {
      if (REPO_HOSTS.test(new URL(s).hostname)) return "repoUrl";
    } catch {
      // Malformed URL-ish input: keep the generic web page treatment.
    }
    return "webUrl";
  }
  if (/^(\/|~\/|\.{1,2}\/|[A-Za-z]:[\\/]|\\\\)/.test(s)) return "localPath";
  if (/^[A-Za-z@][\w@./-]*\s+\S/.test(s)) return "command";
  return "reference";
}

export function buildImportPrompt(input: string): string {
  return `${S.skills.importPromptLead[classifyImportSource(input)](input)}\n${S.skills.importPromptTail}`;
}
