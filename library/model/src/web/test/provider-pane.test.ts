// @vitest-environment jsdom
/**
 * A provider's page keeps its balance in reach while the row over its models asks to connect it: a
 * balance pinned beside the user name could otherwise not be unpinned once the key is gone.
 */
import { createElement as h } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ProviderPane } from "@prismshadow/penguin-library-model/web/models/provider-pane";
import { providerInfo } from "@prismshadow/penguin-server/model-catalog";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(unmountAll);

it("shows the balance once, with the key's row and with the one that connects", async () => {
  const pane = (connect: boolean) =>
    h(ProviderPane, {
      provider: providerInfo("deepseek")!,
      rows: [],
      group: undefined,
      answered: false,
      favourite: false,
      onFavourite: vi.fn(),
      balance: h("button", { "data-balance": "" }, "¥48.60"),
      connect: connect && h("form", { "data-connect": "" }),
      menu: null,
      table: null,
    });
  for (const connect of [false, true]) {
    await mount(pane(connect));
    expect(document.querySelectorAll("[data-connect]")).toHaveLength(Number(connect));
    expect(document.querySelectorAll("[data-balance]")).toHaveLength(1);
    await unmountAll();
  }
});
