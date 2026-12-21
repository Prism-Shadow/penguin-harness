/**
 * Zero-dependency registry for chat-inline tool result cards.
 *
 * Web halves of plugins or feature modules register a renderer at web app boot without
 * introducing a `library/session` dependency on domain packages. `SessionToolCall` and
 * `SessionWorkGroup` read from this registry to surface interactive cards right inside the
 * chat stream (even after the step group folds).
 *
 * The registry Map is backed by a `globalThis[Symbol.for(...)]` singleton so bundled or
 * separately resolved plugin modules share the exact same registry as the host chat view.
 */
import { createContext, type ReactNode } from "react";

export interface ToolInlineCardContext {
  toolCallId: string;
  toolName: string;
  argumentsText: string;
  output: string;
  outputComplete: boolean;
}

export type ToolInlineCardRenderer = (ctx: ToolInlineCardContext) => ReactNode | null;

const TOOL_INLINE_CARDS_SYMBOL = Symbol.for("@prismshadow/penguin-web/tool-inline-cards/v1");

function getRegistry(): Map<string, ToolInlineCardRenderer> {
  const g = globalThis as Record<symbol, unknown>;
  const existing = g[TOOL_INLINE_CARDS_SYMBOL];
  if (existing instanceof Map) {
    return existing as Map<string, ToolInlineCardRenderer>;
  }
  const created = new Map<string, ToolInlineCardRenderer>();
  g[TOOL_INLINE_CARDS_SYMBOL] = created;
  return created;
}

/** Registers an inline card renderer for a specific tool name. Returns an idempotent unregister callback. */
export function registerToolInlineCard(
  toolName: string,
  renderer: ToolInlineCardRenderer,
): () => void {
  const registry = getRegistry();
  registry.set(toolName, renderer);
  return () => {
    const current = getRegistry();
    if (current.get(toolName) === renderer) {
      current.delete(toolName);
    }
  };
}

/** Looks up a registered inline card renderer for a tool name, if any. */
export function getToolInlineCard(toolName: string): ToolInlineCardRenderer | undefined {
  return getRegistry().get(toolName);
}

/**
 * True inside `SessionWorkGroup`, which hoists completed tool inline cards right below its
 * collapsible `SessionStepGroup` so the cards remain visible after the group folds without
 * duplicating inside `SessionToolCall`'s footer while expanded.
 */
export const WorkGroupInlineCardsContext = createContext(false);
