/** What a model is for, and what it reads and makes, from the row the server reports (model-kinds.ts). */
import { describe, expect, it } from "vitest";
import {
  byKind,
  modelKind,
  modelMakes,
  modelReads,
  previewName,
} from "@prismshadow/penguin-library-model/web/models/model-kinds";

const row = (input?: string[], output?: string[], more = {}) => ({
  vision: false,
  ...(input && output ? { modalities: { input, output } } : {}),
  ...more,
});
const tool = { chatEligible: false };

describe("modelKind", () => {
  it.each([
    ["chat", row(["Text", "Image"], ["Text"])],
    ["chat", row()],
    // One that answers in words and pictures is talked to.
    ["chat", row(["Text"], ["Text", "Image"])],
    ["image", row(["Text", "Image"], ["Image"], tool)],
    // Added by hand, so nothing marks it as a tool model.
    ["image", row(["Text"], ["Image"])],
    ["speech", row(["Text"], ["Audio"], tool)],
    ["video", row(["Text", "Image"], ["Video"], tool)],
    ["transcription", row(["Audio"], ["Text"], tool)],
    ["web", row(["Text"], ["Web"], tool)],
    ["embedding", row(["Text"], ["Embed"], tool)],
    ["other", row(undefined, undefined, tool)],
    // The registry lacks it: what it is paid for says it.
    ["image", row(undefined, undefined, { ...tool, modalityPrices: { image: { output: 30 } } })],
    ["speech", row(undefined, undefined, { ...tool, modalityPrices: { audio: { output: 9 } } })],
    ["web", row(undefined, undefined, { ...tool, modalityPrices: { tool: { output: 0.005 } } })],
  ])("%s", (kind, model) => {
    expect(modelKind(model)).toBe(kind);
  });
});

it("reads images and hears as the row says, not as the registry does", () => {
  const listed = ["Text", "Image", "Video", "Audio"];
  expect(modelReads(row(listed, ["Text"], { vision: false }))).toEqual(["text", "video"]);
  expect(modelReads(row(undefined, undefined, { vision: true, audioInput: true }))).toEqual([
    "text",
    "image",
    "audio",
  ]);
  expect(modelReads(row(["Text", "Image"], ["Video"], tool))).toEqual(["text", "image"]);
  expect(modelMakes(row(["Text"], ["Web"], tool))).toEqual(["text"]);
  expect(modelMakes(row(["Text"], ["Embed"], tool))).toEqual(["embedding"]);
  const unlisted = { ...tool, modalityPrices: { image: { output: 30 } } };
  expect(modelMakes(row(undefined, undefined, unlisted))).toEqual(["image"]);
});

it("keeps each part's rows in the order they came in, and leaves out the empty parts", () => {
  const speaker = row(["Text"], ["Audio"], tool);
  const first = row();
  const second = row();
  expect(byKind([speaker, first, second])).toEqual([
    { kind: "chat", rows: [first, second] },
    { kind: "speech", rows: [speaker] },
  ]);
});

it("takes the Preview out of a name only at its end, in brackets", () => {
  expect(previewName("Gemini 3.1 Pro (Preview)")).toEqual({
    name: "Gemini 3.1 Pro",
    preview: true,
  });
  expect(previewName("Hy4 preview")).toEqual({ name: "Hy4 preview", preview: false });
  expect(previewName("(Preview)")).toEqual({ name: "(Preview)", preview: false });
});
