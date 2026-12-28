/**
 * Handing this server's Projects, and their Model config, to a machine they were given to.
 *
 * An Agent running over there calls the model endpoint from over there, so that machine
 * needs the credential. Without this, picking a model here and starting the Session there
 * fails with "Model is not in the Project config".
 *
 * The key travels inside the tunnel to the machine's own `PUT /models`, which writes it to
 * `.project_config.toml` at mode 0600 — whoever can run this already has ssh to that machine
 * and can read that file. An ordinary authenticated call rather than a far-side script: the
 * endpoint validates, invalidates cached runtimes and tells open tabs.
 *
 * MERGED, NOT REPLACED. `PUT /models` is a whole-table replace, so every remote-only entry is
 * re-sent — WITHOUT `apiKey`, since omitting it keeps the stored value and a GET reports keys
 * masked. Ours win on a collision. The groups' connections (`[providers.<id>]`) travel in the
 * same PUT's `providers`, which the far side merges per group and per field: a value we hold
 * replaces theirs, and one we do not hold is left as it is there.
 *
 * A key on one of our models that moves to its group, or gives way to the group's, leaves the copy
 * an earlier sync wrote on the machine's model. That copy is cleared where it is ours as far as a
 * masked key tells (isOurCopy); any other key a machine's model has of its own stays, and the
 * outcome names the model (`ownKeys`), since it goes on using that key whatever is set here.
 *
 * The tool-model bindings (`[tools]`) travel in the same PUT, as a whole table: the machine's
 * bindings follow ours exactly, so a binding cleared here is cleared there, and one whose model the
 * sent table lacks is not sent. A machine on a build without bindings ignores the field.
 *
 * A value this server takes from its own environment (an API key, a base URL) is not in the
 * config and so never travels; `envSourced` names each one, for the sync to say so.
 */
import type {
  ModelInfo,
  ModelUpdateEntry,
  ModelsResponse,
  ModelsUpdateRequest,
  ProviderConnectionUpdate,
} from "@prismshadow/penguin-library-model";
import type { MachineApi } from "./machine-api.js";
import { answeredWhenAsked } from "./answer-reason.js";
import {
  effectiveConnection,
  groupKeyReaches,
  pricingRatesOf,
  providerConnectionShape,
} from "@prismshadow/penguin-core";
import { maskApiKey } from "@prismshadow/penguin-library-http/mask";
import { catalogEntryFor } from "@prismshadow/penguin-library-model/model-catalog/catalog";
import { modelEnvironment } from "@prismshadow/penguin-library-model/model-catalog/env-keys";
import type { ModelEntry, ModelRef, ProviderTable } from "@prismshadow/penguin-core";
import type { ModelRefDto } from "@prismshadow/penguin-library-agent-api";

/** This side's half of the merge: a Project's configured models and groups, keys in plaintext. */
export interface LocalModels {
  models: ModelEntry[];
  /** The groups' connections (`[providers.<id>]`); absent = none. */
  providers?: ProviderTable;
  defaultModel?: ModelRef;
  visionModel?: ModelRef;
  /** The tool-model bindings (`[tools]`), by key; absent = none. */
  toolModels?: Record<string, ModelRef>;
  /** Display name, so a Project created on the machine reads as the same Project it is. */
  name?: string;
}

/** What a sync did, in the words the connect log shows. */
export type ModelSyncOutcome =
  | {
      kind: "synced";
      /** Projects whose model table was written on that machine (empty = nothing needed it). */
      projects: string[];
      /** Of those, the ones this sync had to create over there first. */
      created: string[];
      /**
       * Projects the machine would not take, each with its own reason — a refusal is an
       * answer about ONE Project's boundary, and the Projects after it still get theirs.
       */
      refused: { projectId: string; detail: string }[];
      /** Entries of ours the machine would not take; the rest of their table still went. */
      skipped: SkippedModel[];
      /** Entries of ours without a key of their own here that have one on the machine, and keep it. */
      ownKeys: { projectId: string; provider: string; modelId: string }[];
    }
  | { kind: "failed"; detail: string };

/** An entry of ours a machine refused by name, with the machine's code and words for why. */
export interface SkippedModel {
  projectId: string;
  provider: string;
  modelId: string;
  code: string;
  reason: string;
  /** One of this server's built-in models, refused as not addable: the machine's build lacks it. */
  builtInHere?: true;
}

