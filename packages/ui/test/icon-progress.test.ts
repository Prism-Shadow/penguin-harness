/**
 * - A measured task fills a disc clockwise from twelve and announces its stage.
 * - Before completion the last fraction counts, even when rounding would show 100%.
 * - Out-of-range readings stop at an empty or full disc over the artwork.
 * - With no usable reading, a still ellipsis replaces the sector and claims no value.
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
    [0.25, 31, 20],
    [0.42, 25.3, 29.64],
    [0.5, 20, 31],
    [0.75, 9, 20],
  ])("fills %s of the disc clockwise from twelve to (%s, %s)", (value, x, y) => {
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
    const sector = elementsOf(icon).find(
      (part) => part.tag === "path" && part.attrs.fill === "white",
    )!.attrs;
    expect(sector.fill).toBe("white");
    expect(sector.d).toMatch(/^M20 20V9A11 11 0 [01] 1 /);
    const endpoint = sector.d!.slice(0, -1).split(" ").slice(-4);
    expect(endpoint[0]).toBe(value > 0.5 ? "1" : "0");
    expect(endpoint[1]).toBe("1");
    expect(Number(endpoint[2])).toBeCloseTo(x);
    expect(Number(endpoint[3])).toBeCloseTo(y);
  });

  it("starts empty and uses an unbroken full circle at completion", () => {
    const empty = progress(0);
    expect(empty.attrs["aria-valuenow"]).toBe("0");
    expect(elementsOf(empty).filter((part) => part.attrs.fill === "white")).toHaveLength(0);
    const full = progress(1);
    expect(full.attrs["aria-valuenow"]).toBe("100");
    const disc = elementsOf(full).find((part) => part.attrs.fill === "white")!;
    expect(disc.tag).toBe("circle");
    expect(disc.attrs).toMatchObject({ cx: "20", cy: "20", r: "11" });
  });

  it("announces exact percent boundaries without rounding incomplete work up", () => {
    expect(progress(29 / 100).attrs["aria-valuenow"]).toBe("29");
    expect(progress(1 - Number.EPSILON).attrs["aria-valuenow"]).toBe("99");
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
    "shows a still ellipsis without claiming a value for %s",
    (value) => {
      const icon = progress(value);
      expect(icon.attrs["aria-valuenow"]).toBeUndefined();
      expect(icon.attrs["aria-valuetext"]).toBe("Downloading");
      expect(icon.attrs["data-icon-progress"]).toBe("indeterminate");
      expect(elementsOf(icon).some((part) => part.attrs["data-live"])).toBe(false);
      expect(elementsOf(icon).filter((part) => part.tag === "circle")).toHaveLength(4);
      expect(elementsOf(icon).some((part) => part.tag === "path")).toBe(false);
    },
  );

  it("stays decorative when another control already describes the work", () => {
    const icon = progress(0.5, null);
    expect(icon.attrs["aria-hidden"]).toBe("true");
    expect(icon.attrs.role).toBeUndefined();
    expect(icon.attrs["aria-valuenow"]).toBeUndefined();
  });
});
