// @vitest-environment jsdom
/**
 * The app's screenshot previews on a live product page.
 *
 * - A slow cover shows the app's icon until the image loads, keeping its caption and action.
 * - A failed thumbnail keeps the icon and can still open the original. Its neighbour loads
 *   independently.
 */
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductGallery, ProductHero } from "../src/components/showcase/product-page";
import { fire, mount, unmountAll } from "./helpers/dom";

afterEach(unmountAll);

const cover = { src: "/editor.png", alt: "Editor", caption: "Edit a slide" };
const fallback = createElement("span", null, "Slide icon");

describe("product screenshots", () => {
  it("replaces the icon with the cover when it loads, keeping its caption and action", async () => {
    const onOpen = vi.fn();
    const { container } = await mount(
      createElement(ProductHero, {
        layout: "app",
        title: "Slides",
        tagline: "Work on presentations",
        preview: { shot: cover, fallback, onOpen },
      }),
    );
    const button = container.querySelector("button")!;
    expect(button.textContent).toContain("Slide icon");
    const picture = button.querySelector("img")!;
    expect(picture.getAttribute("loading")).toBe("eager");
    await fire(picture, new Event("load"));
    expect(button.textContent).not.toContain("Slide icon");
    expect(button.getAttribute("aria-label")).toBe(cover.caption);
    expect(container.textContent).toContain(cover.caption);
    await fire(button, new MouseEvent("click", { bubbles: true }));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("keeps a failed thumbnail identifiable and lets it open the original", async () => {
    const onOpen = vi.fn();
    const other = { src: "/notes.png", thumb: "/notes-small.png", alt: "Notes" };
    const { container } = await mount(
      createElement(ProductGallery, {
        layout: "grid",
        label: "Screenshots",
        shots: [cover, other],
        fallback,
        onOpen,
      }),
    );
    const [first, second] = container.querySelectorAll("button");
    await fire(first!.querySelector("img")!, new Event("load"));
    await fire(second!.querySelector("img")!, new Event("error"));
    expect(first!.textContent).not.toContain("Slide icon");
    expect(second!.textContent).toContain("Slide icon");
    expect(second!.getAttribute("aria-label")).toBe(other.alt);
    await fire(second!, new MouseEvent("click", { bubbles: true }));
    expect(onOpen).toHaveBeenCalledWith(1, expect.anything());
  });
});