/**
 * Whether a refusal says the machine's build is behind rather than that the entry was added by
 * hand: `model_not_addable` is a group that takes its built-in models only meeting an id that is
 * not one of them, so for an id that IS one of this server's built-in models in that group, the
 * machine's catalog is the one that does not list it.
 */
function builtInHere(refused: { provider: string; modelId: string; code: string }): boolean {
  return (
    refused.code === "model_not_addable" &&
    catalogEntryFor(refused.provider, refused.modelId.trim()) !== undefined
  );
}

/**
 * The entry a refused PUT names, from the error's `details` (`model_not_addable`,
 * `model_not_routable`, a Penguin Go row's `penguin_go_protocol_fixed`): structured, never read
 * off the message, which is prose. Null for a refusal that names no entry.
 */
function refusedEntry(
  text: string,
): { provider: string; modelId: string; code: string; reason: string } | null {
  try {
    const error = (
      JSON.parse(text) as {
        error?: { code?: unknown; message?: unknown; details?: Record<string, unknown> };
      }
    ).error;
    const provider = error?.details?.provider;
    const modelId = error?.details?.modelId;
    if (typeof provider !== "string" || typeof modelId !== "string") return null;
    return {
      provider,
      modelId,
      code: typeof error?.code === "string" ? error.code : "",
      reason: typeof error?.message === "string" ? error.message : "",
    };
  } catch {
    return null;
  }
}

/** Entry key: the `(provider, model_id)` pair, joined by a byte neither half can contain. */
const refKey = (provider: string, modelId: string): string => `${provider}\u0000${modelId}`;

/** How a machine reported a key right after a sync wrote it: its mask and when it was stored. */
export interface SentKey {
  masked: string;
  createdAt: string;
}

/**
 * The keys syncs wrote on one machine's models, by Project and entry, for the next sync to tell a
 * copy of ours from a key typed over there. Filled in by syncModelsToMachine; holds no key.
 */
export type SentKeys = Map<string, SentKey>;

const sentKey = (projectId: string, entry: { provider: string; model_id: string }): string =>
  `${projectId}\u0000${refKey(entry.provider, entry.model_id)}`;

type RemoteCredential = ModelInfo["credential"];

const credentialThere = (entry: ModelEntry, remote: ModelsResponse): RemoteCredential =>
  remote.models.find((info) => info.provider === entry.provider && info.modelId === entry.model_id)
    ?.credential;

/**
 * Whether the key the machine's model has of its own is a copy of ours that our group's key now
 * stands in for, so it may be cleared: it is the key our group holds (by mask, which is all a
 * machine reports; `***` shows nothing and proves nothing), or the very one a sync wrote there,
 * stored at the same moment. Only where our group's key will reach the row over there, so no row
 * is left without one.
 */
function isOurCopy(
  entry: ModelEntry,
  theirs: NonNullable<RemoteCredential>,
  local: LocalModels,
  remote: ModelsResponse,
  sent: SentKey | undefined,
): boolean {
  const group = local.providers?.[entry.provider];
  if (group?.api_key === undefined || remote.providers === undefined) return false;
  const mask = maskApiKey(group.api_key);
  return (
    ((mask !== "***" && theirs.apiKeyMasked === mask) ||
      (sent !== undefined &&
        theirs.createdAt === sent.createdAt &&
        theirs.apiKeyMasked === sent.masked)) &&
    groupKeyReaches(
      entry.base_url ?? theirs.baseUrl,
      group.base_url ?? remote.providers[entry.provider]?.baseUrl,
    )
  );
}

/** One of ours, with its credential — the whole point of the exercise. */
function fromLocal(entry: ModelEntry): ModelUpdateEntry {
  return {
    provider: entry.provider,
    modelId: entry.model_id,
    ...(entry.display_name !== undefined ? { displayName: entry.display_name } : {}),
    ...(entry.context_window !== undefined ? { contextWindow: entry.context_window } : {}),
    ...(entry.client_type !== undefined ? { clientType: entry.client_type } : {}),
    ...(entry.vision !== undefined ? { vision: entry.vision } : {}),
    ...(entry.max_tokens !== undefined ? { maxTokens: entry.max_tokens } : {}),
    ...(entry.fast_mode === true ? { fastMode: true } : {}),
    ...(entry.thinking_levels !== undefined ? { thinkingLevels: entry.thinking_levels } : {}),
    ...(entry.pricing !== undefined ? { pricing: pricingRatesOf(entry.pricing) } : {}),
    // An entry with no inline key authenticates from THIS machine's environment
    // (ANTHROPIC_API_KEY and friends), and an environment variable is not ours to carry
    // anywhere. Omitted rather than cleared: the machine may have its own value for the same
    // pair, and destroying it would be worse than leaving it.
    ...(entry.api_key !== undefined && entry.api_key !== "" ? { apiKey: entry.api_key } : {}),
    ...(entry.base_url !== undefined ? { baseUrl: entry.base_url } : {}),
  };
}

