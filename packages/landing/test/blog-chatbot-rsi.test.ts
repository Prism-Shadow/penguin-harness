import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { last, previous, r22, rounds } from "../src/blog-widgets/chatbot-rsi/common";
import { value } from "../src/blog-widgets/chatbot-rsi/curves";
import replay from "../src/blog-widgets/chatbot-rsi/case-replay.json";
import { composition, userTurnCounts } from "../src/blog-widgets/chatbot-rsi/examples";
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
    expect(rounds[last]!.passes[2]! - previous(last).passes[2]!).toBe(4);
  });

  it("preserves development passes while showing actual changes in held-out pairs", () => {
    rounds.forEach((r, i) => expect(r.passes[0]!).toBeGreaterThanOrEqual(previous(i).passes[0]!));
    expect(rounds.slice(3, 5).map((r) => [r.id, r.passes[2], r.pairs[2]])).toEqual([
      ["R04", 4, 1],
      ["R05", 4, 0],
    ]);
  });

  it("counts each dialogue once by task and by user turns", () => {
    expect(composition).toEqual([
      [120, 75, 45],
      [48, 30, 18],
      [48, 30, 18],
    ]);
    expect(
      userTurnCounts[0]!.map((_, i) => userTurnCounts.reduce((sum, row) => sum + row[i]!, 0)),
    ).toEqual([216, 56, 58, 48, 32, 16, 6]);
  });

  it("replays all five pairs first completed in R35 across the three splits", () => {
    const r34 = previous(last),
      r35 = rounds[last]!;
    expect([r34.id, r35.id]).toEqual(["R34", "R35"]);
    expect(replay.pairs.map((p) => p.id)).toEqual([
      "development-pair-clarify-002",
      "development-pair-clarify-005",
      "validation-pair-clarify-002",
      "test-pair-clarify-002",
      "test-pair-clarify-003",
    ]);
    ["development", "validation", "test"].forEach((split, i) => {
      const gained = replay.pairs.filter((p) => p.id.startsWith(split + "-"));
      expect(gained.length).toBe(r35.pairs[i]! - r34.pairs[i]!);
      expect(r35.passes[i]! - r34.passes[i]!).toBe([6, 2, 4][i]);
      for (const pair of gained) {
        expect(new Set(pair.conditions).size).toBe(2);
        expect(pair.replies[0]).toMatch(/。$/);
        expect(pair.replies[1]).toContain("？");
      }
    });
  });

  for (const lang of ["zh", "en"]) {
    it("renders all nine figures and the prompt guide in " + lang, () => {
      const body = readFileSync(
        join(__dirname, "../content/blog/chatbot-rsi." + lang + ".md"),
        "utf8",
      );
      const html = renderToStaticMarkup(createElement(PostBody, { body }));
      const prompt = body.indexOf('data-widget="rsi-prompts"');
      expect(prompt).toBeGreaterThan(body.indexOf("## 6. "));
      expect(html).toMatch(/class="rs-prompt-text"[^>]*>[^<]*\n[^<]*256[^<]*trajectory_full\.json/);
      expect(html.match(/class="rs-widget"/g)).toHaveLength(10);
      expect(html).toContain("rs-steps");
      expect(html).toContain("rs-step-skip");
      expect(html).toContain("R34 · answer_routing");
      expect(html).toContain("R35 · followup");
      expect(html).toContain("rs-interceptions");
      expect(html).toContain("R06 · knowledge");
      expect(html).toContain(replay.before);
      for (const reply of replay.pairs[0]!.replies) expect(html).toContain(reply);
      expect(html).toContain("rs-prompts");
      expect(html).toContain("# Shared work order");
      expect(html).toContain("## 3. Three-step task loop");
      expect(html).not.toContain("rs-roundbars");
      expect(html.match(/class="rs-plot"/g)).toHaveLength(2);
    });
  }
});
