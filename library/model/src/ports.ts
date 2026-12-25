/**
 * The ports the model routes need from the server's assembly. The routes speak only model
 * vocabulary; the shapes here are what they take as constructor deps, and the server's own
 * mechanisms satisfy them structurally (its `Access`, its `ProjectConfigStore`, the
 * runtime's `ChannelHub` and `SessionManager`, the machines' service). This package must
 * not import the project package — it sits below it in the workspace graph — so the ports
 * are declared, the assembly binds them.
 *
 * The member sets are deliberately whole-method rather than one-call snippets: the wider
 * `ModelRouteAccess` (both checks, not just the one a route calls) keeps the port honest
 * about being the server's access decision, without naming a package this one cannot see.
 */

import type { ModelRefDto } from "@prismshadow/penguin-library-agent-api";
import type {
  EndpointModelListRequest,
  EndpointModelListResponse,
  ModelProtocolDetectRequest,
  ModelProtocolDetectResponse,
  ModelTestRequest,
  ModelTestResponse,
  ModelVisionDetectRequest,
  ModelVisionDetectResponse,
  ModelAudioDetectRequest,
  ModelAudioDetectResponse,
  ModelsResponse,
  ModelsUpdateRequest,
  PresetSyncMode,
  PresetSyncResponse,
  ProviderConnectionResponse,
  ProviderConnectionUpdate,
} from "./model.js";
import type { ToolModelTestRequest, ToolModelTestSubject } from "./tool-model-bindings.js";

/** Project row shape returned by `Access.requireProjectOwner` (matches `library/project`'s `ProjectRow`). */
export interface ModelProjectRow {
  projectId: string;
  ownerUserId: string;
  createdAt: string;
}

/** Project access result returned by `Access.requireProjectAccess` (matches `ProjectRow & { role }`). */
export interface ModelProjectAccess extends ModelProjectRow {
  role: "owner" | "member";
}

/** Who may see or change a Project's model config (the server's `Access` satisfies this). */
export interface ModelRouteAccess {
  requireProjectAccess(userId: string, projectId: string): ModelProjectAccess;
  requireProjectOwner(userId: string, projectId: string): ModelProjectRow;
}

/** Live-unlock server event emitted when a Project's credentials change. */
export interface CredentialsUpdatedEvent {
  readonly type: "credentials_updated";
}

/**
 * A Project's tool-model bindings changed (`PATCH …/models/tool-bindings`): tabs that show
 * them, or offer a tool that needs one, read `GET …/models/tool-bindings` again. On the user
 * channel of everyone who can see the Project.
 */
export type ToolBindingsChangedEvent = { type: "tool_bindings_changed"; projectId: string };

/** Published channel event shape (structural twin of `library/session`'s `ChannelEvent`). */
export interface ModelChannelEvent {
  id: string;
  event?: string;
  data: string;
}

/** What a channel the live-unlock notice reaches looks like (the runtime's `ChannelHub`). */
export interface ModelRouteChannels {
  peek(
    sessionId: string,
  ): { publish(event: CredentialsUpdatedEvent, stream?: string): ModelChannelEvent } | undefined;
}

/** Invalidates a Project's cached runtimes (the runtime's `SessionManager`). */
export interface ModelRouteRuntimes {
  invalidateProjectRuntimes(projectId: string): void;
}

/** Pushes a Project's config to every connected machine it uses (the machines' service). */
export interface ModelRouteMachines {
  syncConfigEverywhere(projectId: string): Promise<void>;
}

/** The Sessions of a Project, as the live-unlock notice addresses them (`SessionIndex`). */
export interface ModelRouteSessions {
  listByProject(projectId: string): { sessionId: string }[];
}

/** The Project's model config, as the routes read and write it (`ProjectConfigStore`). */
export interface ModelRouteConfigStore {
  /** The Project's config table as stored, compared around a write; a store without it counts every write as one the runtimes must follow. */
  readRaw?(projectId: string): Promise<Record<string, unknown>>;
  getModels(projectId: string): Promise<ModelsResponse>;
  updateModels(projectId: string, req: ModelsUpdateRequest): Promise<ModelsResponse>;
  setProviderConnection(
    projectId: string,
    provider: string,
    patch: ProviderConnectionUpdate,
  ): Promise<ProviderConnectionResponse>;
  syncPresets(projectId: string, mode: PresetSyncMode): Promise<PresetSyncResponse>;
  setDefaultModelRef(
    projectId: string,
    ref: ModelRefDto,
    useConnectDefaults?: boolean,
  ): Promise<ModelRefDto>;
  testModel(
    projectId: string,
    req: ModelTestRequest,
    testRequestFor?: (model: ToolModelTestSubject) => ToolModelTestRequest | undefined,
  ): Promise<ModelTestResponse>;
  detectProtocol(
    projectId: string,
    req: ModelProtocolDetectRequest,
  ): Promise<ModelProtocolDetectResponse>;
  listEndpointModels(req: EndpointModelListRequest): Promise<EndpointModelListResponse>;
  detectVision(
    projectId: string,
    req: ModelVisionDetectRequest,
  ): Promise<ModelVisionDetectResponse>;
  detectAudio(projectId: string, req: ModelAudioDetectRequest): Promise<ModelAudioDetectResponse>;
  getGroupBalanceKey(projectId: string, provider: string): Promise<string | undefined>;
}
