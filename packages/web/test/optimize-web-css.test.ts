import { describe, expect, it } from "vitest";
import {
  debucketUniversalSelector,
  flattenAncestorIs,
  flattenNestedIsAncestors,
  optimizeWebCss,
  selectorSpecificity,
  unescapeCssIdent,
} from "../scripts/optimize-web-css.mjs";

describe("optimize-web-css", () => {
  it("unescapes CSS identifiers including hex escapes and escaped backslashes in one pass", () => {
    expect(unescapeCssIdent("bg-muted\\/50")).toBe("bg-muted/50");
    expect(unescapeCssIdent("\\32 xl\\:grid-cols-2")).toBe("2xl:grid-cols-2");
    expect(unescapeCssIdent("\\[\\&_svg\\]\\:size-4")).toBe("[&_svg]:size-4");
    expect(unescapeCssIdent("foo\\\\5bar")).toBe("foo\\5bar");
  });

  it("flattens :is(.dark *), :is(:where(...) *), and leading :is(X *) with identical specificity", () => {
    const cases: [string, string[]][] = [
      [".dark\\:bg-muted:is(.dark *)", [".dark .dark\\:bg-muted"]],
      [".pk-button-variant-outline:is(.dark *):hover", [".dark .pk-button-variant-outline:hover"]],
      [
        ".group-hover\\:opacity-100:is(:where(.group):hover *)",
        [":where(.group):hover .group-hover\\:opacity-100"],
      ],
      [
        ".pk-alert-title:is(:where(.group\\/alert)[data-has-icon] *)",
        [":where(.group\\/alert)[data-has-icon] .pk-alert-title"],
      ],
      [
        ":is(.pk-accordion-trigger *)[data-slot=accordion-trigger-icon]",
        [".pk-accordion-trigger [data-slot=accordion-trigger-icon]"],
      ],
      [
        ":is(.pk-subagent-chip-avatar>*)[data-slot=avatar]",
        [".pk-subagent-chip-avatar>[data-slot=avatar]"],
      ],
      [":is(.\\*\\:first\\:ps-2>*):first-child", [".\\*\\:first\\:ps-2>*:first-child"]],
      [".pk-item-size-xs:is(*)", [".pk-item-size-xs"]],
    ];

    for (const [input, expected] of cases) {
      const out = flattenAncestorIs(input);
      expect(out, input).toEqual(expected);
      const origSpec = selectorSpecificity(input);
      for (const s of out) {
        expect(selectorSpecificity(s), `${input} -> ${s}`).toEqual(origSpec);
      }
    }
  });

  it("does not flatten :is() when prefix has a combinator or inside :not()", () => {
    const withComb = ".a > .b:is(.dark *)";
    expect(flattenAncestorIs(withComb)).toEqual([withComb]);

    const insideNot = ".row:not(:is(.dark *))";
    expect(flattenAncestorIs(insideNot)).toEqual([insideNot]);

    const unequalNested = ".row:is(:is(.group, #pin) *)";
    expect(flattenNestedIsAncestors(unequalNested)).toEqual([unequalNested]);
  });

  it("debuckets universal :where() selectors in ui-theme and ui-base with identical specificity", () => {
    const s1 = ":root[data-theme=doodle] :where(.ui-edge,.ui-action,.ui-segmented)";
    const r1 = debucketUniversalSelector(s1, "ui-theme");
    expect(r1).toEqual([
      ":where(:root)[data-theme=doodle] .ui-edge",
      ":where(:root)[data-theme=doodle] .ui-action",
      ":where(:root)[data-theme=doodle] .ui-segmented",
    ]);
    for (const r of r1) expect(selectorSpecificity(r)).toEqual(selectorSpecificity(s1));

    const s2 = ":root[data-theme=geek] .ui-frame>:where([data-slot=head])";
    const r2 = debucketUniversalSelector(s2, "ui-theme");
    expect(r2).toEqual([":where(:root)[data-theme=geek] .ui-frame>[data-slot=head]"]);
    expect(selectorSpecificity(r2[0]!)).toEqual(selectorSpecificity(s2));

    const s3 = ".ui-shell[data-wallpaper] :where([data-wallpaper-surface=tone]:not(button,[role=dialog] *))";
    const r3 = debucketUniversalSelector(s3, "ui-base");
    expect(r3).toEqual([
      ":where(.ui-shell)[data-wallpaper] [data-wallpaper-surface=tone]:where(:not(button,[role=dialog] *))",
    ]);
    expect(selectorSpecificity(r3[0]!)).toEqual(selectorSpecificity(s3));
  });

  it("prunes dead utilities (including variant rules), dead nested .pk-* rules, and dead slots while keeping kit aria motion branches and keyframes", () => {
    const css = [
      "@layer utilities{",
      ".flex{display:flex}",
      ".bg-unused{background:red}",
      ".group-data-checked\\/dead\\:opacity-100:is(:where(.group\\/dead)[data-checked] *){opacity:1}",
      ".dark\\:bg-live:is(.dark *){background:blue}",
      ":where(.space-y-dead>:not(:last-child)){margin-bottom:1px}",
      "}",
      "@layer components.recipes{",
      ".style-penguin .pk-live{color:green}",
      ":where(.style-penguin .pk-dead-logo>:not(:last-child)){margin:0}",
      ".style-penguin :is(.pk-video-seek *)[data-slot=slider-track]{background:black}",
      ".style-penguin .pk-live:is([data-starting-style],[data-ending-style],[data-entering],[data-exiting]){opacity:0}",
      ".style-penguin .pk-live:not(.pk-dead-negated){display:block}",
      "}",
      "@keyframes used-kf{from{opacity:0}to{opacity:1}}",
      "@keyframes pk-loading-dot{from{opacity:0}to{opacity:1}}",
      ".pk-live{animation:used-kf 1s}",
    ].join("");
    const js = `
      const cls = "flex dark:bg-live pk-live";
      const el = { "data-slot": "slider-track" };
    `;

    const { code } = optimizeWebCss(css, js);
    expect(code).toContain(".flex{display:flex}");
    expect(code).toContain(".dark .dark\\:bg-live{background:blue}");
    expect(code).not.toContain("bg-unused");
    expect(code).not.toContain("group-data-checked");
    expect(code).not.toContain("space-y-dead");
    expect(code).not.toContain("pk-dead-logo");
    expect(code).not.toContain("pk-video-seek");
    // Negated `:not(.pk-dead-negated)` is ALWAYS true so must NOT be pruned
    expect(code).toContain(".pk-live:not(.pk-dead-negated){display:block}");
    // Runtime plugins and theme packs may use React Aria [data-entering]/[data-exiting] and kit @keyframes
    expect(code).toContain(
      ".pk-live:is([data-starting-style],[data-ending-style],[data-entering],[data-exiting]){opacity:0}",
    );
    expect(code).toContain("@keyframes used-kf");
    expect(code).toContain("@keyframes pk-loading-dot");
  });

  it("keeps all live rules from app and shared-penguin-ui chunks in one sheet in original cascade order", () => {
    const css = [
      "@layer ui-base{.showcase-card{padding:8px}.ui-shell{display:flex}}",
      "@layer utilities{",
      ".-mb-4{margin-bottom:-1rem}",
      ".row-span-2{grid-row:span 2/span 2}",
      ".row-start-1{grid-row-start:1}",
      "@media(width>=40rem){.sm\\:-mb-6{margin-bottom:-1.5rem}}",
      "}",
    ].join("");
    const appJs = `const a = "ui-shell row-start-1 sm:-mb-6";`;
    const sharedJs = `const s = "showcase-card -mb-4 row-span-2";`;

    const result = optimizeWebCss(css, "", {
      jsChunks: [appJs, sharedJs],
    });
    expect("sharedCss" in result).toBe(false);
    expect(result.code).toContain(".ui-shell{display:flex}");
    expect(result.code).toContain(".showcase-card{padding:8px}");
    // Original cascade order within @layer utilities must be preserved:
    // row-span-2 stays before row-start-1, and -mb-4 stays before sm:-mb-6
    expect(result.code.indexOf(".row-span-2{grid-row:span 2/span 2}")).toBeGreaterThan(-1);
    expect(result.code.indexOf(".row-span-2{grid-row:span 2/span 2}")).toBeLessThan(
      result.code.indexOf(".row-start-1{grid-row-start:1}"),
    );
    expect(result.code.indexOf(".-mb-4{margin-bottom:-1rem}")).toBeLessThan(
      result.code.indexOf(".sm\\:-mb-6{margin-bottom:-1.5rem}"),
    );
  });

  it("never merges selectors containing vendor-prefixed pseudo-elements or pseudo-classes", () => {
    const css = [
      "@layer utilities{",
      ".\\[\\&\\:\\:-moz-range-track\\]\\:h-1\\.5::-moz-range-track{height:.375rem}",
      ".\\[\\&\\:\\:-webkit-slider-runnable-track\\]\\:h-1\\.5::-webkit-slider-runnable-track{height:.375rem}",
      ".\\[\\&\\:\\:-webkit-slider-thumb\\]\\:box-border::-webkit-slider-thumb{box-sizing:border-box}",
      ".box-border{box-sizing:border-box}",
      ".a:-moz-focusring{outline:1px solid}",
      ".b:-webkit-autofill{outline:1px solid}",
      ".c::-ms-clear{display:none}",
      ".d{display:none}",
      "}",
    ].join("");
    const js = [
      `const slider = "[&::-moz-range-track]:h-1.5 [&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-thumb]:box-border box-border";`,
      `const extra = "a b c d";`,
    ].join("\n");

    const { code } = optimizeWebCss(css, js);
    expect(code).toContain(
      ".\\[\\&\\:\\:-moz-range-track\\]\\:h-1\\.5::-moz-range-track{height:.375rem}",
    );
    expect(code).toContain(
      ".\\[\\&\\:\\:-webkit-slider-runnable-track\\]\\:h-1\\.5::-webkit-slider-runnable-track{height:.375rem}",
    );
    expect(code).toContain(
      ".\\[\\&\\:\\:-webkit-slider-thumb\\]\\:box-border::-webkit-slider-thumb{box-sizing:border-box}",
    );
    expect(code).toContain(".box-border{box-sizing:border-box}");
    expect(code).toContain(".a:-moz-focusring{outline:1px solid}");
    expect(code).toContain(".b:-webkit-autofill{outline:1px solid}");
    expect(code).toContain(".c::-ms-clear{display:none}");
    expect(code).toContain(".d{display:none}");
    // None of the vendor-prefixed rules may appear in a comma-merged selector list
    expect(code).not.toMatch(/::?-(?:moz|webkit|ms|o)-[^,{]*,/i);
    expect(code).not.toMatch(/,[^}]*::?-(?:moz|webkit|ms|o)-/i);
  });

  it("does not strip .style-penguin after a combinator (keeps dead ancestor rules identical to base)", () => {
    const css = [
      "@layer components.recipes{",
      ":where([data-slot=tooltip-content]) .style-penguin .pk-kbd:is(.dark *){background:red}",
      "[data-slot=code-block]>.style-penguin .pk-code-block-actions:is([data-size=sm] *){inset:.375rem}",
      ":where([data-slot=card]) .style-penguin .pk-code-block-variant-default:is(.dark *){box-shadow:none}",
      ".style-penguin .pk-live{color:green}",
      "}",
    ].join("");
    const js = `
      const cls = "pk-kbd pk-code-block-actions pk-code-block-variant-default pk-live";
      const slots = { a: { "data-slot": "tooltip-content" }, b: { "data-slot": "code-block" }, c: { "data-slot": "card" } };
    `;

    const { code } = optimizeWebCss(css, js);
    expect(code).toContain(
      ":where([data-slot=tooltip-content]) .style-penguin .pk-kbd:is(.dark *){background:red}",
    );
    expect(code).toContain(
      "[data-slot=code-block]>.style-penguin .pk-code-block-actions:is([data-size=sm] *){inset:.375rem}",
    );
    expect(code).toContain(
      ":where([data-slot=card]) .style-penguin .pk-code-block-variant-default:is(.dark *){box-shadow:none}",
    );
    // Leading `.style-penguin ` is still stripped as on base
    expect(code).toContain(".pk-live{color:green}");
  });

  it("records template literal rawText so String.raw escaped Tailwind classes like calendar RTL chevrons are preserved", () => {
    const css = [
      "@layer utilities{",
      ".rtl\\:\\*\\*\\:\\[\\.rdp-button\\\\_next\\>svg\\]\\:rotate-180:where(:dir(rtl),[dir=rtl],[dir=rtl] *) .rdp-button_next>svg{rotate:180deg}",
      ".rtl\\:\\*\\*\\:\\[\\.rdp-button\\\\_previous\\>svg\\]\\:rotate-180:where(:dir(rtl),[dir=rtl],[dir=rtl] *) .rdp-button_previous>svg{rotate:180deg}",
      ".bg-unused{background:red}",
      "}",
    ].join("");
    const js = [
      "const next = String.raw`rtl:**:[.rdp-button\\_next>svg]:rotate-180`;",
      "const prev = String.raw`rtl:**:[.rdp-button\\_previous>svg]:rotate-180`;",
    ].join("\n");

    const { code } = optimizeWebCss(css, js);
    expect(code).toContain("rdp-button\\\\_next");
    expect(code).toContain("rdp-button\\\\_previous");
    expect(code).not.toContain("bg-unused");
  });

  it("does not reorder rules past conflicting cross-prefix shorthands, longhands, or aliases", () => {
    const pairs: [string, string, string][] = [
      ["white-space:nowrap", "text-wrap:balance", "white-space vs text-wrap"],
      ["columns:2", "column-count:3", "columns vs column-count"],
      ["columns:10rem", "column-width:8rem", "columns vs column-width"],
      ["word-wrap:break-word", "overflow-wrap:normal", "word-wrap vs overflow-wrap"],
      ["page-break-inside:avoid", "break-inside:auto", "page-break-inside vs break-inside"],
      ["page-break-after:always", "break-after:avoid", "page-break-after vs break-after"],
      ["-webkit-column-break-inside:avoid", "break-inside:auto", "column-break vs break"],
      ["grid-gap:1rem", "gap:2rem", "grid-gap vs gap"],
      ["grid-column-gap:1rem", "column-gap:2rem", "grid-column-gap vs column-gap"],
      ["color-adjust:exact", "print-color-adjust:economy", "color-adjust vs print-color-adjust"],
      ["-webkit-line-clamp:2", "max-lines:3", "line-clamp vs max-lines"],
      ["vertical-align:middle", "baseline-shift:super", "vertical-align vs baseline-shift"],
    ];

    for (const [outerDecl, midDecl, label] of pairs) {
      const css = `@layer utilities{.a{${outerDecl}}.mid{${midDecl}}.b{${outerDecl}}}`;
      const js = `const x = "a mid b";`;
      const { code } = optimizeWebCss(css, js);
      const idxA = code.indexOf(`.a{${outerDecl}}`);
      const idxMid = code.indexOf(`.mid{${midDecl}}`);
      const idxB = code.indexOf(`.b{${outerDecl}}`);
      expect(idxA, `${label}: .a preserved`).toBeGreaterThan(-1);
      expect(idxMid, `${label}: .mid preserved`).toBeGreaterThan(idxA);
      expect(idxB, `${label}: .b stays after .mid`).toBeGreaterThan(idxMid);
    }
  });

  it("coalesces non-conflicting @media blocks and merges identical bodies without breaking cascade order", () => {
    const css = [
      "@layer components.recipes{",
      "@media(hover:hover){.pk-a:hover{color:red}}",
      ".pk-b{padding:4px}",
      "@media(hover:hover){.pk-c:hover{color:red}}",
      // Intervening conflicting `color` rule prevents merging `.pk-d` into `.pk-e` across `.pk-mid`
      ".pk-d{color:blue}",
      ".pk-mid{color:green}",
      ".pk-e{color:blue}",
      "}",
    ].join("");
    const js = `const x = "pk-a pk-b pk-c pk-d pk-mid pk-e";`;
    const { code, stats } = optimizeWebCss(css, js);
    // The two @media(hover:hover) blocks coalesced (since `.pk-b` only writes `padding`) AND their identical bodies merged!
    expect(code).toContain("@media(hover:hover){.pk-a:hover,.pk-c:hover{color:red}}");
    expect(stats.coalescedAtBlocks).toBe(1);
    // `.pk-e` MUST stay AFTER `.pk-mid` because `.pk-mid` writes `color`!
    expect(code.indexOf(".pk-d{color:blue}")).toBeLessThan(code.indexOf(".pk-mid{color:green}"));
    expect(code.indexOf(".pk-mid{color:green}")).toBeLessThan(code.indexOf(".pk-e{color:blue}"));
  });

  it("preserves dynamic template-literal class prefixes and ignores regexes in JS chunks", () => {
    const css = [
      "@layer components.recipes{.pk-status-tone-success{color:green}.pk-unused{color:red}}",
      "@layer utilities{.bg-brand-500{background:blue}.bg-unused-900{background:black}}",
    ].join("");
    const js = [
      `const re = /"not a string/;`,
      "const status = (t) => `pk-status-tone-${t}`;",
      "const brand = (n) => `bg-brand-${n}`;",
    ].join("\n");
    const { code } = optimizeWebCss(css, js);
    expect(code).toContain(".pk-status-tone-success{color:green}");
    expect(code).toContain(".bg-brand-500{background:blue}");
    expect(code).not.toContain("pk-unused");
    expect(code).not.toContain("bg-unused-900");
  });
});
