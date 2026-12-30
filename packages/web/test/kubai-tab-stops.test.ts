/** @vitest-environment jsdom */
/**
 * No Kubai icon is a Tab stop of its own (p4-r1-a11y-001), and none plays its own hover motion
 * (the motion audit's ML6: Kubai's tween runs far past the kit's motion tokens). Kubai's default
 * trigger, `hover`, bound focus listeners on the icon's own `<svg>`, and Chromium makes such an
 * svg keyboard-focusable: each icon inside a button took a second, nameless Tab. jsdom has no
 * such rule, so the suite pins the cause instead: through the app's module graph (the
 * `kubai-icons/runtime` alias, src/lib/kubai-runtime.js) an icon binds nothing, on its svg or on
 * its control, whatever trigger it asks for.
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
