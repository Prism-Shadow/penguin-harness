// @vitest-environment jsdom
/**
 * Files dropped on the chat area (drop-zone.tsx).
 *
 * - A file dragged over the region covers it with the notice, which goes when the drag leaves it or
 *   ends with a drop; the dropped files reach the composer.
 */
import { createElement as h, Fragment, Profiler } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  ChatDropRegion,
  FileDropZone,
} from "@prismshadow/penguin-library-session/web/chat/drop-zone";
import { mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

let files: File[];
let renders: number;
beforeEach(() => {
  files = [];
  renders = 0;
});
afterEach(unmountAll);

const zone = () => h(FileDropZone, { onFiles: (dropped) => files.push(...dropped) });
const page = () =>
  h(
    Profiler,
    { id: "page", onRender: () => (renders += 1) },
    h(ChatDropRegion, {
      className: "relative",
      children: h(Fragment, null, h("p", null, "messages"), zone()),
    }),
    h("aside"),
  );

const send = (on: Element, type: string, relatedTarget: Element | null = null) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, relatedTarget });
  const file = new File(["x"], "a.txt");
  Object.defineProperty(event, "dataTransfer", { value: { types: ["Files"], files: [file] } });
  on.dispatchEvent(event);
};
const drag = (...of: Parameters<typeof send>) => run(() => send(...of));

it("covers the region while a file is over it, and hands over what is dropped", async () => {
  const { container } = await mount(page());
  expect(renders).toBe(1);
  const region = container.querySelector("[data-chat-region]")!;
  const notice = () => region.querySelector(":scope > [aria-hidden]");
  const words = region.querySelector("p")!;

  await drag(words, "dragover");
  expect(notice()).not.toBeNull();
  await drag(words, "dragleave", container.querySelector("aside"));
  expect(notice()).toBeNull();

  await drag(words, "dragover");
  await drag(words, "drop");
  expect(notice()).toBeNull();
  expect(files.map((f) => f.name)).toEqual(["a.txt"]);
});
