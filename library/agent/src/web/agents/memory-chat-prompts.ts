/**
 * The drafts that ask an Agent to edit or add a memory. They only name the target: how to save one
 * is in the Agent's memory prompt already.
 */
import { S } from "@prismshadow/penguin-web/internal";

export function buildMemoryEditPrompt(title: string, requirement = "", fileName?: string): string {
  const target = fileName && fileName !== title ? `${title} (${fileName})` : title;
  const base = `${S.memory.editPromptLead(target)}\n${S.memory.editPromptTail}`;
  const trimmed = requirement.trim();
  return trimmed.length > 0 ? `${base}${trimmed}` : base;
}

/** A text, a path or a link: the Agent reads sources itself. */
export function buildMemoryAddPrompt(kind: "user" | "workspace", content: string): string {
  return `${S.memory.addPromptLead[kind]}\n${content.trim()}`;
}
