/**
 * What MMSP knows about a configured model: the client a request to it is routed to, and the
 * input and output modalities for that route. A tool-model binding's `accepts`
 * reads both (tool-model-bindings.ts), so a plugin judges a model by what goes in and
 * comes out of it without carrying a copy of MMSP's registry.
 */
import {
  acceptsChatAudio,
  listSupportedModels,
  modelClientFor,
  registryModel,
  type SupportedModel,
} from "@prismshadow/penguin-core/model-registry";
import { sameEndpoint } from "@prismshadow/penguin-core/model-connection";
import { catalogEntryFor, PENGUIN_GO_BASE_URL } from "./model-catalog/catalog.js";

/** A model as MMSP sees it; every field absent when MMSP knows nothing of it. */
export interface ModelModalities {
  /** The MMSP client a request goes to (`openai-image`, `google-official` …). */
  client?: string;
  /** What the registry says the model takes and returns on that client (`Text`, `Image` …). */
  input?: string[];
  output?: string[];
  /** A Google audio-to-text conversation on the actual registered endpoint and protocol. */
  audioTranscription?: boolean;
}

let cachedRegistry: SupportedModel[] | undefined;
function getRegistry(): SupportedModel[] {
  return (cachedRegistry ??= listSupportedModels());
}

/** Only a registered relay inherits the official Gemini modalities. */
function registeredModalities(modelId: string, client: string, baseUrl?: string) {
  const exact = registryModel(modelId, client, baseUrl);
  let chat: SupportedModel | undefined = exact;
  if (exact?.client === "mmsp" && sameEndpoint(exact.base_url, PENGUIN_GO_BASE_URL)) {
    chat =
      getRegistry().find((row) => row.model === modelId && row.client === "google-official") ??
      exact;
  } else if (!exact && client === "google-official" && baseUrl) {
    // OpenCode Go serves Interactions on the endpoint MMSP lists under Google GenAI.
    const preset = catalogEntryFor("opencode-go", modelId);
    if (preset?.clientType === client && preset.baseUrl && sameEndpoint(preset.baseUrl, baseUrl)) {
      chat = registryModel(modelId, "google-genai", baseUrl);
    }
  }
  return { exact, chat };
}

/** Both the models API and the session host use the actual connection, never a saved flag. */
export function supportsChatAudio(modelId: string, clientType?: string, baseUrl?: string): boolean {
  const client = modelClientFor(modelId, clientType);
  return (
    client !== undefined && acceptsChatAudio(registeredModalities(modelId, client, baseUrl).chat)
  );
}

/** A proxy may have a narrower modality set than another route for the same model ID. */
export function modelModalities(
  modelId: string,
  clientType?: string,
  baseUrl?: string,
): ModelModalities {
  const client = modelClientFor(modelId, clientType);
  if (client === undefined) return {};
  const { exact, chat } = registeredModalities(modelId, client, baseUrl);
  // Tool bindings allow forwarding servers. This fallback cannot enable chat audio.
  const listed =
    chat ??
    getRegistry().find((row) => row.model === modelId && row.client === client) ??
    (client === "mmsp" ? getRegistry().find((row) => row.model === modelId) : undefined);
  return {
    client,
    ...(listed && { input: [...listed.input_modalities], output: [...listed.output_modalities] }),
    ...((client === "google-official" || client === "google-genai") && {
      audioTranscription:
        exact?.input_modalities.includes("Audio") === true &&
        exact.output_modalities.length === 1 &&
        exact.output_modalities[0] === "Text",
    }),
  };
}
