/** @vitest-environment jsdom */
/**
 * No Kubai icon is a Tab stop of its own. Its own runtime listens for the focus on the `<svg>`, and
 * Chromium lets the keyboard reach such an svg: a nameless Tab inside every button. jsdom has no such
 * rule, so the suite holds the cause: through the app's stand-in (src/lib/kubai-runtime.js) an icon
 * binds nothing, whatever trigger it asks for.
 */
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { PencilIcon } from "kubai-icons-react/line";
import { BotIcon } from "kubai-icons-react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  vi.restoreAllMocks();
});

/** Mounts `node`, recording every element that gained an event listener while it mounted. */
async function mountRecording(
  node: React.ReactNode,
): Promise<{ host: HTMLElement; bound: Set<Element> }> {
  const bound = new Set<Element>();
  const add = EventTarget.prototype.addEventListener;
  vi.spyOn(EventTarget.prototype, "addEventListener").mockImplementation(function (
    this: EventTarget,
    ...args: Parameters<EventTarget["addEventListener"]>
  ) {
    if (this instanceof Element) bound.add(this);
    return add.apply(this, args);
  });
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  await act(async () => {
    createRoot(host).render(node);
  });
  return { host, bound };
}

it.each([
  ["a line icon", PencilIcon],
  ["a colour icon", BotIcon],
])("%s inside a button binds nothing, on its svg or on the button", async (_label, Icon) => {
  for (const trigger of [undefined, "hover", "parent", "auto"] as const) {
    const { host, bound } = await mountRecording(
      h(
        "button",
        { type: "button" },
        h(Icon, { "aria-hidden": true, ...(trigger ? { trigger } : {}) }),
      ),
    );
    const svg = host.querySelector("svg")!;
    expect(svg).not.toBeNull();
    expect(bound.has(svg)).toBe(false);
    expect(bound.has(host.querySelector("button")!)).toBe(false);
    vi.restoreAllMocks();
  }
});

it("an icon outside any control binds nothing", async () => {
  const { host, bound } = await mountRecording(
    h("span", null, h(BotIcon, { "aria-hidden": true })),
  );
  expect(bound.has(host.querySelector("svg")!)).toBe(false);
});
