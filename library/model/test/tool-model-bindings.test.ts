/**
 * Tool-model bindings at the service level: which declarations stand, and what
 * `toolModelBindingsOver` does over a Project config store's tool-model face.
 *
 * - Declarations a package cannot stand behind are dropped: no plugin behind the module, a key
 *   that is not a binding key, a key an earlier package already declared.
 * - A binding judges a model by the MMSP client it is routed to and the modalities MMSP's
 *   registry lists for it, as well as by its pair and vision mark; the candidates are the
 *   configured models it accepts, as the pair only.
 * - `set` writes through the store's port: an undeclared key is a 404, a model the binding
 *   does not accept a 400, the store's own refusals pass through in its words, null unbinds,
 *   and the answer is the list.
 *
 * The routes and the plugin-driven server cases (the owner gate, the config file's `[tools]`
 * line, rename-follows and restore-clears) mount the full server app and stay with the server
 * suite.
 */
import { describe, expect, it } from "vitest";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { ModelInfo, ModelsResponse } from "../src/model.js";
import type { ModelRefDto } from "@prismshadow/penguin-library-http/model-ref";
import { toolModelBindingsOver, validBindings } from "../src/tool-model-bindings.js";
import type {
  DeclaredBinding,
  ToolModelBindingsConfig,
  ToolModelCandidate,
} from "../src/tool-model-bindings.js";

describe("which declarations stand", () => {
  const code = { accepts: () => true };
  const title = { en: "", zh: "" };
  it("drops a module no plugin is behind, a bad key, and a key declared earlier", () => {
    const warnings: string[] = [];
    const kept = validBindings(
      [
        { id: "a.t2i", from: "A", key: "t2i", title, code },
        { id: "x.t2i", from: "Orphan", key: "t2s", title, code },
        { id: "a.bad", from: "A", key: "Not A Key", title, code },
        { id: "b.t2i", from: "B", key: "t2i", title, code },
        { id: "b.s2t", from: "B", key: "s2t", title, code },
      ],
      (module) => ({ A: "@a/tools", B: "@b/tools" })[module],
      (line) => warnings.push(line),
    );
    expect(kept.map((b) => `${b.package} ${b.key}`)).toEqual(["@a/tools t2i", "@b/tools s2t"]);
    expect(warnings).toHaveLength(3);
    expect(warnings.find((w) => w.includes("b.t2i"))).toContain("'@a/tools' already declares");
  });
});

