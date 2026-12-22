// @vitest-environment jsdom
/**
 * A Floe reply on a real page: what the reader does to it survives the rest of the stream, its
 * buttons only ever fill the composer, and a report's buttons belong to its card.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { A2uiActionsProvider } from "../src/components/content/a2ui/actions";
import type { A2uiActions, A2uiDrafts } from "../src/components/content/a2ui/actions";
import { FloeReply } from "../src/components/content/floe";
import { mount, unmountAll } from "./helpers/dom";

afterEach(unmountAll);

/** Mounts a reply and returns how to let more of its text arrive. */
async function reply(text: string, options: Partial<A2uiActions> & { streaming?: boolean } = {}) {
  const { streaming = false, ...actions } = options;
  let put: (next: { text: string; streaming: boolean }) => void = () => {};
  const value: A2uiActions = { interactive: true, fill: () => {}, lang: "en", ...actions };
  function Host() {
    const [now, setNow] = useState({ text, streaming });
    put = setNow;
    return createElement(A2uiActionsProvider, { value, children: createElement(FloeReply, now) });
  }
  await mount(createElement(Host));
  return {
    arrive: (more: string, going = true) => act(async () => put({ text: more, streaming: going })),
  };
}

const page = () => document.body;
const button = (name: string) =>
  [...page().querySelectorAll("button")].find((el) => el.textContent?.trim() === name);

/** Sets an input the way a person does, so React hears it. */
async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const CALCULATOR = `<State nights={3} />
<Card title="Hotel budget">
  <Slider label="Nights" bind="nights" min={1} max={10} />
  <Stat label="Total" value={nights * 180} format="usd" />
</Card>
`;

describe("a reply still being written", () => {
  it("keeps the slider where the reader put it, and the figure with it", async () => {
    const { arrive } = await reply(CALCULATOR, { streaming: true });
    const slider = page().querySelector<HTMLInputElement>("input[type=range]")!;
    await type(slider, "5");
    expect(page().textContent).toContain("$900");
    await arrive(`${CALCULATOR}\nCity tax is paid at the desk.`);
    await arrive(`${CALCULATOR}\nCity tax is paid at the desk.\n`, false);
    expect(page().querySelector("input[type=range]")).toBe(slider);
    expect(slider.value).toBe("5");
    expect(page().textContent).toContain("$900");
    expect(page().textContent).toContain("City tax");
  });

  it("never shows a tag, however the text is cut", async () => {
    const { arrive } = await reply("", { streaming: true });
    for (let end = 1; end <= CALCULATOR.length; end += 7) {
      await arrive(CALCULATOR.slice(0, end));
      expect(page().textContent).not.toMatch(/<\/?(State|Card|Slider|Stat)\b/);
    }
  });
});

describe("a button in a reply", () => {
  const ASK = `<Button label="Compare them" send="Compare the two plans" />`;

  it("fills the composer", async () => {
    const fill = vi.fn();
    await reply(ASK, { fill });
    await act(async () => button("Compare them")!.click());
    expect(fill).toHaveBeenCalledExactlyOnceWith("Compare the two plans");
  });

  it("is closed once the conversation has moved on, while a calculator still works", async () => {
    await reply(`${ASK}\n\n${CALCULATOR}`, { interactive: false });
    expect(button("Compare them")!.disabled).toBe(true);
    await type(page().querySelector<HTMLInputElement>("input[type=range]")!, "2");
    expect(page().textContent).toContain("$360");
  });
});

describe("a form in a reply", () => {
  const FORM = `<Form submit="Use these">
  <Input label="City" bind="city" required />
</Form>`;

  it("waits for its required answer, then puts the answers in the composer", async () => {
    const fill = vi.fn();
    await reply(FORM, { fill });
    expect(button("Use these")!.disabled).toBe(true);
    await type(page().querySelector<HTMLInputElement>("input")!, "Boston");
    await act(async () => button("Use these")!.click());
    expect(fill).toHaveBeenCalledOnce();
    expect(fill.mock.calls[0]![0]).toContain("Boston");
  });

  it("lets a pick answer at once outside it, and only with the rest inside it", async () => {
    const fill = vi.fn();
    const pick = `<Choice label="Plan" options={["Monthly", "Yearly"]} />`;
    await reply(pick, { fill });
    await act(async () => button("Yearly")!.click());
    expect(fill.mock.calls).toEqual([["Yearly"]]);
    await unmountAll();
    await reply(`<Form submit="Use these">\n${pick}\n</Form>`, { fill });
    await act(async () => button("Yearly")!.click());
    expect(fill).toHaveBeenCalledOnce();
  });

  it("comes back half filled in after a reload", async () => {
    const kept = new Map<string, unknown>();
    const drafts: A2uiDrafts = {
      load: (key) => kept.get(key),
      save: (key, state) => void kept.set(key, state),
      clear: (key) => void kept.delete(key),
    };
    await reply(FORM, { drafts, draftScope: "session-1" });
    await type(page().querySelector<HTMLInputElement>("input")!, "Boston");
    await unmountAll();
    await reply(FORM, { drafts, draftScope: "session-1" });
    expect(page().querySelector<HTMLInputElement>("input")!.value).toBe("Boston");
  });
});

describe("the buttons a self-evolution report ends with", () => {
  const evolution = (outcome: string, values: string) =>
    `<Evolution phase="done" outcome="${outcome}" versions={["V1", "V2"]} scores={[{ name: "Total", values: ${values}, max: 100, total: true }]} />`;
  const MISSED = `<Button label="The standard missed: " send="The standard missed: " />`;
  const UNDO = `<Button label="Undo this upgrade" send="Undo this upgrade" />`;

  it("stand in the card, undo without a box, and each only fills the composer", async () => {
    const fill = vi.fn();
    await reply(`${evolution("improved", "[60, 100]")}\n\n${MISSED}\n\n${UNDO}`, { fill });
    const card = page().querySelector('[data-floe="Evolution"]')!;
    const [missed, undo] = [button("The standard missed:")!, button("Undo this upgrade")!];
    expect(card.contains(missed) && card.contains(undo)).toBe(true);
    expect(page().querySelectorAll(".floe")).toHaveLength(1);
    // The theme draws an edge on a button that has a box, and none on a quiet one.
    expect(missed.dataset["variant"]).toBe("secondary");
    expect(undo.dataset["variant"]).toBeUndefined();
    await act(async () => undo.click());
    expect(fill).toHaveBeenCalledExactlyOnceWith("Undo this upgrade");
  });

  it("follow a run that was rolled back too, whose outcome is said as plainly", async () => {
    await reply(`${evolution("rolled_back", "[72, 68]")}\n\n${MISSED}`);
    const verdict = page().querySelector("[data-outcome]")!;
    expect(verdict.getAttribute("data-outcome")).toBe("rolled_back");
    expect(verdict.closest(".floe")!.contains(button("The standard missed:")!)).toBe(true);
    expect(page().textContent).toContain("Not adopted");
  });
});

describe("a chart in a reply", () => {
  it("has its numbers as a table for a screen reader before anyone opens it", async () => {
    await reply(
      `<Chart kind="bar" title="Orders" x={["North", "East"]} series={[{ name: "Q1", values: [820, null] }]} />`,
    );
    const cells = [...page().querySelectorAll("td")].map((cell) => cell.textContent);
    expect(cells).toEqual(["North", "820", "East", "—"]);
    expect(button("Show table")!.getAttribute("aria-expanded")).toBe("false");
  });
});
