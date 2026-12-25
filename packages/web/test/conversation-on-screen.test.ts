/** @vitest-environment jsdom */
/**
 * Which conversation is on screen (lib/session-app-dock.tsx), as the sidebar marks it: its own
 * page's, and the one a page in a panel stands beside. A page alone has none.
 */
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it } from "vitest";
import { useConversationId } from "../src/lib/session-app-dock";
import { mount, unmountAll } from "./helpers/dom";

const Name = () => h("p", null, useConversationId() ?? "none");
const at = async (address: string) => {
  const { container } = await mount(h(MemoryRouter, { initialEntries: [address] }, h(Name)));
  return container.textContent;
};
afterEach(unmountAll);

it.each([
  ["/chat/a?project=p&machine=m", "a"],
  ["/apps?beside=a&fromCatalog=1", "a"],
  ["/apps?app=helper%2Fboard&beside=a", "a"],
  ["/session-tools/terminal?project=p&session=b&beside=a", "a"],
  ["/session-tools/terminal?project=p&session=b", "b"],
  ["/session-tools/terminal?project=p", "none"],
  ["/apps", "none"],
])("%s is conversation %s", async (address, id) => {
  expect(await at(address)).toBe(id);
});
