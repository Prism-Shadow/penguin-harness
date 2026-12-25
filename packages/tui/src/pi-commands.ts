/**
 * Pi-parity slash command parsing, safe `/login` argument validation, secret redaction for
 * command errors, and live `/reload` refresh of Project models and installed plugin commands.
 */
import type {
  AgentPluginsInstallResponse,
  PluginLibraryResponse,
} from "@prismshadow/penguin-library-plugin/types";
import { ApiError, type ModelsResponse, type ServerClient } from "@prismshadow/penguin-server/cli";
import { describeInteractiveError } from "@prismshadow/penguin-cli-runtime/interactive/session";
import type { ModelTarget } from "@prismshadow/penguin-cli-runtime/switch-model-command";
import type { PluginModeDescriptor } from "./commands.js";
import { redactSecrets } from "./model-setup-api.js";
import type { SessionActionCommand } from "./session-actions.js";

const enc = encodeURIComponent;

/** Session action slash commands wired to `runSessionAction` in `session-actions.ts`. */
export const SESSION_ACTION_COMMANDS: readonly SessionActionCommand[] = [
  "fork",
  "clone",
  "tree",
  "name",
  "copy",
  "export",
];

/** Parsed Pi session action command (`/fork`, `/clone`, `/tree`, `/name`, `/copy`, `/export`). */
export interface ParsedSessionActionCommand {
  readonly kind: "session-action";
  readonly command: SessionActionCommand;
  readonly arg: string;
}

/** Parsed `/login` command with secret-safe validation. */
export type LoginCommandResult =
  | { readonly kind: "bare" }
  | { readonly kind: "provider"; readonly provider: string }
  | { readonly kind: "target"; readonly target: ModelTarget }
  | { readonly kind: "secret_rejected" }
  | { readonly kind: "usage_error" };

/** Result of refreshing Project models and plugin composer modes via `/reload`. */
export interface ReloadResourcesResult {
  readonly models: ModelsResponse | undefined;
  readonly modelsError: unknown;
  readonly pluginModes: PluginModeDescriptor[] | undefined;
  readonly installedPluginCount: number;
  readonly pluginsUnsupported: boolean;
  readonly pluginsError: unknown;
}

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;
const PROVIDER_SLUG_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const MAX_MODEL_ID_LEN = 200;

const SECRET_PREFIX_RE =
  /^(?:sk[-_]|pk[-_]|rk[-_]|ak[-_]|gsk_|xai-|aiza[0-9a-z_-]|gh[pousr]_|github_pat_|hf_|nvapi-|pplx-|r8_|csk-|dsk-|tvly-|fc-|ant-api|bearer$)/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LONG_HEX_RE = /^[0-9a-f]{24,}$/i;
const OPAQUE_SECRET_RE = /^[A-Za-z0-9_+]{24,}$/;
const JWT_RE = /^eyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+){0,2}$/;

const EMBEDDED_SECRET_RE =
  /(?<![A-Za-z0-9_])(?:sk-(?:ant-|proj-|or-)?[A-Za-z0-9_-]{8,}|sk_[A-Za-z0-9_-]{8,}|pk[-_][A-Za-z0-9_-]{8,}|rk[-_][A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9_-]{8,}|xai-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{16,}|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|hf_[A-Za-z0-9]{12,}|nvapi-[A-Za-z0-9_-]{12,}|pplx-[A-Za-z0-9_-]{12,}|r8_[A-Za-z0-9_-]{12,}|csk-[A-Za-z0-9_-]{12,}|dsk-[A-Za-z0-9_-]{12,}|tvly-[A-Za-z0-9_-]{12,}|fc-[A-Za-z0-9_-]{12,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,})/g;