/**
 * One of theirs, carried across the whole-table replace untouched.
 *
 * No `apiKey` — see the header: omitting it is what preserves the key already on that
 * machine. Every other field a GET reports is the row's own (`vision` is the file's
 * annotation, `clientType` and `credential.baseUrl` the row's own values), so the row
 * round-trips as stored; a display name equal to the catalog's label is not written down.
 */
function fromRemote(info: ModelInfo): ModelUpdateEntry {
  return {
    provider: info.provider,
    modelId: info.modelId,
    ...(info.displayName !== undefined ? { displayName: info.displayName } : {}),
    ...(info.contextWindow !== undefined ? { contextWindow: info.contextWindow } : {}),
    ...(info.clientType !== undefined ? { clientType: info.clientType } : {}),
    ...(info.vision !== undefined ? { vision: info.vision } : {}),
    ...(info.maxTokens !== undefined ? { maxTokens: info.maxTokens } : {}),
    ...(info.fastMode === true ? { fastMode: true } : {}),
    ...(info.thinkingLevels !== undefined ? { thinkingLevels: info.thinkingLevels } : {}),
    ...(info.pricing !== undefined ? { pricing: info.pricing } : {}),
    ...(info.credential?.baseUrl !== undefined ? { baseUrl: info.credential.baseUrl } : {}),
  };
}

/**
 * One of our groups' connections, as the far side's PUT merges it: the fields we hold, key in
 * plaintext. An absent field is omitted, never cleared — the machine may hold its own.
 */
function providerFromLocal(connection: ProviderTable[string]): ProviderConnectionUpdate {
  return {
    ...(connection.base_url !== undefined ? { baseUrl: connection.base_url } : {}),
    ...(connection.client_type !== undefined ? { clientType: connection.client_type } : {}),
    ...(connection.api_key !== undefined ? { apiKey: connection.api_key } : {}),
  };
}

/**
 * The table to PUT on a machine: ours, plus everything of theirs we are not replacing.
 *
 * Callers must not reach here with an empty local table — a whole-table replace built from
 * one would delete every model that machine has (syncModelsToMachine is what guards it).
 * `wroteBefore` answers what an earlier sync wrote on a model there, if one is known to have.
 */
export function planModelSync(
  local: LocalModels,
  remote: ModelsResponse,
  wroteBefore: (entry: ModelEntry) => SentKey | undefined = () => undefined,
): ModelsUpdateRequest {
  const ours = new Set(local.models.map((entry) => refKey(entry.provider, entry.model_id)));
  const models: ModelUpdateEntry[] = [
    ...local.models.map((entry) => {
      const update = fromLocal(entry);
      const theirs = credentialThere(entry, remote);
      return update.apiKey === undefined &&
        theirs?.apiKeyMasked !== undefined &&
        isOurCopy(entry, theirs, local, remote, wroteBefore(entry))
        ? { ...update, clearApiKey: true }
        : update;
    }),
    ...remote.models
      .filter((info) => !ours.has(refKey(info.provider, info.modelId)))
      .map(fromRemote),
  ];
  // The pointers follow ours. A Project with this id on that machine IS this Project — that
  // is what giving the machine to it meant — and a default pointing somewhere else is how a
  // Session started without an explicit model quietly runs on the wrong one. Only ever set to
  // a pair in the table being sent; one we cannot satisfy is left as theirs, since omitting
  // the field is what keeps it.
  const follow = (ref: ModelRef | undefined): ModelRefDto | undefined =>
    ref !== undefined && ours.has(refKey(ref.provider, ref.model_id))
      ? { provider: ref.provider, modelId: ref.model_id }
      : undefined;
  const defaultModel = follow(local.defaultModel);
  const visionModel = follow(local.visionModel);
  // The bindings follow ours as a whole table — absent keys are unbound over there too — limited
  // to models in the table being sent, theirs included, which the PUT requires of each. Sent only
  // when there is something to say: a binding of ours, or one of theirs to clear.
  const sent = new Set(models.map((entry) => refKey(entry.provider, entry.modelId)));
  const toolModels = Object.fromEntries(
    Object.entries(local.toolModels ?? {})
      .filter(([, ref]) => sent.has(refKey(ref.provider, ref.model_id)))
      .map(([key, ref]) => [key, { provider: ref.provider, modelId: ref.model_id }] as const),
  );
  const providers = Object.fromEntries(
    Object.entries(local.providers ?? {})
      .map(([id, connection]) => [id, providerFromLocal(connection)] as const)
      .filter(([, update]) => Object.keys(update).length > 0),
  );
  return {
    models,
    ...(defaultModel !== undefined ? { defaultModel } : {}),
    ...(visionModel !== undefined ? { visionModel } : {}),
    ...(Object.keys(toolModels).length > 0 || Object.keys(remote.toolModels ?? {}).length > 0
      ? { toolModels }
      : {}),
    ...(Object.keys(providers).length > 0 ? { providers } : {}),
  };
}

