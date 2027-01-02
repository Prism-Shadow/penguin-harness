// @vitest-environment jsdom
/**
 * A Mermaid diagram being laid out does not touch the page around it (test/helpers/dom.ts).
 *
 * - Given a diagram being laid out, the box it is laid out in is out of the page's flow and not
 *   seen. Nothing of it stays, whether the diagram is drawn, does not parse, or has left the page
 *   by then.
 */
import { afterEach, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { MermaidBlock } from "../src/components/content/a2ui/mermaid-block";
import { mount, unmountAll } from "./helpers/dom";

type Render = (id: string, source: string, box?: Element) => Promise<{ svg: string }>;

/** What the library does with a source, set by each case. */
const mermaid = vi.hoisted(() => ({ render: undefined as unknown as Render }));
vi.mock("mermaid", () => ({
  default: {
    initialize() {},
    render: (id: string, source: string, box?: Element) => mermaid.render(id, source, box),
  },
}));

afterEach(unmountAll);

it.each(["is drawn", "does not parse", "has left the page by then"])(
  "lays a diagram out beside the page and leaves nothing, when it %s",
  async (end) => {
    let box: HTMLElement | undefined;
    let settle: (() => void) | undefined;
    mermaid.render = (id, _source, given) =>
      new Promise((resolve, reject) => {
        box = given as HTMLElement | undefined;
        // As the library does it: its element stands in the one it is given, else in the body.
        const own = document.createElement("div");
        own.id = `d${id}`;
        (box ?? document.body).append(own);
        settle = () => {
          if (end === "does not parse") reject(new Error("Parse error"));
          else resolve({ svg: `<svg data-drawn=""></svg>` });
        };
      });

    await mount(createElement(MermaidBlock, { source: "flowchart LR\n  A --> B" }));
    await vi.waitFor(() => expect(settle).toBeDefined());
    expect(box?.parentElement).toBe(document.body);
    expect(getComputedStyle(box!).position).toBe("fixed");
    expect(getComputedStyle(box!).visibility).toBe("hidden");

    if (end === "has left the page by then") await unmountAll();
    await act(async () => settle!());
    await vi.waitFor(() => expect(box!.isConnected).toBe(false));
    expect(document.querySelector("[id^='da2ui-mermaid']")).toBeNull();
    expect(document.querySelector("[data-drawn]") !== null).toBe(end === "is drawn");
    if (end === "does not parse") expect(document.body.textContent).toContain("Parse error");
  },
);
