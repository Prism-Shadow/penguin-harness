/** Match MMSP capabilities against the actual protocol and endpoint of a request. */
import { listSupportedModels, type SupportedModel } from "@prismshadow/mmsp";
import { CLIENT_CREDENTIALS, routedClientType } from "@prismshadow/mmsp/credentials";
import { sameEndpoint } from "../state/model-connection.js";

export { listSupportedModels, type SupportedModel };

const registry: SupportedModel[] = listSupportedModels();

/** The client a request to this model goes through, or undefined where nothing routes it. */
export function modelClientFor(modelId: string, clientType?: string): string | undefined {
  try {
    return routedClientType(modelId, clientType) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether a model's thinking is bound to what stood before it, so that it can't be sent back behind
 * anything else (`LLMInterface.thinkingBoundToPrefix`). Claude's is, over Anthropic's Messages API
 * ("preserved thinking"; its documentation lets every Claude model go without earlier thinking).
 * Other models behind that API may demand their thinking back, so the model has to be a Claude.
 * Anthropic's own client serves nothing else, whatever a cloud deployment is called.
 */
export function thinkingBoundToPrefix(modelId: string, clientType?: string): boolean {
  const client = modelClientFor(modelId, clientType);
  return (
    client === "anthropic-official" ||
    (client === "ant-messages" && modelId.toLowerCase().includes("claude"))
  );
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
  return registry.find(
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
