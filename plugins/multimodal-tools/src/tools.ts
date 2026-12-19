/**
 * The operations over the host: which model runs one in a Project, its request built and checked,
 * the run started. The CLI commands and the routes both go through here, so an operation behaves
 * the same whichever surface asked for it.
 */
import { routedClientType } from "@prismshadow/mmsp/credentials";
import type {
  ModelBindings,
  ModelRef,
  ModelRequests,
  ProjectModels,
  ProjectModelTable,
} from "./host.js";
import { videoOptionsFor, type VideoOptions } from "./video-options.js";
import { ToolError } from "./errors.js";
import { DEEPSEEK_TRANSCRIPTION_CLIENT, requireDeepSeekAudio } from "./deepseek-audio.js";
import {
  bindingOf,
  OPERATIONS,
  operationRequest,
  PACKAGE,
  resultOf,
  type Operation,
  type OperationInput,
} from "./operations.js";
import { Polish } from "./polish.js";
import { requireReferenceInput } from "./references.js";
import { ReadAloud } from "./read-aloud.js";
import { Runs, type Finished, type RunRecord } from "./runs.js";
import { TEXT_BINDING, textModel } from "./text-model.js";
import { ToolStore } from "./store.js";

/** One operation as `penguin tools list` shows it: the model it runs on in this Project. */
export interface OperationView {
  operation: Operation;
  title: { en: string; zh: string };
  /**
   * `binding`: a `[tools]` key; `vision`: the Project's vision model; `default`: text generation
   * with nothing bound, on the Project's default chat model (text-model.ts).
   */
  via: "binding" | "vision" | "default";
  model?: ModelRef;
  videoOptions?: VideoOptions;
}

const VISION_TITLE = { en: "Image understanding (the vision model)", zh: "图片理解（视觉模型）" };

export interface ToolsHost {
  requests: ModelRequests;
  bindings: ModelBindings;
  models: ProjectModels;
  /** The folder every Project's folder sits in (the host's layout). */
  root: string;
}

/** Resolve once against the same Project table for discovery and for a run with references. */
function routedModel(table: ProjectModelTable, model: ModelRef) {
  const row = table.models.find(
    (m) => m.provider === model.provider && m.modelId === model.modelId,
  );
  return {
    modelId: model.modelId,
    client: routedClientType(model.modelId, row?.effective.clientType),
    vision: row?.vision,
  };
}

export class Tools {
  readonly store: ToolStore;
  readonly runs: Runs;
  readonly polish: Polish;
  readonly readAloud: ReadAloud;

  constructor(private readonly host: ToolsHost) {
    this.store = new ToolStore(host.root);
    this.runs = new Runs(host.requests, this.store);
    this.polish = new Polish(host.requests, host.bindings, host.models, this.store);
    this.readAloud = new ReadAloud(
      host.requests,
      (projectId) => this.modelFor(projectId, "t2s"),
      this.store,
    );
  }

  /** The model an operation runs on in a Project; a 409 naming what to set when there is none. */
  async modelFor(projectId: string, op: Operation): Promise<ModelRef> {
    const key = bindingOf(op);
    if (key === undefined) {
      const { visionModel } = await this.host.models.getModels(projectId);
      if (visionModel === undefined) {
        throw new ToolError(
          409,
          "model_unbound",
          "This Project has no vision model: choose one in the model settings to read images.",
        );
      }
      return visionModel;
    }
    const model =
      key === TEXT_BINDING
        ? (await textModel(this.host.bindings, this.host.models, projectId))?.model
        : await this.host.bindings.get(projectId, key);
    if (model === undefined) {
      const title =
        (await this.host.bindings.list(projectId)).find(
          (b) => b.key === key && b.package === PACKAGE,
        )?.title.en ?? key;
      throw new ToolError(
        409,
        "model_unbound",
        key === TEXT_BINDING
          ? `No model is bound to ${title} and this Project has no default chat model: bind one, or set the default chat model, in the model settings.`
          : `No model is bound to ${title} in this Project: bind one in the model settings.`,
      );
    }
    return model;
  }

  /**
   * Builds, checks and starts one run; a 400, 409 or 415 before anything is sent. Reference images
   * are refused (409) when the model's row marks it without image input.
   */
  async start(
    projectId: string,
    sessionId: string | undefined,
    op: Operation,
    input: OperationInput,
  ): Promise<{ record: RunRecord; done: Promise<Finished> }> {
    const model = await this.modelFor(projectId, op);
    const hasReferences = input.references !== undefined && input.references.length > 0;
    const target =
      op === "s2t" || op === "t2v" || hasReferences
        ? routedModel(await this.host.models.getModels(projectId), model)
        : undefined;
    const { messages, config } = operationRequest(op, input, target);
    if (hasReferences) {
      requireReferenceInput(model, target?.vision, op === "t2v" ? "t2v" : "t2i");
    }
    if (
      op === "s2t" &&
      target?.client === DEEPSEEK_TRANSCRIPTION_CLIENT &&
      input.audio !== undefined
    ) {
      requireDeepSeekAudio(input.audio);
    }
    return this.runs.start({
      projectId,
      ...(sessionId !== undefined ? { sessionId } : {}),
      operation: op,
      result: resultOf(op),
      model,
      messages,
      config,
    });
  }

  /** Every operation with the model it runs on in the Project. */
  async operations(projectId: string): Promise<OperationView[]> {
    const [bindings, table] = await Promise.all([
      this.host.bindings.list(projectId),
      this.host.models.getModels(projectId),
    ]);
    return OPERATIONS.map((operation): OperationView => {
      const key = bindingOf(operation);
      if (key === undefined) {
        return {
          operation,
          title: VISION_TITLE,
          via: "vision",
          ...(table.visionModel !== undefined ? { model: table.visionModel } : {}),
        };
      }
      const binding = bindings.find((b) => b.key === key && b.package === PACKAGE);
      const title = binding?.title ?? { en: key, zh: key };
      if (
        key === TEXT_BINDING &&
        binding?.model === undefined &&
        table.defaultModel !== undefined
      ) {
        return { operation, title, via: "default", model: table.defaultModel };
      }
      const model = binding?.model;
      const videoOptions =
        operation === "t2v" && model !== undefined
          ? videoOptionsFor(routedModel(table, model))
          : undefined;
      return {
        operation,
        title,
        via: "binding",
        ...(videoOptions !== undefined ? { videoOptions } : {}),
        ...(model !== undefined ? { model } : {}),
      };
    });
  }
}
