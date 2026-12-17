// @vitest-environment jsdom
/**
 * Round d8 W1-04: a usage tooltip row's series name has a 1.25 line box, so its truncate clip
 * keeps the descenders, while a long name still ends with an ellipsis at 10rem (truncate), the
 * name stays in the UI face (d3) and the figures keep tabular numbers in the UI face (d4).
 */
import { createElement as h } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { TooltipItem } from "@prismshadow/penguin-library-observability/web/usage/chart-parts";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(unmountAll);

describe("TooltipItem", () => {
  it("gives the name a line height that holds its descenders and keeps the ellipsis", async () => {
    const { container: root } = await mount(h(TooltipItem, { color: "#f00", label: "GPT Image 2.5 Flare", values: ["12"] }));
    const name = [...root.querySelectorAll("span")].find((s) => s.textContent === "GPT Image 2.5 Flare");
    expect(name).toBeDefined();
    const cls = name!.className;
    expect(cls).toContain("leading-tight");
    expect(cls).toContain("truncate");
    expect(cls).toContain("max-w-40");
    expect(cls).not.toContain("font-mono");
    const figure = [...root.querySelectorAll("span")].find((s) => s.textContent === "12");
    expect(figure!.className).toContain("tabular-nums");
    expect(figure!.className).not.toContain("font-mono");
  });
});
