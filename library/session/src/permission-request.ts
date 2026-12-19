/**
 * Shared `PermissionRequest` hook consultation right before a genuine manual approval prompt.
 * Runs `fallback` synchronously when no hook is attached; never lets a hook `"allow"` bypass
 * a command-policy `ask` (`context.reason`); falls back to `fallback` on errors or no decision.
 */
import type { ApprovalContext, ApprovalDecision } from "@prismshadow/penguin-core";

async function runHook(
  hook: () => Promise<"allow" | "deny" | undefined>,
  allowPermitted: boolean,
): Promise<"allow" | "deny" | undefined> {
  try {
    const decision = await hook();
    if (decision === "deny") return "deny";
    if (decision === "allow" && allowPermitted) return "allow";
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * Consults `context.permissionRequest` if present, otherwise invokes `fallback` synchronously
 * (no extra microtask). Returns the hook's `"allow"` (only when `context.reason` is absent) or
 * `"deny"`, falling back to `fallback` on undefined results or hook errors.
 */
export function consultPermissionRequest(
  context: ApprovalContext | undefined,
  fallback: () => Promise<ApprovalDecision>,
): Promise<ApprovalDecision> {
  const hook = context?.permissionRequest;
  if (hook === undefined) return fallback();
  const allowPermitted = context?.reason === undefined && context?.forceAsk !== true;
  return runHook(hook, allowPermitted).then((decision) => decision ?? fallback());
}
