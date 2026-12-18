/**
 * - A measured task fills a disc clockwise from twelve and announces its stage.
 * - Before completion the last fraction counts, even when rounding would show 100%.
 * - Out-of-range readings stop at an empty or full disc over the artwork.
 * - With no usable reading, a thin live arc replaces the sector and claims no value.
 * - A surrounding control can provide the only accessible announcement.
 */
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
  it.each([
    [0, 0],
    [0.25, 90],
    [0.42, 151.2],
    [0.5, 180],
    [0.75, 270],
    [1, 360],
  ])("fills %s of the disc clockwise from twelve (%s degrees)", (value, degrees) => {
    const icon = progress(value);
    expect(icon.attrs).toMatchObject({
      role: "progressbar",
      "aria-label": "Install",
      "aria-valuetext": "Downloading",
      "aria-valuenow": String(value * 100),
      "aria-valuemax": "100",
      "aria-valuemin": "0",
      "data-icon-progress": String(value),
    });
    expect(childElements(icon).map((part) => part.tag)).toEqual(["img", "svg"]);
    expect(elementsOf(icon).some((part) => part.attrs["data-live"])).toBe(false);
    const [face, sector] = elementsOf(icon).filter((part) => part.tag === "circle");
    const plate = face!.attrs;
    const fill = sector!.attrs;
    expect(fill.transform).toBe(`rotate(-90 ${fill.cx} ${fill.cy})`);
    expect(fill["stroke-linecap"]).toBe("butt");
    expect(Number(fill["stroke-width"])).toBe(2 * Number(fill.r));
    const edge = Number(plate.r) - Number(plate["stroke-width"]) / 2;
    expect(2 * Number(fill.r)).toBeLessThan(edge);
    const [dash, gap] = fill["stroke-dasharray"]!.split(" ").map(Number);
    expect((360 * dash!) / Number(fill.pathLength)).toBeCloseTo(degrees);
    expect(dash! + gap!).toBeGreaterThanOrEqual(Number(fill.pathLength));
    expect(fill["stroke-dashoffset"]).toBeUndefined();
  });

  it("keeps the last fraction visible and never announces completion early", () => {
    const icon = progress(0.999);
    expect(icon.attrs["aria-valuenow"]).toBe("99");
    expect(childElements(icon).map((part) => part.tag)).toEqual(["img", "svg"]);
  });

  it.each([
    [-1, 0],
    [1.1, 1],
  ])("clamps an out-of-range reading of %s to %s", (reading, limit) => {
    const icon = progress(reading);
    expect(icon.attrs["aria-valuenow"]).toBe(String(limit * 100));
    expect(icon.attrs["data-icon-progress"]).toBe(String(limit));
  });

  it.each([undefined, NaN, Infinity])(
    "shows only a thin live arc without claiming a value for %s",
    (value) => {
      const icon = progress(value);
      expect(icon.attrs["aria-valuenow"]).toBeUndefined();
      expect(icon.attrs["aria-valuetext"]).toBe("Downloading");
      expect(icon.attrs["data-icon-progress"]).toBe("indeterminate");
      expect(childElements(icon).some((part) => part.attrs["data-live"] === "spinner")).toBe(true);
      const arc = elementsOf(icon).find((part) => part.attrs["stroke-dasharray"])!.attrs;
      expect(Number(arc["stroke-width"])).toBeLessThan(Number(arc.r));
    },
  );

  it("stays decorative when another control already describes the work", () => {
    const icon = progress(0.5, null);
    expect(icon.attrs["aria-hidden"]).toBe("true");
    expect(icon.attrs.role).toBeUndefined();
    expect(icon.attrs["aria-valuenow"]).toBeUndefined();
  });
});
