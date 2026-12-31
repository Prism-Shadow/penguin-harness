/**
 * @vitest-environment jsdom
 *
 * A menu's Copy (lib/copy-and-say.ts) says what became of it: the menu is gone by then.
 */
import { createElement as h } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Toaster } from "@prismshadow/penguin-kit";

import { copyAndSay } from "../src/lib/copy-and-say";
import { S } from "../src/lib/strings";
import { mount, run, unmountAll, waitFor } from "./helpers/dom";

const writeClipboard = vi.hoisted(() => vi.fn<(text: string) => Promise<boolean>>());
vi.mock("../src/lib/clipboard", () => ({ writeClipboard }));

afterEach(unmountAll);

it("says that the text was copied, or that it was not", async () => {
  await mount(h(Toaster));
  const said = () =>
    [...document.querySelectorAll('[data-slot="toast-title"]')].map((line) => line.textContent);
  writeClipboard.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  await run(() => copyAndSay("/srv/harbour"));
  await waitFor(() => said().includes(S.common.copied));
  await run(() => copyAndSay("/srv/harbour"));
  await waitFor(() => said().includes(S.common.copyFailed));
  expect(writeClipboard).toHaveBeenCalledWith("/srv/harbour");
});
