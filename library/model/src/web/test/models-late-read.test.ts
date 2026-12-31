// @vitest-environment jsdom
/**
 * The model table (use-models-table.ts) against slow reads, on a page that stays mounted while it is
 * left.
 *
 * - Given a save that lands while the read of coming back is out, that read's answer, from before the
 *   save, changes nothing, and the next save writes the saved value.
 * - Given a table somebody else changed meanwhile, coming back shows it.
 */
import { afterEach, expect, it } from "vitest";
import { Activity, createElement as h } from "react";
import type { ModelInfo, ModelsUpdateRequest } from "@prismshadow/penguin-server/api";
import { AuthProvider, LocaleProvider } from "@prismshadow/penguin-web/internal";
import {
  useModelsTable,
  type ModelsTable,
} from "@prismshadow/penguin-library-model/web/models/use-models-table";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  apiError,
  holdNextRead,
  json,
  stubFetch,
} from "@prismshadow/penguin-web/test-helpers/fetch";
import { mount, run, settle, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";

const MODELS = "/api/projects/p1/models";
const model = (modelId: string, displayName: string): ModelInfo => ({
  provider: "custom",
  modelId,
  displayName,
  contextWindow: 128000,
  isDefault: false,
  effective: { baseUrlSource: "provider", clientTypeSource: "provider", apiKeySource: "none" },
});

let stored: ModelInfo[];
let table: ModelsTable;
const nothing = () => {};
function Page() {
  table = useModelsTable("p1", nothing);
  return null;
}
const at = (mode: "visible" | "hidden") =>
  h(LocaleProvider, null, h(AuthProvider, null, h(Activity, { mode, children: h(Page) })));
const names = () => table.rows?.map((row) => row.displayName);

/** The page open on two models, then left. */
async function openAndLeave() {
  stored = [model("a", "A"), model("b", "B")];
  stubFetch((request) => {
    if (request.path === "/api/me") return json(ADMIN_ME);
    if (request.path !== MODELS) return apiError(404, "not_found");
    if (request.method === "PUT") {
      stored = (request.body as ModelsUpdateRequest).models.map((row) =>
        model(row.modelId, row.displayName ?? row.modelId),
      );
    }
    return json({ providers: {}, models: stored });
  });
  const { rerender } = await mount(at("visible"));
  await waitFor(() => names()?.length === 2);
  await rerender(at("hidden"));
  return () => rerender(at("visible"));
}

/** Saves the table as it is shown, with one model under another name. */
const rename = (modelId: string, displayName: string) =>
  run(async () => {
    const rows = table.rows!.map((row) =>
      row.modelId === modelId ? { ...row, displayName } : row,
    );
    await table.persist(rows, undefined, undefined);
  });

afterEach(unmountAll);

it("keeps a save that lands before the answer of coming back, on the page and in the next save", async () => {
  const comeBack = await openAndLeave();
  const read = holdNextRead(MODELS);
  await comeBack();
  await waitFor(read.asked);
  await rename("a", "A, renamed");
  await run(read.release);
  await settle();
  expect(names()).toEqual(["A, renamed", "B"]);

  await rename("b", "B, renamed");
  expect(stored.map((row) => row.displayName)).toEqual(["A, renamed", "B, renamed"]);
});

it("shows what changed elsewhere while the page was left", async () => {
  const comeBack = await openAndLeave();
  stored = [model("a", "A, by somebody else"), model("b", "B")];
  await comeBack();
  await waitFor(() => names()?.[0] === "A, by somebody else");
});
