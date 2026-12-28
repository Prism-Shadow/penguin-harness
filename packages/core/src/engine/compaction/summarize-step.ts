/**
 * Prompt preparation, `[analysis]`-aware summary extraction, and `overflow_trim_head` slicing
 * helpers for Stage 2 (`summarize`).
 */
import { extractSummary, summaryInTags } from "@prismshadow/amsp/markers";
import { userText } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { assembleHistoryAndCarryOver, cloneCanonicalTurn } from "./canonical-turns.js";
import { approximateCanonicalTurnTokens } from "./mask-observations.js";
import { projectTurnsForModel } from "./wire-projection.js";
import type { CanonicalTurn } from "./types.js";

const DIRECT_ZERO_ROUNDS_INSTRUCTION =
  "Do not call any tools on this compaction request: reply directly with your [summary]...[/summary] block in this single response.";

function describeTurnStart(turn: CanonicalTurn): string {
  for (const m of turn.userInputs) {
    const p = m.payload as { type?: string; text?: string };
    if (p.type === "text" && typeof p.text === "string" && p.text.trim() !== "") {
      const oneLine = p.text.trim().replace(/\s+/g, " ");
      return oneLine.length > 80 ? `"${oneLine.slice(0, 77)}..."` : `"${oneLine}"`;
    }
  }
  for (const m of turn.assistant) {
    const p = m.payload as { type?: string; text?: string; name?: string };
    if (p.type === "tool_call" && typeof p.name === "string") {
      return `tool call ${p.name}`;
    }
    if (p.type === "text" && typeof p.text === "string" && p.text.trim() !== "") {
      const oneLine = p.text.trim().replace(/\s+/g, " ");
      return oneLine.length > 80 ? `"${oneLine.slice(0, 77)}..."` : `"${oneLine}"`;
    }
  }
  return `turn ${turn.ordinal + 1}`;
}

/**
 * Builds the effective compaction prompt for `summarize`, appending any `retained_tail` boundary
 * note, the `max_rounds === 0` direct-summary instruction, and user-supplied `focus` once.
 */
export function buildSummarizePromptText(opts: {
  prompt: string;
  evictedCount: number;
  retainedTail: readonly CanonicalTurn[];
  focus?: string;
  appendZeroRoundsInstruction?: boolean;
}): string {
  const parts: string[] = [opts.prompt];

  if (opts.retainedTail.length > 0) {
    const firstRetained = opts.retainedTail[0]!;
    parts.push(
      `Boundary note: Turns starting at turn ${opts.evictedCount + 1} (${describeTurnStart(firstRetained)}) are already retained verbatim in the next context window. Summarize only the earlier evicted conversation above without repeating the retained tail.`,
    );
  }

  if (opts.appendZeroRoundsInstruction) {
    parts.push(DIRECT_ZERO_ROUNDS_INSTRUCTION);
  }

  if (opts.focus !== undefined && opts.focus.trim() !== "") {
    parts.push(`Compaction focus (user-supplied): ${opts.focus.trim()}`);
  }

  return parts.join("\n\n");
}

/**
 * Extracts a committed compaction reply's summary, applying `stripAnalysis` when configured and
 * rejecting empty strings as `null` (`malformed`).
 */
export function extractSummarizeStepOutput(
  text: string,
  calledTools: boolean,
  stripAnalysis: boolean,
): string | null {
  const opts = stripAnalysis ? { stripAnalysis: true } : undefined;
  if (calledTools) {
    const tagged = summaryInTags(text, opts);
    if (!tagged?.closed || tagged.text === "") return null;
  }
  const extracted = extractSummary(text, opts);
  return extracted !== "" ? extracted : null;
}

/**
 * Seeds an isolated compaction client (`summarize.model` or `overflow_trim_head`) from
 * `priorOpeningSemanticBody` + `evictedTurns`, returning `{ seededHistory, firstTurnPrefix }`.
 */
export function buildIsolatedSummarizeSeed(opts: {
  priorOpeningSemanticBody: string;
  evictedTurns: readonly CanonicalTurn[];
  residualRecords: readonly AmspRecord[];
  targetModel: { provider: string; modelId: string };
  targetVision?: boolean;
  trimmedTurnsCount?: number;
}): { seededHistory: AmspRecord[]; firstTurnPrefix: AmspRecord[] } {
  const trimHeader =
    opts.trimmedTurnsCount !== undefined && opts.trimmedTurnsCount > 0
      ? `[${opts.trimmedTurnsCount} earliest turn${opts.trimmedTurnsCount === 1 ? "" : "s"} trimmed to fit context window]`
      : "";

  const semanticRecord =
    opts.priorOpeningSemanticBody.trim() !== ""
      ? userText(opts.priorOpeningSemanticBody.trim(), "harness")
      : null;

  // The turns go as another model's even to the one that wrote them: this request has a system
  // prompt, a tool list and a start of its own, and a provider that binds its thinking to what
  // came before it refuses the thinking behind such a change (Claude: "preserved thinking").
  const turnsOfNoModel = opts.evictedTurns.map(({ model: _model, ...turn }) => turn);
  const projected = projectTurnsForModel(turnsOfNoModel, opts.residualRecords, {
    targetModel: opts.targetModel,
    ...(opts.targetVision !== undefined ? { targetVision: opts.targetVision } : {}),
  });

  if (projected.turns.length === 0) {
    const firstTurnPrefix: AmspRecord[] = [];
    if (trimHeader !== "") {
      firstTurnPrefix.push(userText(trimHeader, "harness"));
    }
    if (semanticRecord !== null) {
      firstTurnPrefix.push(semanticRecord);
    }
    firstTurnPrefix.push(...projected.pendingRecords);
    return { seededHistory: [], firstTurnPrefix };
  }

  const turns = projected.turns.map(cloneCanonicalTurn);
  const leadingItems: AmspRecord[] = [];
  if (trimHeader !== "") {
    leadingItems.push(userText(trimHeader, "harness"));
  }
  if (semanticRecord !== null) {
    leadingItems.push(semanticRecord);
  } else if (leadingItems.length === 0 && turns[0]!.userInputs.length === 0) {
    leadingItems.push(userText("[Earlier context]", "harness"));
  }

  if (leadingItems.length > 0) {
    turns[0]!.userInputs = [...leadingItems, ...turns[0]!.userInputs];
  }

  const { history, carryOver } = assembleHistoryAndCarryOver({
    priorOpening: null,
    localTurns: turns,
    pendingUserInputs: projected.pendingRecords,
  });

  return { seededHistory: history, firstTurnPrefix: carryOver };
}

/**
 * Drops whole canonical turns from the oldest head of `turns` totaling at least `20%` of remaining
 * turn tokens (and at least 1 turn when `turns` is non-empty).
 */
export function trimOldestTwentyPercentTurns(turns: readonly CanonicalTurn[]): {
  remaining: CanonicalTurn[];
  droppedCount: number;
} {
  if (turns.length === 0) return { remaining: [], droppedCount: 0 };
  const totalTokens = turns.reduce((sum, t) => sum + approximateCanonicalTurnTokens(t), 0);
  const targetDropTokens = Math.max(1, Math.ceil(totalTokens * 0.2));

  let droppedTokens = 0;
  let cut = 0;
  while (cut < turns.length && (cut === 0 || droppedTokens < targetDropTokens)) {
    droppedTokens += approximateCanonicalTurnTokens(turns[cut]!);
    cut += 1;
  }
  return {
    remaining: turns.slice(cut).map(cloneCanonicalTurn),
    droppedCount: cut,
  };
}