/** How many times a Project the machine is still provisioning is asked after (see syncModelsToMachine). */
const PROVISIONING_ASKS = 30;

/** An error answer's code, or null when the text is not one. */
function errorCode(text: string): string | null {
  try {
    const code = (JSON.parse(text) as { error?: { code?: unknown } }).error?.code;
    return typeof code === "string" ? code : null;
  } catch {
    return null;
  }
}

/**
 * The Project as the machine lists it once it is listed: asked again after each pause, at most
 * PROVISIONING_ASKS times. Undefined when it never is, or the machine stops answering the list.
 */
async function listedSoon(
  api: MachineApi,
  projectId: string,
  pause: () => Promise<void>,
): Promise<{ projectId: string; name?: string } | undefined> {
  for (let ask = 0; ask < PROVISIONING_ASKS; ask += 1) {
    await pause();
    const listed = await api.request("GET", "/api/projects");
    if (listed.status !== 200) return undefined;
    const found = projectsIn(listed.text).find((entry) => entry.projectId === projectId);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** The Projects that machine has, with their names, narrowed from its own answer (it may be an older build). */
function projectsIn(text: string): Array<{ projectId: string; name?: string }> {
  const body: unknown = JSON.parse(text);
  if (body === null || typeof body !== "object") return [];
  const list = (body as { projects?: unknown }).projects;
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry) => {
    if (entry === null || typeof entry !== "object") return [];
    const { projectId, name } = entry as { projectId?: unknown; name?: unknown };
    if (typeof projectId !== "string") return [];
    return [typeof name === "string" ? { projectId, name } : { projectId }];
  });
}

/** The table a PUT answered with; an empty one for an answer that holds none. */
function modelsIn(text: string): ModelsResponse {
  try {
    const body = JSON.parse(text) as Partial<ModelsResponse> | null;
    return { providers: {}, models: Array.isArray(body?.models) ? body.models : [] };
  } catch {
    return { providers: {}, models: [] };
  }
}

/** One value a model entry takes from this server's environment rather than from its config. */
export interface EnvSourced {
  provider: string;
  modelId: string;
  /** The variable's name: a key's (`OPENAI_API_KEY`) or a base URL's (`OPENAI_BASE_URL`). */
  variable: string;
}

/**
 * The values a Project's models take from this server's environment, which no sync can carry:
 * the config is all it sends. MMSP decides what each row reads (the catalog's modelEnvironment,
 * on the row's effective connection — its own values, then its group's):
 *
 * - with no key in the file, it authenticates with its routed client's `*_API_KEY` — only for no
 *   base URL or the client's own default endpoint, and when that variable is set here;
 * - with a key, from the file or from here, and no base URL in the file, it goes where the
 *   client's `*_BASE_URL` points, when that is set here.
 *
 * A variable that is not set here is not listed: the row does not run here either.
 */
