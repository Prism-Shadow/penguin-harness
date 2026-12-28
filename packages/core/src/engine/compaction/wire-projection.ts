/**
 * Cross-model wire projection for canonical turns and pending inputs.
 *
 * When turns produced on one `(provider, modelId)` are seeded onto a different model (an
 * out-of-band `summarize_model`, or turns a context held over a model switch), provider-opaque
 * `fidelity` and foreign `thinking` / `inline_thinking` blocks are stripped so the target provider
 * never rejects foreign signatures, `tool_call_id`s are normalized collision-free across `tool_call` and
 * `tool_call_output` pairs, and image items are replaced with text notes when the target model
 * does not accept images. A model that binds its thinking to what stood before it gets none of the
 * thinking of turns that go behind another start, not even its own (`withoutThinking`).
 */
import { assistantText, userText } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { isToolOutput } from "../payloads.js";
import type { CanonicalTurn } from "./types.js";

const SAFE_TOOL_CALL_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TEXT_ONLY_IMAGE_NOTE = "[image omitted: target model does not accept images]";

function sameModel(
  a: { provider: string; modelId: string } | undefined,
  b: { provider: string; modelId: string } | undefined,
): boolean {
  if (!b) return true;
  if (!a) return false;
  return a.provider === b.provider && a.modelId === b.modelId;
}

/** What an assistant message says when all it held is left out: a message can't be empty. */
const LEFT_OUT_MESSAGE = "(assistant response)";

/**
 * Leaves the thinking out of the first `end` records and keeps everything else. For a model that
 * binds its thinking to what stood before it (`LLMInterface.thinkingBoundToPrefix`), wherever
 * that is changed: behind a new opening, pruned outputs, another system prompt or toolset. An
 * assistant message that was thinking alone keeps its place with a line of text.
 */
export function withoutThinking(
  records: readonly AmspRecord[],
  end: number = records.length,
): AmspRecord[] {
  const out: AmspRecord[] = [];
  let onlyThinking: AmspRecord | null = null;
  const closeMessage = (): void => {
    if (onlyThinking === null) return;
    const line = assistantText(LEFT_OUT_MESSAGE);
    line.timestamp = onlyThinking.timestamp;
    out.push(line);
    onlyThinking = null;
  };
  let saysSomething = false;
  records.forEach((record, i) => {
    const p = record.payload as { type?: string; role?: string; text?: string };
    if (p.role !== "assistant") {
      closeMessage();
      saysSomething = false;
      out.push(record);
      return;
    }
    if (i < end && (p.type === "thinking" || p.type === "inline_thinking")) {
      if (!saysSomething) onlyThinking ??= record;
      return;
    }
    // An empty text is no content of its own.
    if (p.type !== "text" || (p.text ?? "") !== "") {
      saysSomething = true;
      onlyThinking = null;
    }
    out.push(record);
  });
  closeMessage();
  return out;
}

/** A request's input for a model that takes no images: a note stands in for each user image. */
export function withoutUserImages(records: readonly AmspRecord[]): AmspRecord[] {
  return records.map((record) =>
    isToolOutput(record)
      ? record
      : projectTurnsForModel([], [record], { targetVision: false }).pendingRecords[0]!,
  );
}

export interface WireProjectionOptions {
  targetModel?: { provider: string; modelId: string };
  /** When `false`, images on user inputs and tool outputs are replaced with text notes. */
  targetVision?: boolean;
  /**
   * The target binds its thinking to what stood before it (`LLMInterface.thinkingBoundToPrefix`),
   * and the turns go behind another start than the one they were produced behind: their thinking
   * stays out, the target's own too.
   */
  leaveOutThinking?: boolean;
}

/**
 * Projects canonical turns and pending carry-over records in one pass so `tool_call_id` rewrites
 * stay collision-free and consistent across turns and trailing `tool_call_output`s.
 */
