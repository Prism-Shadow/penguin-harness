/**
 * In-terminal provider and model setup wizard for the PenguinHarness TUI (`/login`, `/logout`,
 * `/default`).
 *
 * Operates strictly over the live server's `/api/projects/:projectId/models*` HTTP contract,
 * owns all of its own error handling safely without leaking raw secrets, and returns the chosen
 * `{ provider, modelId }` to activate on success or `null` on cancellation, logout, or error.
 */
import type { ServerClient } from "@prismshadow/penguin-server/cli";
import { fetchProjectModels } from "./model-setup-api.js";
import {
  createWizardContext,
  runDefaultFlow,
  runLoginTargetFlow,
  runLoginWizardFlow,
  runLogoutFlow,
} from "./model-setup-flows.js";
import type { PenguinTuiScreen, ScreenLocale } from "./screen/types.js";

/** Supported modes of the TUI model setup wizard. */
export type ModelSetupMode = "login" | "logout" | "default";

/** Specific `(provider, modelId)` pair targeted by a setup action (e.g. missing key on selection). */
export interface ModelSetupTarget {
  readonly provider: string;
  readonly modelId: string;
}

/** Input contract for `runModelSetup`. */
export interface RunModelSetupOptions {
  readonly screen: PenguinTuiScreen;
  readonly client: ServerClient;
  readonly projectId: string;
  readonly locale: ScreenLocale;
  readonly isCurrent: () => boolean;
  readonly mode: ModelSetupMode;
  readonly target?: ModelSetupTarget;
}

/**
 * Runs the bilingual in-terminal model setup wizard (`/login`, `/logout`, or `/default`).
 *
 * Returns `{ provider, modelId }` to activate when a model was configured or selected as default,
 * or `null` when cancelled, logged out, blocked by an active approval or stale session, or when
 * an error occurred (errors are caught internally and rendered as safe redacted notices).
 */
export async function runModelSetup(
  opts: RunModelSetupOptions,
): Promise<{ provider: string; modelId: string } | null> {
  const ctx = createWizardContext(opts);

  if (!opts.isCurrent()) {
    return null;
  }
  if (opts.screen.hasActiveApproval()) {
    ctx.emitNotice(ctx.copy.notices.approvalInProgress, "warning");
    return null;
  }

  try {
    const models = await fetchProjectModels(opts.client, opts.projectId);
    if (!ctx.canContinue()) return null;

    switch (opts.mode) {
      case "login":
        if (opts.target !== undefined) {
          return await runLoginTargetFlow(ctx, models, opts.target);
        }
        return await runLoginWizardFlow(ctx, models);
      case "logout":
        return await runLogoutFlow(ctx, models, opts.target);
      case "default":
        return await runDefaultFlow(ctx, models, opts.target);
    }
  } catch (err) {
    ctx.emitError(err);
    return null;
  } finally {
    ctx.clearSecrets();
  }
}
