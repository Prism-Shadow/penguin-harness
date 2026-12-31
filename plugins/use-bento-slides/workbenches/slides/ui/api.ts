// The page's two ways out: this app's own handler, and the workbench SDK where the server has one.
import type { Model, ModelRef } from "./types.js";
import type { TraceRecord } from "./conversation.js";

const api = (path: string, init?: RequestInit) => fetch(`../api${path}`, init);

export const send = (path: string, method: string, body: unknown) =>
  api(path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

export async function getJson<T>(path: string): Promise<T> {
  const res = await api(path);
  if (!res.ok) throw Object.assign(new Error(`${res.status}`), { status: res.status });
  return (await res.json()) as T;
}

export { api };

/** A model's thinking levels, as the app lists them. */
export interface Thinking {
  defaultLevel: string;
  title: string;
  names: Record<string, string>;
  options: { value: string; label: string }[];
  /** From a model's options: the level each stored level applies as on that model. */
  appliesAs?: Record<string, string>;
}
export interface SessionRow extends ModelRef {
  status: string;
  hasTrace?: boolean;
  thinkingLevel?: string | null;
  pendingModel?: ModelRef | null;
  modelSwitchFailure?: (ModelRef & { id: string }) | null;
}
export interface Approval {
  id: string;
  tool_call: { tool_call_id: string; name: string; arguments: unknown };
}
export interface Reader {
  on(name: "event", hear: (event: { record: TraceRecord; source: string }) => void): void;
  on(name: "reset" | "error", hear: () => void): void;
  close(): void;
}
/** The part of the SDK this page uses; what an older app lacks is optional. */
export interface Sdk {
  apiBase: string;
  transport: {
    get<T>(path: string): Promise<{ body: T }>;
    post(path: string, body: unknown): Promise<{ status: number }>;
  };
  followSession(id: string, options: { tailLimit: number }): Reader;
  abortSession(id: string): Promise<unknown>;
  chooseChatModel?(current: ModelRef | null | undefined): Promise<Model | null>;
  getChatModel?(ref?: ModelRef): Promise<Model | null>;
  getChatThinkingOptions?(ref?: ModelRef): Promise<Thinking | null>;
}

const SDK: string = "../sdk/workbench.js";
let sdk: Promise<Sdk | null> | undefined;
/** The SDK, or null where this server has none. */
export const loadSdk = () => (sdk ??= (import(SDK) as Promise<Sdk>).catch(() => null));

export const sessionPath = (id: string) => "/sessions/" + encodeURIComponent(id);
