/**
 * A failure said in a toast: its words and, for every failure but a refusal, 「[报告问题]」 with
 * its problem report (lib/failure.tsx). A refusal (validation, sign-in, permission, not found, a
 * conflict, a limit) reads exactly as a plain `toast.error` does; `toast.error(text)` itself is for
 * a check the page made before any request.
 *
 * The two refusals a message can meet for want of a setting carry the press that sets it: a model
 * without a key, and a Project without a default model.
 *
 * A request that found no server at all while the shell's banner says so raises no toast: the
 * banner is the one place that says it, for as long as it lasts (lib/server-reach.ts). What was to
 * be changed meanwhile is said to have failed when the server is back, once for all that failed alike.
 */
import { openReport, type Failure } from "./report";
import { toast } from "@prismshadow/penguin-kit";
import { failureOf } from "./failure";
import type { FailureContext } from "./failure";
import { ApiError } from "../api/client";
import { requestDefaultModels } from "./default-models-request";
import { requestModelSettings } from "./model-settings-request";
import { unlessServerAway } from "./server-reach";
import { S } from "./strings";

export function toastApiError(err: unknown, ctx?: FailureContext): void {
  const help = helpWith(err, ctx);
  if (help !== null) return errorWithButton(help.text, help.label, help.press);
  const failure = failureOf(err, ctx);
  const say = () => toastFailure(failure);
  if (!(err instanceof ApiError && err.unansweredWrite)) return unlessServerAway(err, say);
  if (waiting.has(failure.text)) return;
  waiting.add(failure.text);
  unlessServerAway(err, () => {
    waiting.delete(failure.text);
    say();
  });
}

/** The words of failed writes that wait for the server's return. */
const waiting = new Set<string>();

/** Long enough to reach its button, ms. */
const BUTTON_STAYS_MS = 10_000;

/** An error with a button, which closes the toast as it is pressed. */
function errorWithButton(
  text: string,
  label: string,
  press: () => void,
  more?: { description: string },
): void {
  const onClick = () => {
    press();
    toast.close(id);
  };
  const id = toast.error(text, { ...more, duration: BUTTON_STAYS_MS, action: { label, onClick } });
}

/** What sets the thing the refusal was for; null for every other failure. */
function helpWith(
  err: unknown,
  ctx: FailureContext | undefined,
): { text: string; label: string; press: () => void } | null {
  if (!(err instanceof ApiError)) return null;
  if (err.code === "no_default_model") {
    const { text, label } = S.errors.chooseDefaultModel;
    return { text, label, press: requestDefaultModels };
  }
  const { provider, modelId } = ctx ?? {};
  if (err.code !== "model_credential_missing" || provider === undefined || modelId === undefined)
    return null;
  const { text, label } = S.errors.enterModelKey;
  return {
    text: text(modelId),
    label,
    press: () => requestModelSettings({ provider, modelId, what: "key" }),
  };
}

/** `title`: what failed, over the failure's own words. */
export function toastFailure({ text, report }: Failure, title?: string): void {
  const more = title === undefined ? undefined : { description: text };
  if (report === null) toast.error(title ?? text, more);
  else
    errorWithButton(
      title ?? text,
      S.report.action,
      () => openReport(typeof report === "function" ? report() : report),
      more,
    );
}
