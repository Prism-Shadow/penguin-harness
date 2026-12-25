/**
 * Given the build-time patch of `unist-util-visit-parents` (`patchBaseUiPerf()` in vite.config.ts),
 * when a Markdown text is drawn, then no node's function is given a name, and the text is whole.
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { Markdown } from "@prismshadow/penguin-kit";

afterEach(() => vi.restoreAllMocks());

it("walks a Markdown tree without naming its functions", () => {
  const define = vi.spyOn(Object, "defineProperty");
  const html = renderToStaticMarkup(
    h(Markdown, null, "## Head\n\nA **strong** word[^1].\n\n- one\n- two\n\n[^1]: A note."),
  );
  const names = define.mock.calls.filter(
    ([on, key, { value }]) =>
      typeof on === "function" && key === "name" && String(value).startsWith("node ("),
  );
  expect(names).toEqual([]);
  for (const part of ["Head</h2>", "<strong", "one</li>", "A note."]) expect(html).toContain(part);
});
