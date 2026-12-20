/**
 * Endpoint model listing (POST /api/projects/:p/models/list), at the service.
 *
 * - The service returns a listing verbatim (the legacy openai spelling canonicalized), omits an
 *   absent key, flags MMSP's UnsupportedOperationError so the dialog can point at the
 *   manual path, and collapses every other failure — a timeout included — into ok:false with
 *   the reason truncated.
 *
 * The route's shape checks, owner gate and DTO passthrough are the model domain package's
 * suite.
 */
import path from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProjectConfigService } from "../src/services/project-config-service.js";
import { wire } from "@prismshadow/penguin-core/kernel";

describe("ProjectConfigService.listEndpointModels", () => {
  let root: string;
  let service: ProjectConfigService;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "penguin-models-list-"));
    service = wire(ProjectConfigService, { paths: { root } });
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const req = { baseUrl: "https://gw.example/v1", clientType: "openai", apiKey: "sk-l1" };

  it("returns the listing verbatim and canonicalizes the legacy openai spelling", async () => {
    const calls: unknown[] = [];
    const res = await service.listEndpointModels(req, async (options) => {
      calls.push(options);
      return ["m-b", "m-a", "m-b"];
    });
    expect(res).toEqual({ ok: true, models: ["m-b", "m-a", "m-b"] });
    expect(calls).toEqual([
      { clientType: "openai-chat", baseUrl: "https://gw.example/v1", apiKey: "sk-l1" },
    ]);
  });

  it("omits an absent key, and adds none: what MMSP does with no key is core's listing's to pass on (see its tests)", async () => {
    const calls: Record<string, unknown>[] = [];
    await service.listEndpointModels(
      { baseUrl: req.baseUrl, clientType: "ant-messages" },
      async (options) => {
        calls.push(options as unknown as Record<string, unknown>);
        return [];
      },
    );
    expect(calls[0]).toEqual({ clientType: "ant-messages", baseUrl: "https://gw.example/v1" });
  });

  it("flags MMSP's UnsupportedOperationError so the dialog can point at the manual path", async () => {
    const res = await service.listEndpointModels(req, async () => {
      throw Object.assign(new Error("Bedrock does not support listing models."), {
        name: "UnsupportedOperationError",
      });
    });
    expect(res.ok).toBe(false);
    expect(res.unsupported).toBe(true);
    expect(res.message).toBe("Bedrock does not support listing models.");
  });

  it("collapses SDK failures into ok:false with the reason truncated", async () => {
    const res = await service.listEndpointModels(req, async () => {
      throw new Error("x".repeat(400));
    });
    expect(res.ok).toBe(false);
    expect(res.unsupported).toBeUndefined();
    expect(res.message).toHaveLength(300);
  });

  it("reports a listing that outlives the bound as timed out", async () => {
    const res = await service.listEndpointModels(req, () => new Promise<string[]>(() => {}), 10);
    expect(res).toEqual({ ok: false, message: "model listing timed out" });
  });
});
