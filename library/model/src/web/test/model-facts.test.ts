// @vitest-environment jsdom
/**
 * The fourth fact of a model's dialog: its longest output, or, where nobody knows that, the Tokens
 * it has used. 0 is a model that never ran; while the totals aren't read there is no figure.
 */
import { createElement } from "react";
import { afterEach, expect, it } from "vitest";
import { ModelFacts } from "@prismshadow/penguin-library-model/web/models/model-facts";
import type { RowState } from "@prismshadow/penguin-library-model/web/models/models-page";
import { S } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(unmountAll);

const facts = async (usedTokens: number | undefined, maxOutputTokens?: number) => {
  const row = { provider: "custom", modelId: "atlas-1", maxTokens: "", maxOutputTokens };
  await mount(
    createElement(ModelFacts, { row: row as unknown as RowState, currency: "USD", usedTokens }),
  );
  const text = document.body.textContent!;
  await unmountAll();
  return text;
};

it("has the Tokens in place of an unknown max output, and no 0 before they are read", async () => {
  const { usedAlone, maxOutput, used, unknown } = S.models.facts;
  expect(await facts(1200)).toContain(`${usedAlone}1.2K`);
  expect(await facts(0)).toContain(`${usedAlone}0`);
  expect(await facts(undefined)).toContain(`${usedAlone}–${unknown}`);
  const known = await facts(1200, 64_000);
  expect(known).toContain(maxOutput);
  expect(known).toContain(used("1.2K"));
  expect(known).not.toContain(usedAlone);
});