export function envSourced(
  local: Pick<LocalModels, "models" | "providers">,
  env: Readonly<Record<string, string | undefined>>,
): EnvSourced[] {
  const set = (name: string) => (env[name]?.trim() ?? "") !== "";
  const found: EnvSourced[] = [];
  for (const entry of local.models) {
    const own = {
      provider: entry.provider,
      modelId: entry.model_id,
      clientType: entry.client_type,
      baseUrl: entry.base_url,
      apiKey: entry.api_key,
    };
    const group = providerConnectionShape(local.providers?.[entry.provider]);
    const { apiKeyEnv, baseUrlEnv } = modelEnvironment(own, group);
    const add = (variable: string) =>
      found.push({ provider: entry.provider, modelId: entry.model_id, variable });
    let keyed = effectiveConnection(own, group).apiKey !== undefined;
    if (apiKeyEnv !== undefined && set(apiKeyEnv)) {
      add(apiKeyEnv);
      keyed = true;
    }
    if (keyed && baseUrlEnv !== undefined && set(baseUrlEnv)) add(baseUrlEnv);
  }
  return found;
}

/**
 * Gives a machine the Projects it was given to, and the models they need.
 *
 * `projects` is the entitlement, and it is the ONLY input that decides what is written: a
 * machine belongs to the Projects that adopted it, and a Project that does not use it has no
 * business putting its keys on it.
 *
 * A Project missing over there is CREATED, with the same id. That is the point of an id being
 * stable: the Project on that machine is not a lookalike, it is this Project, and a Session
 * started on that machine sends this id for it to resolve. Creating it is not this server
 * inventing workspaces on a stranger's host — the host was handed to this Project, and a
 * machine that cannot answer for the Project that owns it is a machine that cannot run
 * anything for it.
 *
 * A creation that is REFUSED is reported and that Project is skipped: the machine saying no
 * (an id already taken by someone else's Project, a shape it will not accept) is an answer
 * about a boundary, and writing models around it is not this function's call to make. Skipped
 * means exactly that — the Projects after it are still written. Only the machine being
 * unreachable, or refusing to say what Projects it has, fails the sync as a whole.
 *
 * An ENTRY the machine refuses by name (a hand-added model in a group that carries only its
 * built-in ones there) is skipped and reported, and the rest of that Project's table is
 * written; a table refused without naming an entry is that Project's refusal, as above. One
 * that is a built-in model HERE is marked `builtInHere`: what the machine lacks is a newer build.
 *
 * One refusal is not a boundary but a moment: a machine on its first boot answers requests while
 * it is still provisioning its own `default_project` — the directory is there, so a creation is
 * refused as taken, and the Project is not listed yet, so nothing else about it answers. The
 * first sync after an install lands in exactly that window. So a creation refused as taken waits
 * for the Project to be listed (PROVISIONING_ASKS asks, `pause` apart) and then goes on as for a
 * Project that was there; one still not listed after that is refused as before.
 */
