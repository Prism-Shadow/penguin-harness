/**
 * The path an MMSP client adds to a custom base URL, shown inside the field so that a person knows
 * what the URL must serve. Checked against the MMSP 0.5.2 clients and their SDKs: Anthropic's adds
 * the whole /v1/messages; OpenAI's, DeepSeek's and MiniMax's add /responses; Google's own client
 * uses the Interactions API and the compatible one generateContent, whose path ends in the model's
 * id.
 */
import { CLIENT_PROTOCOLS, routedClientType, vendorClientType } from "../../model-catalog/index";

/**
 * An explicit protocol wins over the group; without one the id's vendor family decides, and while
 * the id is blank or of no known family, the group's own client.
 */
export function protocolPathForModel(provider: string, clientType: string, modelId = ""): string {
  const client =
    routedClientType(modelId.trim(), clientType.trim() || null) ?? vendorClientType(provider);
  return (client !== undefined ? CLIENT_PROTOCOLS[client]?.path : undefined) ?? "/chat/completions";
}
