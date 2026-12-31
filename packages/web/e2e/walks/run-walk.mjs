/**
 * How a nightly spec takes a walk: what it needs, each step as a step of the test, and the cleaning
 * up. With WALK_SHOTS set to a directory, it photographs the page each step ended on, as
 * <directory>/<n>.png: `ctx.seen` where the walk left PenguinHarness, `ctx.page` otherwise.
 */
import path from "node:path";
import { test } from "@playwright/test";

export async function runWalk(walk, ctx) {
  const shots = process.env.WALK_SHOTS;
  await test.step("prepare", () => walk.prepare(ctx));
  for (const [at, step] of walk.steps.entries()) {
    await test.step(`step ${at + 1}`, async () => {
      await step(ctx);
      if (!shots) return;
      const seen = ctx.seen ?? ctx.page;
      // Panels slide in for a moment after what they hold is there.
      await seen.waitForTimeout(700);
      await seen.screenshot({ path: path.join(shots, ctx.lang, `${at + 1}.png`) });
    });
  }
  await test.step("clean up", () => walk.cleanUp(ctx));
}