const BEARER_SECRET_RE = /(\bBearer\s+)([^\s"',;]+)/gi;
const LABELED_SECRET_RE =
  /(\b(?:x-api-key|api[-_]?key|access[-_]?token|auth[-_]?token|secret)\s*[:=]\s*)(["']?)([^\s"',;]+)\2/gi;

function isSecretSegment(segment: string): boolean {
  if (segment.length === 0) return false;
  if (SECRET_PREFIX_RE.test(segment)) return true;
  if (segment.includes("=")) return true;
  if (JWT_RE.test(segment)) return true;
  if (UUID_RE.test(segment)) return true;
  if (LONG_HEX_RE.test(segment)) return true;
  if (
    OPAQUE_SECRET_RE.test(segment) &&
    /[A-Z]/.test(segment) &&
    /[a-z]/.test(segment) &&
    /\d/.test(segment)
  ) {
    return true;
  }
  return false;
}

/** Whether a single CLI token resembles an API key, bearer token, or key assignment. */
export function looksLikeSecretToken(token: string): boolean {
  const trimmed = token.trim();
  if (trimmed.length === 0) return false;
  if (isSecretSegment(trimmed)) return true;
  if (trimmed.includes("/")) {
    return trimmed.split("/").some((part) => isSecretSegment(part));
  }
  return false;
}

/**
 * Redacts raw API keys, bearer credentials, and key assignments from any text before it reaches
 * terminal notices or error output.
 */
export function redactSecretsInText(text: string, extraSecrets: readonly string[] = []): string {
  if (!text) return text;
  let safe = redactSecrets(text, extraSecrets);
  safe = safe.replace(BEARER_SECRET_RE, "$1[REDACTED]");
  safe = safe.replace(LABELED_SECRET_RE, "$1$2[REDACTED]$2");
  safe = safe.replace(EMBEDDED_SECRET_RE, "[REDACTED]");
  return safe;
}

/** Formats any command error with interactive error info and secret redaction. */
export function formatSafeCommandError(
  err: unknown,
  extraSecrets: readonly string[] = [],
): { readonly message: string; readonly serverTooOld: boolean } {
  const info = describeInteractiveError(err);
  return {
    message: redactSecretsInText(info.message, extraSecrets),
    serverTooOld: info.serverTooOld,
  };
}

/**
 * Parses Pi session action commands (`/fork`, `/clone`, `/tree`, `/name`, `/copy`, `/export`).
 * Matches exact command names or command followed by whitespace; never collides with prefixes
 * such as `/forked` or `/copied`.
 */
export function parseSessionActionCommand(text: string): ParsedSessionActionCommand | null {
  const trimmed = text.trim();
  for (const command of SESSION_ACTION_COMMANDS) {
    const prefix = `/${command}`;
    if (trimmed === prefix) {
      return { kind: "session-action", command, arg: "" };
    }
    if (trimmed.startsWith(prefix) && /^\s/.test(trimmed.slice(prefix.length))) {
      return {
        kind: "session-action",
        command,
        arg: trimmed.slice(prefix.length).trim(),
      };
    }
  }
  return null;
}

/** Parses `/reload` (bare command with no positional arguments). */
export function parseReloadCommand(text: string): { readonly kind: "reload" } | null {
  return text.trim() === "/reload" ? { kind: "reload" } : null;
}

/**
 * Parses `/login` safely so a raw API key is NEVER left to fall through as a plain user message
 * and NEVER accepted as an API key or model-id positional argument.
 *
 * Supported forms:
 * - `/login` -> `{ kind: "bare" }`
 * - `/login <provider>` -> `{ kind: "provider", provider }`
 * - `/login <provider>/<model_id>` -> `{ kind: "target", target }`
 *
 * Rejected safely (never echoed):
 * - `/login=…`, `/login:…`, secret-like tokens, or multi-token `/login <a...> <b...>`
 */
export function parseLoginCommand(
  text: string,
): { readonly kind: "login"; readonly result: LoginCommandResult } | null {
  const trimmed = text.trim();
  if (trimmed === "/login") {
    return { kind: "login", result: { kind: "bare" } };
  }
  if (!trimmed.startsWith("/login")) {
    return null;
  }
  const rest = trimmed.slice("/login".length);
  const boundary = rest[0]!;
  if (boundary === "=" || boundary === ":") {
    return { kind: "login", result: { kind: "secret_rejected" } };
  }
  if (!/\s/.test(boundary)) {
    return null;
  }

  const arg = rest.trim();
  if (arg.length === 0) {
    return { kind: "login", result: { kind: "bare" } };
  }

  const tokens = arg.split(/\s+/);
  // Multi-token `/login <provider> <key>` must never parse the second token as an API key or model.
  if (tokens.length > 1 || tokens.some((token) => looksLikeSecretToken(token))) {
    return { kind: "login", result: { kind: "secret_rejected" } };
  }

  const token = tokens[0]!;
  if (CONTROL_CHARS_RE.test(token)) {
    return { kind: "login", result: { kind: "usage_error" } };
  }

  const slash = token.indexOf("/");
  if (slash >= 0) {
    const provider = token.slice(0, slash);
    const modelId = token.slice(slash + 1);
    if (
      slash === 0 ||
      slash === token.length - 1 ||
      !PROVIDER_SLUG_RE.test(provider) ||
      modelId.length === 0 ||
      modelId.length > MAX_MODEL_ID_LEN
    ) {
      return { kind: "login", result: { kind: "usage_error" } };
    }
    return { kind: "login", result: { kind: "target", target: { provider, modelId } } };
  }

  if (!PROVIDER_SLUG_RE.test(token)) {
    return { kind: "login", result: { kind: "usage_error" } };
  }
  return { kind: "login", result: { kind: "provider", provider: token } };
}

/**
 * Fetches fresh Project models and Agent plugin composer modes from the live server for `/reload`.
 * Both requests run in parallel and settle independently so a missing plugin route (404/501) or
 * partial error does not discard fresh data from the other endpoint.
 */
export async function reloadProjectResources(
  client: ServerClient,
  projectId: string,
  agentId: string,
): Promise<ReloadResourcesResult> {
  const [modelsOutcome, pluginsOutcome] = await Promise.allSettled([
    client.request<ModelsResponse>("GET", `/api/projects/${enc(projectId)}/models`),
    Promise.all([
      client.request<PluginLibraryResponse>("GET", "/api/plugins"),
      client.request<AgentPluginsInstallResponse>(
        "GET",
        `/api/projects/${enc(projectId)}/agents/${enc(agentId)}/plugins`,
      ),
    ]),
  ]);

  const models = modelsOutcome.status === "fulfilled" ? modelsOutcome.value : undefined;
  const modelsError = modelsOutcome.status === "rejected" ? modelsOutcome.reason : undefined;

  if (pluginsOutcome.status === "fulfilled") {
    const [library, installed] = pluginsOutcome.value;
    const skillNames = new Set(installed.skills.map((s) => s.name));
    const hookNames = new Set(installed.hooks.map((h) => h.name));
    const pluginModes: PluginModeDescriptor[] = [];
    for (const group of library.groups) {
      for (const plugin of group.plugins) {
        if (
          plugin.composerMode &&
          plugin.composerCommand &&
          hookNames.has(plugin.name) &&
          !skillNames.has(plugin.composerCommand)
        ) {
          pluginModes.push({
            name: plugin.name,
            command: plugin.composerCommand,
            ...(plugin.description ? { description: plugin.description } : {}),
          });
        }
      }
    }
    const installedNames = new Set([...skillNames, ...hookNames]);
    return {
      models,
      modelsError,
      pluginModes,
      installedPluginCount: installedNames.size,
      pluginsUnsupported: false,
      pluginsError: undefined,
    };
  }

  const err: unknown = pluginsOutcome.reason;
  const pluginsUnsupported = err instanceof ApiError && (err.status === 404 || err.status === 501);
  return {
    models,
    modelsError,
    pluginModes: pluginsUnsupported ? [] : undefined,
    installedPluginCount: 0,
    pluginsUnsupported,
    pluginsError: pluginsUnsupported ? undefined : err,
  };
}
