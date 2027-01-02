/**
 * Shared helpers for "Configure with AI" after a failed plugin download: builds a prefilled
 * temporary-Workspace chat request naming the failed plugin(s) and error(s), and dispatches a
 * window-level handoff event (`onAiChatRequested`) so leaf features like Settings can request a
 * new AI chat without creating a cross-feature import cycle or requiring a Router context in unit
 * tests.
 */
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { S, pickDefaultAgent } from "@prismshadow/penguin-web/internal";

export interface FailedPluginDownload {
  specifier: string;
  error: string;
  /** Target machine id where the failure occurred, when known. */
  machineId?: string | undefined;
  /** Distinguishes download/source failures from post-download load failures. */
  kind?: "download" | "load" | undefined;
}

export interface PluginSourceAiRequest {
  agentId: string;
  text: string;
  workspace: string;
}

/** Builds the AI chat request for configuring plugin download sources after a failure. */
export function pluginSourceConfigRequest(
  failed: readonly FailedPluginDownload[],
  agents: readonly AgentSummary[],
): PluginSourceAiRequest | null {
  const agent = pickDefaultAgent(agents);
  if (agent === null) return null;
  return {
    agentId: agent.agentId,
    text: S.plugins.installModel.configureWithAiPrompt(failed),
    workspace: "",
  };
}

/** A chat draft asked for from outside the Router: what `useAiBridge` opens, on the reader's current Agent unless one is named. */
export interface AiChatHandoff {
  agentId?: string;
  text: string;
  workspace?: string;
  skills?: string[];
  composerModes?: string[];
}

const AI_CHAT_REQUESTED = "penguin-ai-chat-requested";

/** Requests the app frame (`AppLayout`) to open a prefilled AI chat draft. */
export function requestAiChat(request: AiChatHandoff): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(AI_CHAT_REQUESTED, { detail: request }));
}

/** Subscribes to AI chat handoff requests until the returned unsubscribe function is called. */
export function onAiChatRequested(fn: (request: AiChatHandoff) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (event: Event) => fn((event as CustomEvent<AiChatHandoff>).detail);
  window.addEventListener(AI_CHAT_REQUESTED, listener);
  return () => window.removeEventListener(AI_CHAT_REQUESTED, listener);
}
