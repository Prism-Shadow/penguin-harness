/**
 * Add-group import: the endpoint's base URL, protocol and key become the GROUP's connection,
 * written once; the pick list offers each usable id once, in the listing's order, and counts
 * the entries it leaves out; the imported rows keep the order they are given, skip and count
 * the entries that produce no row (duplicates, and ids the config could not hold), and store
 * nothing of the connection — each persists as a bare model that follows its group, carrying
 * the custom-model context default rather than a window the rest of the app would read at the
 * 128000 unknown-window assumption.
 */
import { describe, expect, it } from "vitest";
import type { ModelInfo } from "@prismshadow/penguin-server/api";
import { applyProviderUpdate } from "@prismshadow/penguin-library-model/web/models/connection";
import {
  buildImportedRows,
  groupImportConnection,
  pickableModelIds,
} from "@prismshadow/penguin-library-model/web/models/group-import";
import { rowToEntry, toRow } from "@prismshadow/penguin-library-model/web/models/models-page";

const config = { baseUrl: "https://gw.example/v1", clientType: "openai-chat", apiKey: "sk-g1" };

/** A saved model as GET /models sends it. */
const saved = (provider: string, modelId: string): ModelInfo => ({
  provider,
  modelId,
  isDefault: false,
  effective: { baseUrlSource: "none", clientTypeSource: "none", apiKeySource: "none" },
});

describe("the group's connection", () => {
  it("carries the endpoint, the protocol and the typed key, once", () => {
    expect(groupImportConnection(config)).toEqual({
      baseUrl: "https://gw.example/v1",
      clientType: "openai-chat",
      apiKey: "sk-g1",
    });
  });

  it("leaves the key out when none was typed", () => {
    expect(groupImportConnection({ ...config, apiKey: "  " })).toEqual({
      baseUrl: "https://gw.example/v1",
      clientType: "openai-chat",
    });
  });
});

describe("pickableModelIds", () => {
  it("offers each usable id once, in the endpoint's order, and counts the entries it leaves out", () => {
    // Which ids are unusable is buildImportedRows' rule too, covered below; one stands in here.
    const { ids, dropped } = pickableModelIds(["m-b", " m-a ", "m-b", "", "m-a"]);
    expect(ids).toEqual(["m-b", "m-a"]);
    expect(dropped).toBe(3);
  });
});

describe("buildImportedRows", () => {
  it("keeps the endpoint's order, in the new group, with nothing of the connection on a row", () => {
    const { rows, added, skipped } = buildImportedRows([], "mygw", ["m-b", "m-a"]);
    expect(added).toBe(2);
    expect(skipped).toBe(0);
    expect(rows.map((r) => r.modelId)).toEqual(["m-b", "m-a"]);
    for (const row of rows) {
      expect(row.provider).toBe("mygw");
      expect(row.original).toBeNull();
      expect(row.clientType).toBe("");
      expect(row.baseUrl).toBe("");
      expect(row.apiKeyInput).toBe("");
      // The same start a hand-added model in a user-defined group gets: no vision claim.
      expect(row.vision).toBe(false);
    }
  });

  it("skips duplicates within the listing and against existing pairs, counting them", () => {
    const existing = [
      toRow(saved("mygw", "m-a")),
      // Same id under another group is a different (provider, modelId) pair — not a duplicate.
      toRow(saved("other", "m-b")),
    ];
    const { rows, added, skipped } = buildImportedRows(existing, "mygw", [
      "m-a",
      "m-b",
      "m-b",
      "m-c",
    ]);
    expect(added).toBe(2);
    expect(skipped).toBe(2);
    expect(rows.map((r) => r.modelId)).toEqual(["m-b", "m-c"]);
  });

  it("drops ids the config could not hold instead of letting one entry 400 the whole PUT", () => {
    const listing = [
      "  m-trim  ",
      "",
      "   ",
      "x".repeat(201),
      "m-\u0000nul",
      "m-\nnewline",
      "x".repeat(200),
    ];
    const { rows, added, skipped } = buildImportedRows([], "mygw", listing);
    // Trimmed, and the 200-character id (exactly the server's bound) still lands.
    expect(rows.map((r) => r.modelId)).toEqual(["m-trim", "x".repeat(200)]);
    expect(added).toBe(2);
    expect(skipped).toBe(5);
  });

  it("counts a listing entry that only duplicates another after trimming", () => {
    const { added, skipped } = buildImportedRows([], "mygw", ["m-a", " m-a "]);
    expect(added).toBe(1);
    expect(skipped).toBe(1);
  });

  it("produces rows that persist bare but for the context default once the group holds the protocol", () => {
    const { rows } = buildImportedRows([], "mygw", ["m-x"]);
    // The page judges each row against its group as the import's own request leaves it.
    const group = applyProviderUpdate(undefined, groupImportConnection(config));
    expect(rowToEntry(rows[0]!, group)).toEqual({
      provider: "mygw",
      modelId: "m-x",
      vision: false,
      contextWindow: 1000000,
    });
  });

  it("carries the custom-model context default, so the app never reads an imported model at 128000", () => {
    // The add-model dialog's save writes the same default for a custom model left blank; the
    // import path has no dialog, so the default travels on the row itself (issue #2019).
    const { rows } = buildImportedRows([], "mygw", ["m-x"]);
    expect(rows[0]!.contextWindow).toBe("1000000");
  });

  it("would carry the compatible protocol if the group had none, so no model is left unstartable", () => {
    const { rows } = buildImportedRows([], "mygw", ["m-x"]);
    expect(rowToEntry(rows[0]!, undefined).clientType).toBe("openai-chat");
  });
});
