/**
 * Choosing the Project's vision model from outside the models page: the model that reads images
 * for a model without vision, which image understanding (`penguin tools i2t`) also runs on.
 *
 * Uses `PATCH /models` so only `vision_model` changes under the server lock without resending
 * the table or racing concurrent model edits.
 */
import type { ModelRefDto, ModelsResponse } from "@prismshadow/penguin-server/api";
import * as api from "@prismshadow/penguin-web/internal";

export async function putVisionModel(
  projectId: string,
  model: ModelRefDto,
): Promise<ModelsResponse> {
  return api.patchModels(projectId, { op: "setVisionModel", visionModel: model });
}
