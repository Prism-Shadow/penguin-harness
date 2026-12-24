/**
 * A fade-through (DESIGN.md §Motion): one text takes another's place in a box that stays. Both
 * fades start on the same frame, so the exit's timing alone keeps the two texts apart. This plays
 * the real tokens: at no moment are the old and the new both at a fifth of their strength or more.
 * Under reduced motion the panels of Tabs and Dock cut: nothing outranks the kit's global jump.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { panelFadeThrough } from "../src/lib/presence";

const css = readFileSync(
  fileURLToPath(new URL("../src/styles/tokens.css", import.meta.url)),
  "utf8",
);

const ms = (spring: string) =>
  Number(css.match(new RegExp(`--duration-spring-${spring}: ([\\d.]+)ms;`))![1]);

/** The spring's `linear()` as a function of the share of its time that has passed. */
function curve(spring: string): (t: number) => number {
  const shared = css.match(new RegExp(`--ease-spring-${spring}: var\\(--ease-spring-([\\w-]+)\\);`));
  if (shared) return curve(shared[1]!);
  const stops = css
    .match(new RegExp(`--ease-spring-${spring}: linear\\((.*)\\);`))![1]!
    .split(", ");
  const points = stops.map((stop, i) => {
    const [value, at] = stop.split(" ");
    return { value: Number(value), at: at ? parseFloat(at) / 100 : i === 0 ? 0 : 1 };
  });
  return (t: number) => {
    const next = points.findIndex((p) => p.at >= t);
    if (next <= 0) return next === 0 ? points[0]!.value : 1;
    const [a, b] = [points[next - 1]!, points[next]!];
    return a.value + ((b.value - a.value) * (t - a.at)) / (b.at - a.at);
  };
}

/** The strongest the weaker of the two texts ever is, with the exit in `share` of effects.fast. */
function bothAtOnce(share: number, entrance: "effects-default" | "effects-fast") {
  const [exit, enter] = [curve("effects-fast"), curve(entrance)];
  let worst = 0;
  for (let t = 0; t < 400; t += 0.25)
    worst = Math.max(
      worst,
      Math.min(1 - exit(t / (ms("effects-fast") * share)), enter(t / ms(entrance))),
    );
  return worst;
}

/** The share of effects.fast the exit takes, as tokens.css writes it: at rest, then reduced. */
const shares = [
  ...css.matchAll(
    /--duration-spring-effects-through: calc\(var\(--duration-spring-effects-fast\) \/ (\d+)\)/g,
  ),
].map((m) => 1 / Number(m[1]));

describe("fade-through", () => {
  it("never shows both texts at a fifth of their strength", () => {
    expect(shares).toHaveLength(2);
    expect(bothAtOnce(shares[0]!, "effects-default")).toBeLessThan(0.2);
    expect(bothAtOnce(shares[1]!, "effects-fast")).toBeLessThan(0.2);
    // An exit on effects.fast itself would: the measure can tell.
    expect(bothAtOnce(1, "effects-default")).toBeGreaterThan(0.35);
  });

  it("starts the new panel on the frame the old one starts to leave", () => {
    expect(panelFadeThrough).not.toMatch(/delay-/);
    expect(panelFadeThrough).toContain(
      "data-ending-style:duration-(--duration-spring-effects-through)",
    );
  });

  it("lets the reduced-motion jump cut the panels", () => {
    expect(panelFadeThrough).not.toMatch(/motion-reduce:\S*(duration|ease)-/);
  });
});
