/**
 * Scoped `# Environment` model-identity update for lossless in-session switches (PRFC-0043).
 *
 * Inside an open Trace shard, the assembled system prompt snapshot (`AGENTS.md`, Vault, Skills,
 * Memory, Schedules, and `{{DATE}}`) stays frozen across lossless model switches. Only the
 * `- Provider:` and `- Model ID:` lines inside the harness-owned `# Environment` section move with
 * the active model, so the target model sees accurate runtime identity while switching A -> B -> A
 * deterministically restores Model A's exact byte-for-byte original system prompt — even when
 * developer-authored `AGENTS.md` content inside `[developer_instructions]` contains its own
 * `# Environment` heading.
 */

const DEVELOPER_INSTRUCTIONS_BLOCK =
  /\[developer_instructions\][\s\S]*?\[\/developer_instructions\]/g;
const ENVIRONMENT_HEADING_GLOBAL = /^#+ Environment[ \t]*$/gm;
const NEXT_SECTION_BOUNDARY = /^(?:#+ |\n*\[\/[a-z_]+\])/m;
const HAS_PROVIDER_LINE = /^- Provider:[ \t]*/m;
const HAS_MODEL_ID_LINE = /^- Model ID:[ \t]*/m;

interface Span {
  start: number;
  end: number;
}

function findDeveloperInstructionSpans(text: string): Span[] {
  const spans: Span[] = [];
  DEVELOPER_INSTRUCTIONS_BLOCK.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DEVELOPER_INSTRUCTIONS_BLOCK.exec(text)) !== null) {
    spans.push({ start: match.index, end: match.index + match[0].length });
  }
  return spans;
}

function insideAnySpan(offset: number, spans: readonly Span[]): boolean {
  return spans.some((s) => offset >= s.start && offset < s.end);
}

/**
 * Updates `- Provider: ...` and `- Model ID: ...` within the harness-owned `# Environment` section
 * of `systemPrompt`, ignoring any `# Environment` headings inside `[developer_instructions]` and
 * selecting the last matching runtime `# Environment` section. Returns `systemPrompt` unchanged
 * when no matching runtime `# Environment` section exists.
 */
export function updateSystemPromptModelIdentity(
  systemPrompt: string,
  model: { provider: string; modelId: string },
): string {
  const excluded = findDeveloperInstructionSpans(systemPrompt);
  ENVIRONMENT_HEADING_GLOBAL.lastIndex = 0;

  let chosenBodyStart = -1;
  let chosenBodyLength = 0;
  let match: RegExpExecArray | null;
  while ((match = ENVIRONMENT_HEADING_GLOBAL.exec(systemPrompt)) !== null) {
    if (insideAnySpan(match.index, excluded)) continue;
    const bodyStart = match.index + match[0].length;
    const tail = systemPrompt.slice(bodyStart);
    const nextBoundary = NEXT_SECTION_BOUNDARY.exec(tail.startsWith("\n") ? tail.slice(1) : tail);
    const bodyLength =
      nextBoundary === null ? tail.length : (tail.startsWith("\n") ? 1 : 0) + nextBoundary.index;
    const candidateBody = tail.slice(0, bodyLength);
    if (HAS_PROVIDER_LINE.test(candidateBody) || HAS_MODEL_ID_LINE.test(candidateBody)) {
      chosenBodyStart = bodyStart;
      chosenBodyLength = bodyLength;
    }
  }

  if (chosenBodyStart < 0) return systemPrompt;

  const envBody = systemPrompt.slice(chosenBodyStart, chosenBodyStart + chosenBodyLength);
  const afterEnv = systemPrompt.slice(chosenBodyStart + chosenBodyLength);
  const updatedEnv = envBody
    .replace(/^(- Provider:[ \t]*).*$/m, `$1${model.provider}`)
    .replace(/^(- Model ID:[ \t]*).*$/m, `$1${model.modelId}`);

  if (updatedEnv === envBody) return systemPrompt;
  return `${systemPrompt.slice(0, chosenBodyStart)}${updatedEnv}${afterEnv}`;
}
