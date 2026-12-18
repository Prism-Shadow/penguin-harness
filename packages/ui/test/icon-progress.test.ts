/** A clock sector reveals an icon in step with the work that has actually finished. */
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { IconProgress } from "../src/components/icons/spinner/spinner";
import { renderStatic } from "../src/testing";
import { childElements, elementsOf, readMarkup } from "./helpers/markup";

function progress(value?: number, label: string | null = "Install") {
  const icon = createElement(IconProgress, {
    size: "auto",
    value,
    label,
    valueText: "Downloading",
    children: createElement("img", { alt: "App" }),
  });
  return childElements(readMarkup(renderStatic(icon)))[0]!;
}

describe("IconProgress", () => {
  it("reveals the icon clockwise from twelve while reporting the current stage", () => {
    const icon = progress(0.25);
    expect(icon.attrs).toMatchObject({
      role: "progressbar",
      "aria-label": "Install",
      "aria-valuetext": "Downloading",
      "aria-valuenow": "25",
      "aria-valuemax": "100",
      "aria-valuemin": "0",
    });
    const drawing = elementsOf(icon);
    expect(drawing.find((part) => part.tag === "g")?.attrs.transform).toBe("rotate(-90 20 20)");
    const shade = drawing.find((part) => part.tag === "circle")!;
    expect(shade.attrs["stroke-dashoffset"]).toBe("-0.25");
    expect(drawing.some((part) => part.attrs["data-live"])).toBe(false);
  });

  it("keeps the last fraction visible and never announces completion early", () => {
    const icon = progress(0.999);
    expect(icon.attrs["aria-valuenow"]).toBe("99");
    expect(childElements(icon).map((part) => part.tag)).toEqual(["img", "svg"]);
  });

  it("clamps out-of-range readings and leaves only the artwork at completion", () => {
    expect(progress(-1).attrs["aria-valuenow"]).toBe("0");
    const complete = progress(1.1);
    expect(complete.attrs["aria-valuenow"]).toBe("100");
    expect(childElements(complete).map((part) => part.tag)).toEqual(["img"]);
  });

  it.each([undefined, NaN, Infinity])(
    "shows a live sector without claiming a value for %s",
    (value) => {
      const icon = progress(value);
      expect(icon.attrs["aria-valuenow"]).toBeUndefined();
      expect(icon.attrs["aria-valuetext"]).toBe("Downloading");
      expect(childElements(icon).some((part) => part.attrs["data-live"] === "spinner")).toBe(true);
    },
  );

  it("stays decorative when another control already describes the work", () => {
    const icon = progress(0.5, null);
    expect(icon.attrs["aria-hidden"]).toBe("true");
    expect(icon.attrs.role).toBeUndefined();
    expect(icon.attrs["aria-valuenow"]).toBeUndefined();
  });
});
