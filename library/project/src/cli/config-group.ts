/**
 * The group-connection side of `penguin config model add` / `model remove`: without
 * `--model-id`, the two commands set or drop the group's `[providers.<id>]` table. The
 * connection flags, their patching, the group-id rule and the refusals both forms share are
 * defined here.
 */
import {
  type ModelEntry,
  type ProjectConfig,
  type ProviderConnection,
  type ProviderConnectionPatch,
  groupKeyReaches,
  groupKeyShared,
  loadProjectConfig,
  providerConnectionShape,
  setProviderConnection,
} from "@prismshadow/penguin-core";
import {
  fixedClientType,
  fixedClientTypeRefuses,
  providerInfo,
} from "@prismshadow/penguin-library-model/model-catalog/catalog";
import { groupKeySwitches } from "@prismshadow/penguin-library-model/model-catalog/env-keys";
import type { ConfigMessages } from "./config.messages.js";
import { resolveProjectRoot } from "@prismshadow/penguin-library-cli/root-option";

const GROUP_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/** The connection flags `model add` takes in both of its forms. */
export interface ConnectionFlags {
  apiKey?: string;
  clearApiKey?: boolean;
  baseUrl?: string;
  clearBaseUrl?: boolean;
  clientType?: string;
  clearClientType?: boolean;
}

