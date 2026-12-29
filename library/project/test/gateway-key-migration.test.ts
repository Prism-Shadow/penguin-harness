/**
 * A gateway's key stored without its address (library/project gateway-key-migration.ts).
 *
 * - Given a table with the key alone and rows that each store the catalog's address, the table takes
 *   the catalog's connection and the rows follow it; a row on another host keeps its address.
 * - Given no rows yet, the table takes the connection too, for the models added next.
 * - Given a row without an address of its own, nothing moves: it would run somewhere else.
 * - Given a group without a key, one with an address, or a vendor's, nothing moves.
 */
import { describe, expect, it } from "vitest";
import { catalogGroupConnection } from "@prismshadow/penguin-library-model/model-catalog/seed";
import { migrateGatewayKeys } from "../src/gateway-key-migration.js";

const GATEWAY = catalogGroupConnection("openrouter")!;
const KEY = { api_key: "sk-made-up", created_at: "2026-12-29T00:00:00.000Z" };
const row = (model_id: string, extra: object = {}) => ({
  provider: "openrouter",
  model_id,
  ...extra,
});

describe("a gateway's key stored without its address", () => {
  it("takes the catalog's connection, and the rows on it follow", () => {
    const table = {
      providers: { openrouter: { ...KEY } },
      models: [row("a", GATEWAY), row("b", { ...GATEWAY, base_url: "https://proxy.example/v1" })],
    };
    expect(migrateGatewayKeys(table)).toBe(1);
    expect(table).toEqual({
      providers: { openrouter: { ...KEY, ...GATEWAY } },
      models: [row("a"), row("b", { base_url: "https://proxy.example/v1" })],
    });
    expect(migrateGatewayKeys(table)).toBe(0);
  });

  it("takes it before any model is there", () => {
    const table = { providers: { openrouter: { ...KEY } }, models: [] };
    migrateGatewayKeys(table);
    expect(table.providers.openrouter).toEqual({ ...KEY, ...GATEWAY });
  });

  it.each([
    [
      "a model that has no address of its own",
      { openrouter: { ...KEY } },
      [row("a", GATEWAY), row("b")],
    ],
    ["a group without a key", { openrouter: { client_type: "openai-chat" } }, [row("a", GATEWAY)]],
    [
      "a group with an address",
      { openrouter: { ...KEY, base_url: "https://proxy.example/v1" } },
      [row("a", GATEWAY)],
    ],
    ["a vendor's own group", { openai: { ...KEY } }, []],
  ])("leaves %s as it is", (_what, providers, models) => {
    const table = { providers, models };
    const before = structuredClone(table);
    expect(migrateGatewayKeys(table)).toBe(0);
    expect(table).toEqual(before);
  });
});
