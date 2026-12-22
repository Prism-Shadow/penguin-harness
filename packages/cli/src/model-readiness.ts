/**
 * Whether a new chat's model can run, read when the chat opens from the Project's models (GET
 * models), and the one line that says how to fix it from the terminal when it cannot. The
 * server is the authority — creating the Session refuses a missing default model, a model the
 * Project does not configure and a model with no credential, at once and before anything runs
 * — but a person who has just installed should hear it before typing a message, and hear the
 * `penguin config` commands that fix it rather than the Web App's Models page.
 *
 * The key rule is the one the Web App's model switch uses (hasConfiguredKey + modelCalledKeyless):
 * a row is ready when a key reaches it from the row, its group or the server's environment, or
 * when its client calls its endpoint without one (an open MMSP or vLLM server).
 */
import { DEFAULT_PROJECT_ID } from "@prismshadow/penguin-core/runtime-env";
import type { Messages, ModelsResponse } from "@prismshadow/penguin-server/cli";
import { modelCalledKeyless } from "@prismshadow/penguin-server/model-catalog";
import { formatModelLabel } from "./switch-model-command.js";

/** A model pair as the chat holds it. */
export interface ModelChoice {
  provider: string;
  modelId: string;
}

export type ModelReadiness =
  | { kind: "ready" }
  /** No model named, and the Project has no default. */
  | { kind: "no_default_model" }
  /** The model is not one of the Project's. */
  | { kind: "not_configured"; model: ModelChoice }
  /** No key reaches the model, and its endpoint takes no call without one. */
  | {
      kind: "no_key";
      model: ModelChoice;
      /** The row stores a base URL of its own, so its group's key does not reach it. */
      ownEndpoint: boolean;
      /** The variable the server would read the key from, when the row may take one from its environment. */
      envKey?: string;
    };

/** The readiness of `chosen` — or, with none, of the Project's default model — among `models`. */
export function modelReadiness(
  models: Pick<ModelsResponse, "defaultModel" | "models" | "providers">,
  chosen?: ModelChoice,
): ModelReadiness {
  const target = chosen ?? models.defaultModel;
  if (target === undefined) return { kind: "no_default_model" };
  const model = { provider: target.provider, modelId: target.modelId };
  const entry = models.models.find(
    (m) => m.provider === model.provider && m.modelId === model.modelId,
  );
  if (entry === undefined) return { kind: "not_configured", model };
  const hasKey =
    Boolean(entry.credential?.apiKeyMasked) ||
    Boolean(entry.envKeyMasked) ||
    // Absent from a server older than the effective connection: read as keyed, the server decides.
    (entry.effective?.apiKeySource ?? "model") !== "none";
  if (hasKey) return { kind: "ready" };
  const group = models.providers?.[entry.provider];
  const keyless = modelCalledKeyless(
    {
      provider: entry.provider,
      modelId: entry.modelId,
      clientType: entry.clientType,
      baseUrl: entry.credential?.baseUrl,
    },
    group === undefined
      ? undefined
      : { baseUrl: group.baseUrl, clientType: group.clientType, apiKey: group.apiKeyMasked },
  );
  if (keyless) return { kind: "ready" };
  return {
    kind: "no_key",
    model,
    ownEndpoint: Boolean(entry.credential?.baseUrl),
    ...(entry.envKey ? { envKey: entry.envKey } : {}),
  };
}

/**
 * The line a chat prints under its banner when its model cannot run, or null when it can. The
 * commands carry `--project-id` for a Project other than the default one. `remote` is the
 * server's URL when the chat talks to another machine's server: `penguin config` edits the
 * Project on the machine it runs on, so the line says to run them there.
 */
export function modelReadinessNotice(
  readiness: ModelReadiness,
  projectId: string,
  t: Messages,
  remote?: string,
): string | null {
  const projectFlag = projectId === DEFAULT_PROJECT_ID ? "" : ` --project-id ${projectId}`;
  const list = `penguin config model list${projectFlag}`;
  let line: string;
  switch (readiness.kind) {
    case "ready":
      return null;
    case "no_default_model":
      line = t.chatNoticeNoDefaultModel(
        list,
        `penguin config model default --provider <group> --model-id <id>${projectFlag}`,
      );
      break;
    case "not_configured": {
      const { provider, modelId } = readiness.model;
      line = t.chatNoticeModelNotConfigured(
        formatModelLabel(provider, modelId),
        list,
        `penguin config model add --provider ${provider} --model-id ${modelId}${projectFlag}`,
      );
      break;
    }
    case "no_key": {
      const { provider, modelId } = readiness.model;
      // The group's key reaches every row that goes to the group's endpoint; a row with an
      // endpoint of its own takes a key of its own.
      const target = readiness.ownEndpoint
        ? `--provider ${provider} --model-id ${modelId}`
        : `--provider ${provider}`;
      line = t.chatNoticeNoKey(
        formatModelLabel(provider, modelId),
        `penguin config model add ${target} --api-key <key>${projectFlag}`,
        readiness.envKey,
      );
      break;
    }
  }
  return remote === undefined ? line : `${line} ${t.chatNoticeRemote(remote)}`;
}