/** `--api-key-scope`: whose key `model add --model-id … --api-key` sets. */
export const API_KEY_SCOPES = ["provider", "model"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

/**
 * Where a key given with `--model-id` is stored. Asked for by name, it goes there; `unreachable`
 * when that is the group and the model would not use the group's key (groupKeyReaches).
 *
 * Not asked, it goes to the group, unless the model already has a key of its own (that one is
 * replaced), the group's key would not reach the model, or the group holds another key: a script
 * that gives each model its own key must not have the second replace the first.
 */
export function apiKeyScopeFor(
  asked: ApiKeyScope | undefined,
  facts: {
    provider: string;
    apiKey: string;
    row: ModelEntry | undefined;
    /** `--base-url` / `--clear-base-url` (null) of the same command; undefined keeps the model's. */
    baseUrl: string | null | undefined;
    group: ProviderConnection | undefined;
  },
): ApiKeyScope | "unreachable" {
  const { provider, apiKey, row, baseUrl, group } = facts;
  if (asked === "model") return "model";
  const shared = groupKeyShared(
    baseUrl === undefined ? row?.base_url : (baseUrl ?? undefined),
    group?.base_url,
    { ownEndpoints: provider === "custom" || providerInfo(provider) === undefined },
  );
  if (asked === "provider") return shared ? "provider" : "unreachable";
  const own = (row?.api_key ?? "").trim() !== "";
  const held = (group?.api_key ?? "").trim();
  return shared && !own && (held === "" || held === apiKey.trim()) ? "provider" : "model";
}

/**
 * What a key newly stored on `provider`'s group switches over among its other models, one sentence
 * each: the ones that ran on a key from this shell's environment, and the ones used without a key.
 * `before` is the config as the command found it, `after` as it left it (the same command may
 * have moved the group's base URL, and with it which models the key reaches), `except` the model
 * the command named.
 */
export function groupKeySwitchLines(
  before: ProjectConfig,
  after: ProjectConfig,
  provider: string,
  except: string | undefined,
  t: ConfigMessages,
): string[] {
  const { env, keyless } = groupKeySwitches(
    before.models
      .filter((m) => m.provider === provider && m.model_id !== except)
      .map((m) => ({
        provider,
        modelId: m.model_id,
        clientType: m.client_type,
        baseUrl: m.base_url,
        apiKey: m.api_key,
      })),
    providerConnectionShape(before.providers?.[provider]),
    (variable) => (process.env[variable] ?? "").trim() !== "",
    providerConnectionShape(after.providers?.[provider]),
  );
  return [
    ...env.map(({ variable, models }) => t.apiKeyReplacesEnv(models, variable)),
    ...(keyless > 0 ? [t.apiKeyReplacesNone(keyless)] : []),
  ];
}

/**
 * The connection flags as a patch, the same for a group and for one model: per field, a value
 * sets it, its `--clear-*` flag clears it (`null`), and neither leaves it alone. A field both
 * set and cleared is refused, and so is a blank value — an agent with no key to pass must not
 * wipe the one stored; clearing takes the explicit flag. Returns the refusal sentence instead
 * of a patch.
 */
export function connectionPatch(
  opts: ConnectionFlags,
  t: ConfigMessages,
): { patch: ProviderConnectionPatch } | { refusal: string } {
  const patch: ProviderConnectionPatch = {};
  const fields = [
    ["api_key", "--api-key", "--clear-api-key", opts.apiKey, opts.clearApiKey],
    ["base_url", "--base-url", "--clear-base-url", opts.baseUrl, opts.clearBaseUrl],
    ["client_type", "--client-type", "--clear-client-type", opts.clientType, opts.clearClientType],
  ] as const;
  for (const [field, flag, clearFlag, value, clear] of fields) {
    if (value !== undefined && clear === true) {
      return { refusal: t.providerFlagConflict(flag, clearFlag) };
    }
    if (value !== undefined && String(value).trim() === "") {
      return { refusal: t.providerBlankValue(flag, clearFlag) };
    }
    if (value !== undefined) patch[field] = String(value);
    else if (clear === true) patch[field] = null;
  }
  return { patch };
}

/** Whether a string is an absolute http(s) URL: the rule the server applies to a group's base URL. */
function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** Writes a refusal to stderr and sets a failing exit code; nothing is written to the config. */
export function refuse(t: ConfigMessages, message: string): void {
  process.stderr.write(`${t.error(message)}\n`);
  process.exitCode = 1;
}

/**
 * `model add` without `--model-id`: sets or clears the group's connection
 * (`[providers.<group>]`), which the group's models without a value of their own follow. The
 * flags that describe one model are refused rather than dropped, and so is a call that changes
 * nothing.
 */
export async function addGroupConnection(
  opts: ConnectionFlags & {
    provider: string;
    projectId: string;
    root?: string;
    contextWindow?: number;
    maxTokens?: number;
    vision?: boolean;
    fastMode?: boolean;
    priceCacheRead?: number;
    priceCacheWrite?: number;
    priceOutput?: number;
    setDefault?: boolean;
    apiKeyScope?: ApiKeyScope;
  },
  t: ConfigMessages,
): Promise<void> {
  const root = await resolveProjectRoot(opts.root);
  const group = String(opts.provider).trim();
  const rowOnly =
    opts.apiKeyScope === "model" ||
    opts.contextWindow !== undefined ||
    opts.maxTokens !== undefined ||
    opts.vision !== undefined ||
    opts.fastMode !== undefined ||
    opts.priceCacheRead !== undefined ||
    opts.priceCacheWrite !== undefined ||
    opts.priceOutput !== undefined ||
    opts.setDefault === true;
  if (rowOnly) {
    refuse(t, t.modelGroupOnlyFlags(group));
    return;
  }
  // The group-name rule the models page and the server apply; a group some model already
  // names (one `model add` created under another spelling) is let through.
  if (
    !GROUP_ID.test(group) &&
    providerInfo(group) === undefined &&
    !(await loadProjectConfig(root, opts.projectId)).models.some((m) => m.provider === group)
  ) {
    refuse(t, t.providerInvalidGroup(group));
    return;
  }
  const parsed = connectionPatch(opts, t);
  if ("refusal" in parsed) {
    refuse(t, parsed.refusal);
    return;
  }
  const { patch } = parsed;
  if (Object.keys(patch).length === 0) {
    refuse(t, t.providerNothingToSet(group));
    return;
  }
  // The server's group routes refuse this too: Penguin Go's protocol is fixed.
  if (
    patch.client_type !== undefined &&
    fixedClientTypeRefuses(
      group,
      "group",
      patch.client_type,
      (await loadProjectConfig(root, opts.projectId)).providers?.[group]?.client_type,
    )
  ) {
    refuse(t, t.protocolFixed(providerInfo(group)?.label ?? group, fixedClientType(group)!));
    return;
  }
  // The group's models without a base URL of their own are all sent here, so a typo would
  // break every one of them at its next request: the check the server's group routes make.
  if (typeof patch.base_url === "string" && !isHttpUrl(patch.base_url.trim())) {
    refuse(t, t.providerInvalidBaseUrl(patch.base_url));
    return;
  }
  const before = await loadProjectConfig(root, opts.projectId);
  let cfg: ProjectConfig;
  try {
    cfg = await setProviderConnection(root, opts.projectId, group, patch);
  } catch (err) {
    refuse(t, err instanceof Error ? err.message : String(err));
    return;
  }
  // Models that keep a value of their own for a changed field are unaffected by it: say how
  // many, so a "why does this model still use the old key" never needs the file to answer. A
  // model whose own base URL is not on the group's endpoint never takes the group key
  // (groupKeyReaches), so a key change passes it by as well.
  const groupBaseUrl = cfg.providers?.[group]?.base_url;
  const rows = cfg.models.filter((m) => m.provider === group);
  const own = (value: string | undefined): boolean => (value ?? "").trim() !== "";
  const overriding = rows.filter(
    (m) =>
      (patch.api_key !== undefined &&
        (own(m.api_key) || !groupKeyReaches(m.base_url, groupBaseUrl))) ||
      (patch.base_url !== undefined && own(m.base_url)) ||
      (patch.client_type !== undefined && own(m.client_type)),
  ).length;
  process.stdout.write(`${t.providerSaved(group, overriding)}\n`);
  if (typeof patch.api_key === "string") {
    for (const line of groupKeySwitchLines(before, cfg, group, undefined, t)) {
      process.stdout.write(`${line}\n`);
    }
  }
  // A group of the user's own exists only through its models; one with none yet is either
  // about to get them or a typo, and either way the user should know.
  if (rows.length === 0 && providerInfo(group) === undefined) {
    process.stdout.write(`${t.providerNoModels(group)}\n`);
  }
}

/**
 * `model remove` without `--model-id`: drops the group's `[providers.<group>]` table, every
 * field of it, and leaves its models alone — the only way to delete models stays one pair at a
 * time. A group with no table is refused, pointing at `--model-id`.
 */
export async function removeGroupConnection(
  opts: { provider: string; projectId: string; root?: string },
  t: ConfigMessages,
): Promise<void> {
  const root = await resolveProjectRoot(opts.root);
  const group = String(opts.provider).trim();
  const before = await loadProjectConfig(root, opts.projectId);
  if (before.providers?.[group] === undefined) {
    refuse(t, t.providerNothingToRemove(group));
    return;
  }
  const cfg = await setProviderConnection(root, opts.projectId, group, {
    api_key: null,
    base_url: null,
    client_type: null,
  });
  const models = cfg.models.filter((m) => m.provider === group).length;
  process.stdout.write(`${t.providerRemoved(group, models)}\n`);
}
