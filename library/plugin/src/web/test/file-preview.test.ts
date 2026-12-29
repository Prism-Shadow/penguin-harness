import { describe, expect, it } from "vitest";
import type { PluginIndexEntry } from "@prismshadow/penguin-library-plugin/types";
import { previewPluginFor } from "../file-preview";

const reader: PluginIndexEntry = {
  name: "@example/press",
  version: "1.0.0",
  authors: ["Example"],
  license: "MIT",
  description: "Press sheets",
  keywords: ["preview-plate"],
  integrity: "sha512-YWJjZA==",
  channels: [{ kind: "github", url: "https://example.org/press.tgz" }],
};
const index = { plugins: [reader], penguinVersion: "0.2.23", pending: [], failures: [] };

describe("preview discovery in Files", () => {
  it("finds a new extension in a complete index, not ordinary search terms or partial claims", () => {
    expect(previewPluginFor(index, "plate")).toBe(reader);
    expect(previewPluginFor(index, "plat")).toBeUndefined();
    expect(previewPluginFor({ ...index, pending: ["next"] }, "plate")).toBeUndefined();
    const second = { ...reader, name: "@other/plate" };
    expect(previewPluginFor({ ...index, plugins: [reader, second] }, "plate")).toBeUndefined();
  });

  it("does not offer private, unpinned, incompatible or locally divergent packages", () => {
    for (const override of [
      { keywords: ["plate"] },
      { keywords: ["preview-plate", "internal"] },
      { integrity: undefined },
      { channels: [{ kind: "npm" }] },
      { compatible: { penguin: [">=v1.0.0"] } },
      { localInstall: { libraryOnly: false, version: "1.0.0", updateAvailable: false } },
      { localInstall: { libraryOnly: true, version: "0.9.0", updateAvailable: true } },
    ]) {
      const plugins = [{ ...reader, ...override }];
      expect(previewPluginFor({ ...index, plugins }, "plate")).toBeUndefined();
    }
  });
});