describe("the bindings over a Project config store", () => {
  const title = { en: "Image", zh: "图像" };
  const IMAGE: ModelRefDto = { provider: "custom", modelId: "house-images" };
  const TEXT: ModelRefDto = { provider: "custom", modelId: "house-chat" };

  /** Accepts what MMSP routes to its image client, or what MMSP's registry lists returning an image. */
  const imageBinding = (): DeclaredBinding => ({
    key: "image",
    title,
    package: "@acme/mmsp-images",
    code: {
      accepts: (m: ToolModelCandidate) =>
        m.client === "openai-image" || (m.output?.includes("Image") ?? false),
    },
  });

  /** A config store double: getModels answers the rows, getToolModels the bound, setToolModel records. */
  function configOver(models: ModelInfo[], bound: Record<string, ModelRefDto> = {}) {
    const stored: Record<string, ModelRefDto> = { ...bound };
    const sets: { projectId: string; key: string; model: ModelRefDto | null }[] = [];
    const config = {
      getModels: async (): Promise<ModelsResponse> => ({ models, providers: {} }),
      getToolModels: async (): Promise<Record<string, ModelRefDto>> => ({ ...stored }),
      setToolModel: async (
        projectId: string,
        key: string,
        model: ModelRefDto | null,
      ): Promise<Record<string, ModelRefDto>> => {
        sets.push({ projectId, key, model });
        if (model === null) delete stored[key];
        else stored[key] = model;
        return { ...stored };
      },
    };
    return { config: config as ToolModelBindingsConfig, sets };
  }

  /** One row, as the models view serves it: the pair plus where the request is routed. */
  const row = (
    ref: ModelRefDto,
    clientType: string,
    baseUrl: string,
    isDefault = false,
  ): ModelInfo => ({
    ...ref,
    isDefault,
    effective: {
      baseUrl,
      baseUrlSource: "model",
      clientType,
      clientTypeSource: "model",
      apiKeySource: "none",
    },
  });

  /** The rows, as the models view serves them: the pair plus where the request is routed. */
  const rows = (extra: ModelInfo[] = []): ModelInfo[] => [
    row(TEXT, "openai-chat", "https://models.example/v1", true),
    row(IMAGE, "openai-image", "https://models.example/v1"),
    ...extra,
  ];

  it("offers the models MMSP routes to an image client or lists as returning an image", async () => {
    const listedAsImages: ModelRefDto = { provider: "custom", modelId: "gemini-3.1-flash-image" };
    const configured = rows([
      row(listedAsImages, "google-official", "https://generativelanguage.googleapis.com"),
    ]);
    const { config } = configOver(configured);
    const bindings = toolModelBindingsOver(config, () => [imageBinding()]);
    const list = await bindings.list("default_project");
    expect(list).toEqual([
      {
        key: "image",
        title,
        package: "@acme/mmsp-images",
        candidates: [IMAGE, listedAsImages],
      },
    ]);
  });

  it("binds an accepted model through the store's port and answers the list", async () => {
    const { config, sets } = configOver(rows());
    const bindings = toolModelBindingsOver(config, () => [imageBinding()]);
    const list = await bindings.set("default_project", "image", IMAGE);
    expect(sets).toEqual([{ projectId: "default_project", key: "image", model: IMAGE }]);
    expect(list[0]?.model).toEqual(IMAGE);
    expect(list[0]?.candidates).toEqual([IMAGE]);
  });

  it("refuses an undeclared key with 404 and a model the binding does not accept with 400, before the store", async () => {
    const { config, sets } = configOver(rows());
    const bindings = toolModelBindingsOver(config, () => [imageBinding()]);
    await expect(bindings.set("default_project", "no-such-key", IMAGE)).rejects.toMatchObject({
      status: 404,
      code: "unknown_binding",
    });
    await expect(bindings.set("default_project", "image", TEXT)).rejects.toMatchObject({
      status: 400,
      code: "model_not_accepted",
    });
    expect(sets).toEqual([]);
  });

  it("lets the store's own refusal pass through in the store's words", async () => {
    const config: ToolModelBindingsConfig = {
      getModels: async () => ({ models: [], providers: {} }),
      getToolModels: async () => ({}),
      setToolModel: async () => {
        throw new HttpError(400, "invalid_model", "The model is not configured.");
      },
    };
    const bindings = toolModelBindingsOver(config, () => [imageBinding()]);
    await expect(bindings.set("default_project", "image", IMAGE)).rejects.toMatchObject({
      status: 400,
      code: "invalid_model",
    });
  });

  it("unbinds with null, passing it through the store untouched", async () => {
    const { config, sets } = configOver(rows(), { image: IMAGE });
    const bindings = toolModelBindingsOver(config, () => [imageBinding()]);
    const list = await bindings.set("default_project", "image", null);
    expect(sets).toEqual([{ projectId: "default_project", key: "image", model: null }]);
    expect(list[0]?.model).toBeUndefined();
  });

  it("answers a key's bound model whether or not a declaration stands behind it", async () => {
    const { config } = configOver(rows(), { image: IMAGE, legacy: TEXT });
    const bindings = toolModelBindingsOver(config, () => [imageBinding()]);
    expect(await bindings.get("default_project", "image")).toEqual(IMAGE);
    expect(await bindings.get("default_project", "legacy")).toEqual(TEXT);
    expect(await bindings.get("default_project", "never-bound")).toBeUndefined();
  });
});
