import type { TalkMessage } from "./types.js";

/** One record of a Session's trace, as the SDK's reader hands it over. */
export interface TraceRecord {
  timestamp?: string;
  origin?: unknown[];
  // The trace's own payloads, many kinds with fields of their own: read by `type`.
  payload?: Record<string, any> & { type?: string };
}
export interface TextPart {
  kind: "text" | "thinking";
  text: string;
  partial: boolean;
}
export interface ToolPart {
  kind: "tool";
  name: string;
  input: string;
  output: string;
  complete: boolean;
  status: string;
}
export interface Turn {
  prompt: string;
  status: string;
  at?: string;
  parts: (TextPart | ToolPart)[];
  calls: Map<string, ToolPart>;
  compacting: boolean;
  error?: string;
  failure?: { status: string; error: string } | null;
}
export interface Conversation {
  turns: Turn[];
  current: Turn | null;
}

// SessionReader sends durable history first, then live trace records in the same
// order. A reset discards the projection and lets the SDK replay the Session.
export function newConversation(): Conversation {
  return { turns: [], current: null };
}

export function readConversation(model: Conversation, record: TraceRecord): void {
  const p = record.payload;
  if (record.origin?.length || !p?.type) return;
  if (p.type === "task_begin") {
    const turn: Turn = {
      prompt: "",
      status: "running",
      ...(record.timestamp !== undefined && { at: record.timestamp }),
      parts: [],
      calls: new Map(),
      compacting: false,
    };
    model.turns.push(turn);
    model.current = turn;
    return;
  }
  const turn = model.current;
  if (!turn) return;
  if (p.type === "text" && p["role"] === "user") {
    const prefix = "\nTheir request: ";
    const suffix = "\nUse the bento-slides skill.";
    const begin = p["text"].indexOf(prefix),
      end = p["text"].lastIndexOf(suffix);
    turn.prompt =
      begin >= 0 && end > begin ? p["text"].slice(begin + prefix.length, end) : p["text"];
    return;
  }
  if (p.type === "compaction_begin" || p.type === "compaction_end") {
    turn.compacting = p.type === "compaction_begin";
    return;
  }
  if (p.type === "request_begin") {
    turn.failure = null;
    return;
  }
  if (p.type === "request_end" && p["status"] !== "completed" && p["retry_in_ms"] === undefined) {
    turn.failure = { status: "failed", error: p["error_message"] || "" };
    return;
  }
  if (p.type === "abort") {
    turn.failure = { status: "interrupted", error: p["error_message"] || p["reason"] || "" };
    return;
  }
  if (p.type === "task_end") {
    Object.assign(turn, turn.failure ?? { status: "completed" });
    return;
  }
  if (turn.compacting || turn.status !== "running") return;
  if (["partial_thinking", "thinking", "partial_text", "text"].includes(p.type)) {
    if (p["role"] !== "assistant") return;
    const kind = p.type.endsWith("thinking") ? "thinking" : "text";
    const partial = p.type.startsWith("partial_");
    const value = kind === "thinking" ? p["thinking"] : p["text"];
    if (p["event_type"] === "stop") return;
    const last = turn.parts.at(-1);
    let part: TextPart;
    if (last?.kind === kind && last.partial) part = last;
    else {
      part = { kind, text: "", partial: true };
      turn.parts.push(part);
    }
    if (!partial || p["event_type"] === "start") part.text = value || "";
    else if (value) part.text += value;
    part.partial = partial;
    return;
  }
  if (
    !["partial_tool_call", "tool_call", "partial_tool_call_output", "tool_call_output"].includes(
      p.type,
    )
  )
    return;
  const id = p["tool_call_id"];
  const isResult = p.type.endsWith("output");
  let call = turn.calls.get(id);
  if (!call || (!isResult && call.complete)) {
    call = { kind: "tool", name: "", input: "", output: "", complete: false, status: "running" };
    turn.parts.push(call);
    turn.calls.set(id, call);
  }
  if (p["name"]) call.name = p["name"];
  const key = isResult ? "output" : "input";
  const data = isResult ? p["output"] : p["arguments"];
  if (!p.type.startsWith("partial_") || p["event_type"] === "start") {
    call[key] = typeof data === "string" ? data : data == null ? "" : JSON.stringify(data, null, 2);
  } else if (p["event_type"] === "delta" && typeof data === "string") call[key] += data;
  if (p.type === "tool_call") call.complete = true;
  if (p.type === "tool_call_output") call.status = p["status"] || "completed";
}

// Match backwards so an older, trimmed duplicate of the same prompt cannot
// take the newer turn. The workbench stores the person's text, without its
// internal deck path and instructions. SessionReader supplies the visible work.
export function turnsFor(messages: readonly TalkMessage[], trace: Conversation): Map<number, Turn> {
  const linked = new Map<number, Turn>();
  let end = trace.turns.length;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    if (message.role !== "user") continue;
    for (let j = end - 1; j >= 0; j--) {
      const turn = trace.turns[j]!;
      if (turn.prompt !== message.text || (turn.at && message.at && turn.at < message.at)) continue;
      linked.set(i, turn);
      end = j;
      break;
    }
  }
  return linked;
}

/** One request and what came of it, ready to draw. */
export interface Exchange {
  key: string;
  prompt: string;
  status: "queued" | "running" | "completed" | "failed" | "stopped" | null;
  parts: (TextPart | ToolPart)[];
  error: string;
  /** The one the Agent works on: its questions belong here. */
  current: boolean;
}

/** The kept messages and the Session's own steps as one list. */
export function exchanges(
  messages: readonly TalkMessage[],
  trace: Conversation,
  running: boolean,
): Exchange[] {
  const turns = turnsFor(messages, trace);
  const now = trace.current?.status === "running" ? trace.current : null;
  const out: Exchange[] = [];
  const answer = (exchange: Exchange, message: TalkMessage) => {
    if (message.role === "error") {
      // The kept messages tell a stop as an error too, in the server's words.
      if (exchange.status === "stopped") return;
      exchange.status = "failed";
      exchange.error = message.text;
      return;
    }
    const said = exchange.parts.some(
      (part) => part.kind === "text" && part.text.trim() === message.text.trim(),
    );
    if (!said) exchange.parts.push({ kind: "text", text: message.text, partial: false });
  };
  for (const [index, message] of messages.entries()) {
    if (message.role !== "user") {
      // The request before the oldest kept answer is gone from the list.
      if (out.length === 0)
        out.push({
          key: message.at ?? "first",
          prompt: "",
          status: "completed",
          parts: [],
          error: "",
          current: false,
        });
      answer(out.at(-1)!, message);
      continue;
    }
    const turn = turns.get(index);
    const next = messages[index + 1];
    const known = turn?.status;
    out.push({
      // The message's time comes from the server at the next look; the turn's stays the same.
      key: turn?.at ?? message.at ?? String(index),
      prompt: message.text,
      status:
        known === "running" || known === "completed" || known === "failed"
          ? known
          : known
            ? "stopped"
            : next && next.role !== "user"
              ? "completed"
              : running
                ? now
                  ? "queued"
                  : "running"
                : null,
      parts: [...(turn?.parts ?? [])],
      error: turn?.error ?? "",
      current: turn !== undefined && turn === now,
    });
  }
  return out;
}
