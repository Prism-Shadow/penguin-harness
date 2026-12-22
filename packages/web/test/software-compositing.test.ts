/**
 * The software-compositing classifier (lib/palette/software-compositing.ts): a WebGL renderer
 * named for a software rasterizer, or a strict context refused, is software; a GPU's renderer
 * with a strict context granted is not.
 */
import { describe, expect, it } from "vitest";
import { isSoftwareRenderer, softwareFromWebGl } from "../src/lib/palette/software-compositing";

describe("software compositing", () => {
  it("names the software rasterizers", () => {
    for (const renderer of [
      "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
      "llvmpipe (LLVM 15.0.7, 256 bits)",
      "Mesa softpipe",
      "ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "Google SwiftShader",
      "Software Rasterizer",
    ])
      expect(isSoftwareRenderer(renderer), renderer).toBe(true);
    for (const renderer of [
      "ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)",
      "ANGLE (NVIDIA, NVIDIA GeForce RTX 4090 Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "Mesa Intel(R) UHD Graphics 620 (KBL GT2)",
      null,
      undefined,
    ])
      expect(isSoftwareRenderer(renderer), String(renderer)).toBe(false);
  });

  it("is software when the strict context is refused or the renderer is software by name", () => {
    expect(softwareFromWebGl(true, null)).toBe(true);
    expect(softwareFromWebGl(false, "Google SwiftShader")).toBe(true);
    expect(softwareFromWebGl(false, "ANGLE Metal Renderer: Apple M3 Max")).toBe(false);
  });
});