export async function syncModelsToMachine(opts: {
  api: MachineApi;
  /** This side's table for a Project, or null when it has no config for it. */
  loadLocal: (projectId: string) => Promise<LocalModels | null>;
  /** The Projects entitled to this machine — nothing outside this list is touched. */
  projects: string[];
  /**
   * What earlier syncs wrote on this machine's models, updated here; without it, only a copy of
   * the key a group still holds is known for ours.
   */
  sentKeys?: SentKeys;
  /** The wait between two asks for a Project the machine is still provisioning (tests pass none). */
  pause?: () => Promise<void>;
}): Promise<ModelSyncOutcome> {
  const pause = opts.pause ?? (() => new Promise<void>((resolve) => setTimeout(resolve, 1000)));
  let theirs: Array<{ projectId: string; name?: string }>;
  try {
    const listed = await opts.api.request("GET", "/api/projects");
    if (listed.status !== 200) {
      return { kind: "failed", detail: answeredWhenAsked(listed, "its projects") };
    }
    theirs = projectsIn(listed.text);
  } catch (err) {
    return { kind: "failed", detail: err instanceof Error ? err.message : String(err) };
  }

  const synced: string[] = [];
  const created: string[] = [];
  const refused: { projectId: string; detail: string }[] = [];
  const skipped: SkippedModel[] = [];
  const ownKeys: { projectId: string; provider: string; modelId: string }[] = [];
  const sentKeys: SentKeys = opts.sentKeys ?? new Map();
  for (const projectId of opts.projects) {
    const local = await opts.loadLocal(projectId);
    // Nothing configured here is not a reason to touch their table: a replace built from an
    // empty local list would delete every model they have. It is also not a reason to create
    // the Project — an empty shell is not worth a directory on someone's machine. A group
    // connection is something configured, though: a key held once for a group of presets
    // travels with no row beside it.
    if (
      local === null ||
      (local.models.length === 0 && Object.keys(local.providers ?? {}).length === 0)
    ) {
      continue;
    }
    const path = `/api/projects/${encodeURIComponent(projectId)}/models`;
    let there = theirs.find((entry) => entry.projectId === projectId);
    try {
      if (there === undefined) {
        const made = await opts.api.request("POST", "/api/projects", {
          projectId,
          ...(local.name !== undefined && local.name !== "" ? { name: local.name } : {}),
        });
        if (made.status >= 200 && made.status < 300) created.push(projectId);
        else if (made.status === 409 && errorCode(made.text) === "project_exists") {
          there = await listedSoon(opts.api, projectId, pause);
          if (there === undefined) {
            refused.push({
              projectId,
              detail: `it refused to create ${projectId}: ${made.status} ${made.text.slice(0, 200)}`,
            });
            continue;
          }
        } else {
          refused.push({
            projectId,
            detail: `it refused to create ${projectId}: ${made.status} ${made.text.slice(0, 200)}`,
          });
          continue;
        }
      }
      // The name follows ours, as the models do: a rename here is a rename there. Refused, it
      // is said, and the models still go. A Project created just now already has ours.
      if (
        there !== undefined &&
        local.name !== undefined &&
        local.name !== "" &&
        local.name !== there.name
      ) {
        const renamed = await opts.api.request(
          "PATCH",
          `/api/projects/${encodeURIComponent(projectId)}`,
          { name: local.name },
        );
        if (renamed.status < 200 || renamed.status >= 300) {
          refused.push({
            projectId,
            detail: `it refused the name of ${projectId}: ${renamed.status} ${renamed.text.slice(0, 200)}`,
          });
        }
      }
      const current = await opts.api.request("GET", path);
      if (current.status !== 200) {
        refused.push({
          projectId,
          detail: answeredWhenAsked(current, `the models of ${projectId}`),
        });
        continue;
      }
      const remote = JSON.parse(current.text) as ModelsResponse;
      // A whole-table PUT refused for one entry writes nothing at all. A refusal that names an
      // entry of ours drops that entry and sends the rest again — at most once per entry, since
      // each round has one fewer; a pointer to a dropped entry is not sent (planModelSync sends
      // only pointers into the table it sends), so the machine keeps its own.
      let entries = local.models;
      const planned = () =>
        planModelSync({ ...local, models: entries }, remote, (entry) =>
          sentKeys.get(sentKey(projectId, entry)),
        );
      let plan = planned();
      let wrote = await opts.api.request("PUT", path, plan);
      while (wrote.status < 200 || wrote.status >= 300) {
        const named = refusedEntry(wrote.text);
        const at =
          named === null
            ? -1
            : entries.findIndex(
                (entry) => entry.provider === named.provider && entry.model_id === named.modelId,
              );
        if (named === null || at === -1) break;
        skipped.push({ projectId, ...named, ...(builtInHere(named) ? { builtInHere: true } : {}) });
        entries = entries.filter((_, index) => index !== at);
        plan = planned();
        wrote = await opts.api.request("PUT", path, plan);
      }
      if (wrote.status < 200 || wrote.status >= 300) {
        refused.push({
          projectId,
          detail: `it refused the models of ${projectId}: ${wrote.status} ${wrote.text.slice(0, 200)}`,
        });
        continue;
      }
      synced.push(projectId);
      const stored = modelsIn(wrote.text);
      // The plan's first entries are ours, in our order.
      for (const [index, entry] of entries.entries()) {
        const update = plan.models[index]!;
        if (update.apiKey !== undefined) {
          const { apiKeyMasked: masked, createdAt } = credentialThere(entry, stored) ?? {};
          if (masked !== undefined && createdAt !== undefined) {
            sentKeys.set(sentKey(projectId, entry), { masked, createdAt });
          }
        } else if (
          update.clearApiKey !== true &&
          credentialThere(entry, remote)?.apiKeyMasked !== undefined
        ) {
          ownKeys.push({ projectId, provider: entry.provider, modelId: entry.model_id });
        }
      }
    } catch (err) {
      // Not a refusal: the channel itself gave out. Nothing after it would fare better.
      return { kind: "failed", detail: err instanceof Error ? err.message : String(err) };
    }
  }
  return { kind: "synced", projects: synced, created, refused, skipped, ownKeys };
}
