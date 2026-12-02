/**
 * Runtime validation of the hook control requests (PRFC-0028 §hooks). A hook_id is a bounded
 * identifier because it becomes a CLI marker and a database key; the event names are the closed
 * native vocabulary; a delivery mode this implementation does not support is refused here rather
 * than installed and silently dropped. Every refusal is `invalid_request` in the `hook` phase.
 */
import { HOOK_DELIVERY_MODES, HOOK_EVENTS } from "./constants.js";
import { RsiError } from "./errors.js";
import type { HookInstallRequest, HookUninstallRequest } from "./types.js";

const HOOK_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** The only delivery mode M2 implements. `native_log` stays in the wire vocabulary. */
const SUPPORTED_DELIVERY_MODES: readonly string[] = ["local_buffer"];

function invalid(reason: string, details: Record<string, unknown> = {}): RsiError {
  return new RsiError("invalid_request", reason, { phase: "hook", details });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A hook_id safe to use as an argv marker and a database key. */
export function validateHookId(value: unknown): string {
  if (typeof value !== "string" || !HOOK_ID_PATTERN.test(value)) {
    throw invalid(
      "hook_id must be 1-64 characters of letters, digits, dot, dash or underscore, starting with a letter or digit.",
      { supported: ["hook_id"] },
    );
  }
  return value;
}

export function validateHookInstallRequest(body: unknown): HookInstallRequest {
  if (!isRecord(body)) {
    throw invalid("The hooks.install body must be a JSON object.");
  }
  const hook_id = validateHookId(body.hook_id);
  if (!(HOOK_EVENTS as readonly string[]).includes(body.event as string)) {
    throw invalid("event must be Stop or SessionEnd.", { supported: [...HOOK_EVENTS] });
  }
  const event = body.event as HookInstallRequest["event"];
  const delivery = body.delivery;
  if (
    !isRecord(delivery) ||
    !(HOOK_DELIVERY_MODES as readonly string[]).includes(delivery.mode as string)
  ) {
    throw invalid("delivery.mode must be local_buffer or native_log.", {
      supported: [...HOOK_DELIVERY_MODES],
    });
  }
  if (!SUPPORTED_DELIVERY_MODES.includes(delivery.mode as string)) {
    throw invalid(`This source implements only ${SUPPORTED_DELIVERY_MODES.join(", ")}.`, {
      supported: [...SUPPORTED_DELIVERY_MODES],
    });
  }
  if (body.dry_run !== undefined && typeof body.dry_run !== "boolean") {
    throw invalid("dry_run must be a boolean.");
  }
  return {
    hook_id,
    event,
    delivery: { mode: "local_buffer" },
    ...(body.dry_run === undefined ? {} : { dry_run: body.dry_run }),
  };
}

export function validateHookUninstallRequest(body: unknown): HookUninstallRequest {
  if (body === undefined || body === null) return { purge_buffer: false };
  if (!isRecord(body)) {
    throw invalid("The hooks.uninstall body must be a JSON object.");
  }
  if (body.purge_buffer !== undefined && typeof body.purge_buffer !== "boolean") {
    throw invalid("purge_buffer must be a boolean.");
  }
  return { purge_buffer: body.purge_buffer ?? false };
}
