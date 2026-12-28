/**
 * API error → display text: the server's `{error:{code,message}}` message is
 * **English-only**, but the UI language may be Chinese — so for any error the
 * user might actually hit, we derive localized text from the **code** (the
 * context-dependent cases below, then the S.errors.byCode table); the raw
 * server message is only a fallback for codes we haven't mapped yet.
 */
import { contributedErrorText } from "@prismshadow/penguin-web-plugin/host";
import { ApiError } from "../api/client";
import { S } from "./strings";
import { HttpStatusError } from "./terminal-http";

/** Whether the page has words of its own for a server's code. */
export function hasErrorText(code: string): boolean {
  const byCode = S.errors.byCode as Record<string, string | undefined>;
  return byCode[code] !== undefined || contributedErrorText(code) !== undefined;
}

/**
 * ctx supplies context needed for localized text (e.g. the model id for a
 * missing key — the error body only has the code; the model id is filled in
 * by the caller: the model used by the current session/draft when sending).
 */
export function apiErrorText(err: unknown, ctx?: { modelId?: string }): string {
  // A terminal's own requests (terminal-http.ts) carry the same body under another class.
  if (err instanceof HttpStatusError) {
    return err.code === undefined
      ? (err.serverMessage ?? S.common.unknownError)
      : apiErrorText(new ApiError(err.status, err.code, err.serverMessage ?? ""), ctx) ||
          S.common.unknownError;
  }
  if (!(err instanceof ApiError)) return S.common.unknownError;
  // These need context the error body doesn't carry (the model id) / their own phrasing.
  if (err.code === "model_credential_missing") {
    return ctx?.modelId ? S.errors.modelCredentialMissing(ctx.modelId) : err.message;
  }
  if (err.code === "invalid_agent_config") {
    return err.details?.agentId
      ? S.errors.invalidAgentConfig(err.details.agentId)
      : S.errors.byCode.invalid_agent_config;
  }
  if (err.code === "no_default_model") return S.errors.noDefaultModel;
  if (err.code === "project_config_unreadable" && err.details !== undefined) {
    return S.errors.projectConfigUnreadable(err.details.file ?? "", err.details.line ?? "");
  }
  if (err.code === "invalid_http_url" && err.details?.value !== undefined) {
    return S.errors.invalidHttpUrl(err.details.value);
  }
  // A conversation that can't go on for its folder: in the words the folder's own refusals have.
  const code = err.details?.workspaceTrouble
    ? `workspace_${err.details.workspaceTrouble}`
    : err.code;
  // Code → localized text; the map is a plain object, indexed by the runtime code string. A
  // plugin web half brings the codes its own routes answer with (its string table's apiErrors).
  const byCode = S.errors.byCode as Record<string, string | undefined>;
  return byCode[code] ?? contributedErrorText(err.code) ?? err.message;
}
