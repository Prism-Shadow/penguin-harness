/**
 * A file's code is drawn in the kit's inks, which know light and dark, wherever the tokenizer wrote a
 * colour of its own: in each token, and in the block. A line typed a moment ago has no token yet and
 * takes the block's ink: with the tokenizer's, it stood nearly black on the dark page.
 */
import { expect, it } from "vitest";
import { kitInk } from "../files/source";

it("leaves none of the tokenizer's inks, in no token and not in the block", () => {
  const inked = kitInk(
    '<pre class="shiki" style="background-color:#fff;--shiki-dark-bg:#24292e;color:#24292e;--shiki-dark:#e1e4e8" tabindex="0"><code>' +
      '<span class="line"><span style="color:#D73A49;--shiki-dark:#F97583">const</span>' +
      '<span style="color:#032F62;--shiki-dark:#9ECBFF"> "heron"</span></span></code></pre>',
  );
  expect(inked).toContain(
    'style="background-color:#fff;--shiki-dark-bg:#24292e;color:var(--code-foreground);--shiki-dark:var(--code-foreground)"',
  );
  expect(inked).toContain("color:var(--code-keyword);--shiki-dark:var(--code-keyword)");
  expect(inked).toContain("color:var(--code-string);--shiki-dark:var(--code-string)");
});

it("draws bold, italic and underlined words so in light and in dark", () => {
  expect(
    kitInk(
      '<span style="color:#005CC5;--shiki-light-font-weight:bold;--shiki-dark:#79B8FF;--shiki-dark-font-weight:bold"># Tide</span>',
    ),
  ).toContain('style="color:var(--code-tag);font-weight:bold;');
  expect(
    kitInk(
      '<span style="color:#24292E;--shiki-light-font-style:italic;--shiki-dark:#E1E4E8;--shiki-dark-font-style:italic">*i*</span>',
    ),
  ).toContain(";font-style:italic;");
});
