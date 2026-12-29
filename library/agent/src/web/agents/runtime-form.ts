/**
 * The Runtime part's form as pure functions. The numbers are typed as text; a box that holds no
 * number keeps its text as its value, so it is dirty and invalid rather than "no change". The
 * server can't drop a stored override, so blanking a saved box is an error, not a way back to the
 * default.
 */
import type {
  AgentCompactionConfigDto,
  AgentConfigDto,
  AgentConfigUpdateRequest,
  AgentModelConfigDto,
} from "@prismshadow/penguin-library-agent/types";

/** The six number boxes, in the order the tab shows them. */
export const RUNTIME_NUMBER_FIELDS = [
  "maxTurns",
  "maxTokens",
  "timeoutMs",
  "maxContextLength",
  "maxSessionTurns",
  "maxRounds",
] as const;

export type RuntimeNumberField = (typeof RUNTIME_NUMBER_FIELDS)[number];

/** The Runtime part's draft: the numbers as typed, the two menus' picks ("" = not set), the three texts. */
export type RuntimeDraft = Record<RuntimeNumberField, string> & {
  thinkingLevel: string;
  mode: string;
  prompt: string;
  reminder: string;
  handoffNote: string;
};

/** Why a number box cannot be saved: outside the numbers its field accepts, or a saved value left blank. */
export type RuntimeNumberError = "invalid" | "cannotClear";

/** Whether a box may hold `value`: the tool rounds take 0 and up, every other box > 0 or -1. */
const accepts = (field: RuntimeNumberField, value: number): boolean =>
  Number.isInteger(value) && (field === "maxRounds" ? value >= 0 : value > 0 || value === -1);

const text = (n: number | undefined): string => (n === undefined ? "" : String(n));

/** The draft a loaded config opens with. */
export function runtimeDraftOf(config: AgentConfigDto): RuntimeDraft {
  return {
    maxTurns: text(config.maxTurns),
    maxTokens: text(config.model?.maxTokens),
    timeoutMs: text(config.model?.timeoutMs),
    maxContextLength: text(config.compaction?.maxContextLength),
    maxSessionTurns: text(config.compaction?.maxSessionTurns),
    maxRounds: text(config.compaction?.maxRounds),
    thinkingLevel: config.model?.thinkingLevel ?? "",
    mode: config.compaction?.mode ?? "",
    prompt: config.compaction?.prompt ?? "",
    reminder: config.compaction?.reminder ?? "",
    handoffNote: config.compaction?.handoffNote ?? "",
  };
}

/** A number box as Save would read it: the number, undefined when blank, else the text itself. */
export function runtimeNumberOf(value: string): number | string | undefined {
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : trimmed;
}

/** What a Save would send, for the dirty comparison: typing the stored number back is clean. */
export function normalizeRuntime(draft: RuntimeDraft): unknown {
  const numbers = Object.fromEntries(
    RUNTIME_NUMBER_FIELDS.map((field) => [field, runtimeNumberOf(draft[field])]),
  );
  return {
    ...numbers,
    thinkingLevel: draft.thinkingLevel,
    mode: draft.mode,
    prompt: draft.prompt,
    reminder: draft.reminder,
    handoffNote: draft.handoffNote,
  };
}

const changed = (draft: RuntimeDraft, baseline: RuntimeDraft, field: RuntimeNumberField) =>
  runtimeNumberOf(draft[field]) !== runtimeNumberOf(baseline[field]);

/**
 * Only boxes that differ from the baseline are judged: a stored value the server once took cannot
 * block an edit elsewhere.
 */
export function runtimeErrors(
  draft: RuntimeDraft,
  baseline: RuntimeDraft,
): Partial<Record<RuntimeNumberField, RuntimeNumberError>> | null {
  const errors: Partial<Record<RuntimeNumberField, RuntimeNumberError>> = {};
  for (const field of RUNTIME_NUMBER_FIELDS) {
    if (!changed(draft, baseline, field)) continue;
    const value = runtimeNumberOf(draft[field]);
    if (value === undefined) errors[field] = "cannotClear";
    else if (typeof value !== "number" || !accepts(field, value)) errors[field] = "invalid";
  }
  return Object.keys(errors).length > 0 ? errors : null;
}

/** Only the keys that differ from the baseline. A box that holds no number is left out. */
export function runtimeUpdateOf(
  draft: RuntimeDraft,
  baseline: RuntimeDraft,
): NonNullable<AgentConfigUpdateRequest["config"]> {
  const number = (field: RuntimeNumberField): number | undefined => {
    if (!changed(draft, baseline, field)) return undefined;
    const value = runtimeNumberOf(draft[field]);
    return typeof value === "number" ? value : undefined;
  };
  const config: NonNullable<AgentConfigUpdateRequest["config"]> = {};
  const maxTurns = number("maxTurns");
  if (maxTurns !== undefined) config.maxTurns = maxTurns;

  const model: AgentModelConfigDto = {};
  const maxTokens = number("maxTokens");
  if (maxTokens !== undefined) model.maxTokens = maxTokens;
  if (draft.thinkingLevel !== "" && draft.thinkingLevel !== baseline.thinkingLevel) {
    model.thinkingLevel = draft.thinkingLevel as AgentModelConfigDto["thinkingLevel"];
  }
  const timeoutMs = number("timeoutMs");
  if (timeoutMs !== undefined) model.timeoutMs = timeoutMs;
  if (Object.keys(model).length > 0) config.model = model;

  const compaction: AgentCompactionConfigDto = {};
  const maxContextLength = number("maxContextLength");
  if (maxContextLength !== undefined) compaction.maxContextLength = maxContextLength;
  const maxSessionTurns = number("maxSessionTurns");
  if (maxSessionTurns !== undefined) compaction.maxSessionTurns = maxSessionTurns;
  if (draft.mode !== "" && draft.mode !== baseline.mode) {
    compaction.mode = draft.mode as AgentCompactionConfigDto["mode"];
  }
  if (draft.prompt !== baseline.prompt) compaction.prompt = draft.prompt;
  const maxRounds = number("maxRounds");
  if (maxRounds !== undefined) compaction.maxRounds = maxRounds;
  if (draft.reminder !== baseline.reminder) compaction.reminder = draft.reminder;
  if (draft.handoffNote !== baseline.handoffNote) compaction.handoffNote = draft.handoffNote;
  if (Object.keys(compaction).length > 0) config.compaction = compaction;
  return config;
}

/** What the per-round reminder may hold; the harness fills them each round. */
export const REMINDER_PLACEHOLDERS = [
  "{{ROUNDS_USED}}",
  "{{ROUNDS_LEFT}}",
  "{{SCRATCHPAD_DIR}}",
] as const;

/** What the hand-off note may hold; the harness fills them from the Trace file. */
export const HANDOFF_NOTE_PLACEHOLDERS = [
  "{{ERROR}}",
  "{{USER_MESSAGES}}",
  "{{LAST_TURN}}",
  "{{TRACE_PATH}}",
  "{{SCRATCHPAD_DIR}}",
] as const;