export function projectTurnsForModel(
  turns: readonly CanonicalTurn[],
  pendingRecords: readonly AmspRecord[],
  opts: WireProjectionOptions = {},
): { turns: CanonicalTurn[]; pendingRecords: AmspRecord[] } {
  const usedIds = new Set<string>();
  let lastTurnIdMap = new Map<string, string>();
  let nextSeq = 1;

  const allocateToolCallId = (
    rawId: string,
    forceSafe: boolean,
    turnMap: Map<string, string>,
  ): string => {
    if (!forceSafe && !usedIds.has(rawId)) {
      usedIds.add(rawId);
      turnMap.set(rawId, rawId);
      return rawId;
    }
    if (SAFE_TOOL_CALL_ID_RE.test(rawId) && !usedIds.has(rawId)) {
      usedIds.add(rawId);
      turnMap.set(rawId, rawId);
      return rawId;
    }
    let candidate = `call_${nextSeq++}`;
    while (usedIds.has(candidate)) {
      candidate = `call_${nextSeq++}`;
    }
    usedIds.add(candidate);
    turnMap.set(rawId, candidate);
    return candidate;
  };

  const stripImagesForTextOnly = opts.targetVision === false;

  const projectUserItem = (
    msg: AmspRecord,
    crossModel: boolean,
    activeIdMap: ReadonlyMap<string, string>,
  ): AmspRecord => {
    if (msg.type !== "model_msg") return msg;
    const p = msg.payload as {
      type?: string;
      role?: string;
      text?: string;
      output?: string;
      images?: string[];
      tool_call_id?: string;
      fidelity?: unknown;
      mime_type?: string;
    };
    if (p.type === "tool_call_output" && typeof p.tool_call_id === "string") {
      const mappedId = activeIdMap.get(p.tool_call_id) ?? p.tool_call_id;
      const hadImages = Array.isArray(p.images) && p.images.length > 0;
      if (stripImagesForTextOnly && hadImages) {
        const output =
          typeof p.output === "string" && p.output.length > 0
            ? `${p.output}\n${TEXT_ONLY_IMAGE_NOTE}`
            : TEXT_ONLY_IMAGE_NOTE;
        const { images: _images, ...rest } = msg.payload as unknown as Record<string, unknown>;
        return {
          ...msg,
          payload: { ...rest, tool_call_id: mappedId, output },
        } as unknown as AmspRecord;
      }
      if (mappedId !== p.tool_call_id) {
        return {
          ...msg,
          payload: { ...msg.payload, tool_call_id: mappedId },
        } as unknown as AmspRecord;
      }
      return msg;
    }
    if (
      stripImagesForTextOnly &&
      (p.type === "image_url" || (p.type === "inline_data" && p.mime_type?.startsWith("image/")))
    ) {
      const placeholder = userText(TEXT_ONLY_IMAGE_NOTE);
      placeholder.timestamp = msg.timestamp;
      if (typeof p.role === "string" && p.role !== "user") {
        (placeholder.payload as { role: string }).role = p.role;
      }
      return placeholder;
    }
    if (crossModel && p.fidelity !== undefined) {
      const { fidelity: _f, ...rest } = msg.payload as unknown as Record<string, unknown>;
      return { ...msg, payload: rest } as unknown as AmspRecord;
    }
    return msg;
  };

  const projectedTurns: CanonicalTurn[] = turns.map((turn) => {
    const crossModel = !sameModel(turn.model, opts.targetModel);
    const turnIdMap = new Map<string, string>();
    const userInputs = turn.userInputs.map((m) => projectUserItem(m, crossModel, turnIdMap));

    const assistant: AmspRecord[] = [];
    for (const m of opts.leaveOutThinking ? withoutThinking(turn.assistant) : turn.assistant) {
      if (m.type !== "model_msg") {
        assistant.push(m);
        continue;
      }
      const p = m.payload as {
        type?: string;
        text?: string;
        tool_call_id?: string;
        fidelity?: unknown;
      };
      if (crossModel) {
        if (p.type === "thinking" || p.type === "inline_thinking") {
          continue;
        }
        if (p.type === "text") {
          // Drop fidelity-only empty text segments when crossing models.
          if ((p.text ?? "") === "" && p.fidelity !== undefined) continue;
          const { fidelity: _f, ...rest } = m.payload as unknown as Record<string, unknown>;
          assistant.push({ ...m, payload: rest } as unknown as AmspRecord);
          continue;
        }
        if (p.type === "tool_call" && typeof p.tool_call_id === "string") {
          const mappedId = allocateToolCallId(p.tool_call_id, true, turnIdMap);
          const { fidelity: _f, ...rest } = m.payload as unknown as Record<string, unknown>;
          assistant.push({
            ...m,
            payload: { ...rest, tool_call_id: mappedId },
          } as unknown as AmspRecord);
          continue;
        }
        if (p.fidelity !== undefined) {
          const { fidelity: _f, ...rest } = m.payload as unknown as Record<string, unknown>;
          assistant.push({ ...m, payload: rest } as unknown as AmspRecord);
          continue;
        }
      } else if (p.type === "tool_call" && typeof p.tool_call_id === "string") {
        const mappedId = allocateToolCallId(p.tool_call_id, false, turnIdMap);
        if (mappedId !== p.tool_call_id) {
          assistant.push({
            ...m,
            payload: { ...m.payload, tool_call_id: mappedId },
          } as unknown as AmspRecord);
          continue;
        }
      }
      assistant.push(m);
    }

    if (assistant.length === 0) {
      assistant.push(assistantText(LEFT_OUT_MESSAGE));
    }

    const toolOutputs = turn.toolOutputs.map((m) => projectUserItem(m, crossModel, turnIdMap));
    lastTurnIdMap = turnIdMap;
    return {
      ...turn,
      userInputs,
      assistant,
      toolOutputs,
    };
  });

  const projectedPending = pendingRecords.map((m) =>
    projectUserItem(m, opts.targetModel !== undefined, lastTurnIdMap),
  );
  return { turns: projectedTurns, pendingRecords: projectedPending };
}
