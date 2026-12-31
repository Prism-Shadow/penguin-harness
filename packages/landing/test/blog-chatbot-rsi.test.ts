import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { last, previous, r22, rounds } from "../src/blog-widgets/chatbot-rsi/common";
import { value } from "../src/blog-widgets/chatbot-rsi/curves";
import { PostBody } from "../src/pages/blog-post";

describe("Chatbot-RSI replay", () => {
  it("keeps candidate and retained measurements separate", () => {
    expect(rounds).toHaveLength(35);
    expect(rounds[2]?.id).toBe("R03");
    expect(rounds.filter((r) => r.decision === "accepted")).toHaveLength(32);
    expect(rounds.find((r) => r.id === "R06")?.candidate).toBe(24);
    expect(rounds.find((r) => r.id === "R33")?.candidate).toBeNull();
    rounds.slice(1).forEach((r, i) => {
      const prior = previous(i + 1);
      expect(r.requests - prior.requests).toBeGreaterThan(0);
      if (r.decision === "accepted") expect(r.candidate).toBe(r.passes[0]);
      else expect(r.passes).toEqual(prior.passes);
    });
  });

  it("uses the correct denominators for the replay and the gap", () => {
    expect(rounds[r22]?.requests).toBe(157);
    expect(value("gap", r22, 0)).toBeCloseTo(8.333);
    expect(value("gap", last, 0)).toBeCloseTo(18.75);
    expect(value("points", last, 2)).toBeCloseTo((70 / 146) * 100);
    expect(value("pairs", last, 2)).toBeCloseTo((5 / 24) * 100);
    expect(value("gain", last, 2)).toBe(4);
  });

  for (const lang of ["zh", "en"]) {
    it("renders all eight figures in " + lang, () => {
      const body = readFileSync(
        join(__dirname, "../content/blog/chatbot-rsi." + lang + ".md"),
        "utf8",
      );
      const html = renderToStaticMarkup(createElement(PostBody, { body }));
      expect(html.match(/class="rs-widget"/g)).toHaveLength(8);
      expect(html.match(/class="rs-plot"/g)).toHaveLength(2);
    });
  }
});
