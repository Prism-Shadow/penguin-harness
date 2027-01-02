/** Match MMSP capabilities against the actual protocol and endpoint of a request. */
import { listSupportedModels, type SupportedModel } from "@prismshadow/mmsp";
import { CLIENT_CREDENTIALS, routedClientType } from "@prismshadow/mmsp/credentials";
import { sameEndpoint } from "../state/model-connection.js";

export { listSupportedModels, type SupportedModel };

let cachedRegistry: SupportedModel[] | undefined;
function getRegistry(): SupportedModel[] {
  return (cachedRegistry ??= listSupportedModels());
}

/** The client a request to this model goes through, or undefined where nothing routes it. */
export function modelClientFor(modelId: string, clientType?: string): string | undefined {
  try {
    return routedClientType(modelId, clientType) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * MMSP's registry row for a model on its routed client and endpoint (the row's own base URL,
 * else the client's environment or default endpoint): a gateway may answer differently from its
 * client under the same model id, so only a matching endpoint counts.
 */
export function registryModel(
  modelId: string,
  client: string,
  baseUrl?: string,
): SupportedModel | undefined {
  const credentials = CLIENT_CREDENTIALS[client];
  const endpoint =
    baseUrl || (credentials && process.env[credentials.baseUrlEnv]) || credentials?.defaultBaseUrl;
  if (endpoint === undefined) return undefined;
  return getRegistry().find(
    (r) => r.model === modelId && r.client === client && sameEndpoint(r.base_url, endpoint),
  );
}

/** A speech-to-text tool accepts audio too, but cannot take a conversation. */
export function acceptsChatAudio(row: SupportedModel | undefined): boolean {
  return (
    row !== undefined &&
    row.input_modalities.includes("Text") &&
    row.input_modalities.includes("Audio") &&
    row.output_modalities.includes("Text")
  );
}

export function registeredChatAudio(
  modelId: string,
  clientType?: string,
  baseUrl?: string,
): boolean {
  const client = modelClientFor(modelId, clientType);
  return client !== undefined && acceptsChatAudio(registryModel(modelId, client, baseUrl));
}
