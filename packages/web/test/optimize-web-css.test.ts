import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildUsedIndex,
  debucketUniversalSelector,
  flattenAncestorIs,
  flattenNestedIsAncestors,
  isMergeSafeSelector,
  optimizeWebCss,
  scanBundleTokens,
  selectorSpecificity,
  unescapeCssIdent,
  verifyKitExtraCascade,
} from "../scripts/optimize-web-css.mjs";

describe("optimize-web-css", () => {
  // The kit's part() takes its recipe class whole (`part("div", "pk-inset-group")`), so the scan
  // sees the class. A bare "pk-" from a `pk-${name}` template is no prefix at all: it kept every
  // kit recipe in the eager sheet.
  it("keeps a part()'s recipe, ignores a bare pk- prefix, and drops a kit class nothing names", () => {
    const chunk = [
      "function part(t, r) { const s = r.slice(3); return (p) => h(t, { 'data-slot': s, className: cn(r, p.className) }); }",
      'const InsetGroup = part("div", "pk-inset-group");',
      "const legacy = (n) => cn(`pk-${n}`);",
      "const tone = (t) => `pk-status-tone-${t}`;",
      'const words = "suggestion";',
    ].join("\n");
    const scanned = scanBundleTokens({ jsChunks: [chunk] });
    expect(scanned.pkPrefixes).not.toContain("pk-");
    expect(scanned.pkPrefixes).toContain("pk-status-tone-");
    const used = buildUsedIndex(scanned);
    expect(used.isPkUsed("pk-inset-group")).toBe(true);
    expect(used.isPkUsed("pk-status-tone-busy")).toBe(true);
    expect(used.isPkUsed("pk-suggestion")).toBe(false);
    expect(used.isPkUsed("pk-context-menu-checkbox-item")).toBe(false);
    // The part's data-slot is derived from its recipe, so the recipe names the slot too.
    expect(used.isSlotUsed("inset-group")).toBe(true);
  });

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

    const s3 =
      ".ui-shell[data-wallpaper] :where([data-wallpaper-surface=tone]:not(button,[role=dialog] *))";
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

  it("emits pruned kit-owned recipes, slots, aria motion branches, keyframes, and @property into kitExtraCss in original layers and relative order while keeping pruned utilities dropped", () => {
    const css = [
      "@layer theme, base, components, utilities;",
      '@property --pk-live-var{syntax:"*";inherits:false}',
      '@property --pk-extra-var{syntax:"<number>";inherits:false;initial-value:0}',
      "@keyframes used-kf{from{opacity:0}to{opacity:1}}",
      "@keyframes pk-loading-dot{0%{--pk-extra-var:0;opacity:.3}to{--pk-extra-var:1;opacity:1}}",
      "@layer utilities{",
      ".flex{display:flex}",
      ".bg-unused-util{background:red}",
      "}",
      "@layer components.recipes{",
      ".style-penguin .pk-live{color:green;animation:used-kf 1s;opacity:var(--pk-live-var)}",
      ".style-penguin .pk-suggestion{border-radius:9999px;padding-inline:.75rem}",
      ".style-penguin .pk-context-menu-checkbox-item{display:flex;padding-left:2rem}",
      ".style-penguin .pk-context-menu-checkbox-item:is([data-starting-style],[data-ending-style],[data-entering],[data-exiting]){opacity:0}",
      ".style-penguin .pk-loading-dots-dot{animation:pk-loading-dot 1s infinite}",
      ".style-penguin .pk-field-group[data-slot=checkbox-group]{gap:.75rem}",
      "}",
      "@media(prefers-reduced-motion:reduce){",
      ".pk-toast,.pk-drawer-popup{transition-property:opacity!important}",
      "[data-slot=spinner],[data-slot=loading-dots]{animation:none}",
      "}",
    ].join("");
    const js = `
      const cls = "flex pk-live pk-toast pk-field-group";
      const s = { "data-slot": "spinner" };
    `;

    const { code, kitExtraCss, stats } = optimizeWebCss(css, js);

    // Main sheet keeps live rules and drops dead kit rules & dead utilities
    expect(code).toContain(".flex{display:flex}");
    expect(code).toContain(".pk-live{");
    expect(code).toContain(".pk-toast{transition-property:opacity!important}");
    expect(code).toContain("[data-slot=spinner]{animation:none}");
    expect(code).toContain("@keyframes used-kf");
    expect(code).toContain("@property --pk-live-var");
    expect(code).not.toContain("bg-unused-util");
    expect(code).not.toContain("pk-suggestion");
    expect(code).not.toContain("pk-context-menu-checkbox-item");
    expect(code).not.toContain("pk-drawer-popup");
    expect(code).not.toContain("checkbox-group");
    expect(code).not.toContain("loading-dots");
    expect(code).not.toContain("@keyframes pk-loading-dot");
    expect(code).not.toContain("@property --pk-extra-var");

    // kitExtraCss receives all pruned kit-owned rules in identical @layer names & relative order
    expect(kitExtraCss).toContain("@layer components.recipes{");
    expect(kitExtraCss).toContain(".pk-suggestion{border-radius:9999px;padding-inline:.75rem}");
    expect(kitExtraCss).toContain(".pk-context-menu-checkbox-item{display:flex;padding-left:2rem}");
    expect(kitExtraCss).toContain(
      ".pk-context-menu-checkbox-item:is([data-starting-style],[data-ending-style],[data-entering],[data-exiting]){opacity:0}",
    );
    expect(kitExtraCss).toContain(".pk-field-group[data-slot=checkbox-group]{gap:.75rem}");
    expect(kitExtraCss).toContain("@media(prefers-reduced-motion:reduce){");
    expect(kitExtraCss).toContain(".pk-drawer-popup{transition-property:opacity!important}");
    expect(kitExtraCss).toContain("[data-slot=loading-dots]{animation:none}");
    // Kit-extra-only @keyframes and transitive @property move cleanly into kitExtraCss
    expect(kitExtraCss).toContain("@keyframes pk-loading-dot");
    expect(kitExtraCss).toContain("@property --pk-extra-var");
    expect(stats.kitExtraKeyframes).toBe(1);
    expect(stats.kitExtraProperties).toBe(1);
    // Pruned Tailwind utilities stay pruned (never emitted to kitExtraCss)
    expect(kitExtraCss).not.toContain("bg-unused-util");
    expect(kitExtraCss).not.toContain("@layer utilities");
    // Relative order inside @layer components.recipes preserved
    expect(kitExtraCss.indexOf(".pk-suggestion")).toBeLessThan(
      kitExtraCss.indexOf(".pk-context-menu-checkbox-item"),
    );
    expect(kitExtraCss.indexOf(".pk-context-menu-checkbox-item")).toBeLessThan(
      kitExtraCss.indexOf(".pk-field-group[data-slot=checkbox-group]"),
    );

    // Build-time cascade proof passes on the emitted pair
    const report = verifyKitExtraCascade(code, kitExtraCss, {
      jsChunks: [js],
      unprunedCss: css,
    });
    expect(report.ok).toBe(true);
    expect(report.layers).toEqual(["components.recipes"]);
  });

  it("verifyKitExtraCascade fails if a kit-extra rule shares a class/attribute token set with main in the same layer, is live, or inverts cascade order", () => {
    const mainCss = [
      "@layer components.recipes{",
      ".pk-button{color:black}",
      ".pk-field-group[data-orientation=vertical]{gap:1rem}",
      "}",
    ].join("");

    // 1. Same class/attribute token set in the same layer fails
    expect(() =>
      verifyKitExtraCascade(mainCss, "@layer components.recipes{.pk-button{color:blue}}"),
    ).toThrow(/shares class\/attribute token set/);

    // 2. Live selector leaked into kit-extra fails when jsChunks are provided
    expect(() =>
      verifyKitExtraCascade(mainCss, "@layer components.recipes{.pk-live-only{color:red}}", {
        jsChunks: ['const x = "pk-button pk-live-only";'],
      }),
    ).toThrow(/is live in the host app bundle/);

    // 3. Unknown layer not in main fails
    expect(() =>
      verifyKitExtraCascade(mainCss, "@layer components.invented{.pk-dead{color:red}}"),
    ).toThrow(/absent from main sheet/);

    // 4. Subject-token equal-specificity order inversion relative to unprunedCss fails
    const unpruned = [
      "@layer components.recipes{",
      ".style-penguin .pk-field-group[data-slot=checkbox-group]{gap:.75rem}",
      ".style-penguin .pk-field-group[data-orientation=vertical]{gap:1rem}",
      "}",
    ].join("");
    expect(() =>
      verifyKitExtraCascade(
        mainCss,
        "@layer components.recipes{.pk-field-group[data-slot=checkbox-group]{gap:.75rem}}",
        { unprunedCss: unpruned },
      ),
    ).toThrow(/cascade order inversion/);
  });

  describe("verifyKitExtraCascade finds the element's name inside a list", () => {
    /** The two sheets that the build makes of these rules; the app draws pk-live and pk-row only. */
    const proof = (...rules: string[]) => {
      const unprunedCss = `@layer components.recipes{${rules.map((r) => `.style-penguin ${r}`).join("")}}`;
      const jsChunks = ['const x = "pk-live pk-row";'];
      const { code, kitExtraCss } = optimizeWebCss(unprunedCss, "", {
        jsChunks,
        emitKitExtra: true,
      });
      expect(code).toContain("pk-live");
      expect(kitExtraCss).toContain("pk-only");
      return () => verifyKitExtraCascade(code, kitExtraCss, { jsChunks, unprunedCss });
    };
    const inverted = /cascade order inversion/;
    const extra = ".pk-only[data-y]{gap:1rem}";

    it(":is(…), also with a selector or a list inside", () => {
      expect(proof(extra, ":is(.pk-live,.pk-only)[data-x]{gap:2rem}")).toThrow(inverted);
      expect(proof(extra, ":is(.pk-live,:is(.pk-other,.pk-only))[data-x]{gap:2rem}")).toThrow(
        inverted,
      );
      expect(
        proof(
          ".pk-only[data-y][data-z]{gap:1rem}",
          ":is(.pk-live,.pk-row>.pk-only)[data-x]{gap:2rem}",
        ),
      ).toThrow(inverted);
      // The source has them the other way round already, as the two sheets do.
      expect(proof(":is(.pk-live,.pk-only)[data-x]{gap:2rem}", extra)).not.toThrow();
      // The list names what stands around the element.
      expect(
        proof(".pk-only[data-y]{gap:1rem}", ":is(.pk-live,.pk-only) [data-x]{gap:2rem}"),
      ).not.toThrow();
    });

    it(":where(…)", () => {
      expect(proof(extra, ".pk-row>:where(.pk-live,.pk-only)[data-x]{gap:2rem}")).toThrow(inverted);
    });

    it(":not(…) names what the rule leaves out, and hides no name beside it", () => {
      const heavier = ".pk-only[data-y][data-z]{gap:1rem}";
      expect(proof(heavier, ":is(.pk-live,.pk-only:not(.pk-other))[data-x]{gap:2rem}")).toThrow(
        inverted,
      );
      expect(proof(heavier, ":is(.pk-live,.pk-row:not(.pk-only))[data-x]{gap:2rem}")).not.toThrow();
      expect(proof(extra, ".pk-row>:not(.pk-only){gap:2rem}", ".pk-live{gap:3rem}")).not.toThrow();
    });

    it("tells the parts of a transition from each other", () => {
      const list = (body: string) => `:is(.pk-live,.pk-only)[data-x]{${body}}`;
      const lasts = ".pk-only[data-y]{transition-duration:1s}";
      expect(proof(lasts, list("transition-property:none"))).not.toThrow();
      expect(proof(lasts, list("transition-duration:2s"))).toThrow(inverted);
      expect(proof(lasts, list("transition:none"))).toThrow(inverted);
      expect(proof(".pk-only[data-y]{transition:none}", list("transition-duration:2s"))).toThrow(
        inverted,
      );
    });
  });

  it("never merges selectors with experimental/non-baseline pseudos or nested :has() into selector lists", () => {
    expect(isMergeSafeSelector(".pk-a:hover")).toBe(true);
    expect(isMergeSafeSelector(".pk-a:has(>.pk-b):focus-visible")).toBe(true);
    expect(isMergeSafeSelector(".pk-a:heading")).toBe(false);
    expect(isMergeSafeSelector(".pk-a::scroll-button(up)")).toBe(false);
    expect(isMergeSafeSelector(".pk-a::search-text")).toBe(false);
    expect(isMergeSafeSelector("::highlight(pk-find)")).toBe(false);
    expect(isMergeSafeSelector(".pk-a:has(.pk-b:has(.pk-c))")).toBe(false);

    const css = [
      "@layer components.recipes{",
      ".style-penguin .pk-a{color:red}",
      ".style-penguin .pk-b:heading{color:red}",
      ".style-penguin .pk-c::scroll-button(up){color:red}",
      ".style-penguin .pk-d::search-text{color:red}",
      ".style-penguin .pk-e:has(.pk-x:has(.pk-y)){color:red}",
      ".style-penguin .pk-f{color:red}",
      "}",
    ].join("");
    const js = `const x = "pk-a pk-b pk-c pk-d pk-e pk-f pk-x pk-y";`;
    const { code } = optimizeWebCss(css, js);
    // Safe `.pk-a` and `.pk-f` stay separate across intervening conflicting color rules, and none of the unsafe pseudos are comma-merged
    expect(code).toContain(".pk-b:heading{color:red}");
    expect(code).toContain(".pk-c::scroll-button(up){color:red}");
    expect(code).toContain(".pk-d::search-text{color:red}");
    expect(code).toContain(".pk-e:has(.pk-x:has(.pk-y)){color:red}");
    expect(code).not.toMatch(/:heading[^,{]*,/);
    expect(code).not.toMatch(/::scroll-button[^,{]*,/);
    expect(code).not.toMatch(/::search-text[^,{]*,/);
  });

  // The build ends on a recipe whose weight the optimizer cannot tell. Compiled from the kit's
  // sources, so a new recipe is refused here and not first in the package.
  it("takes every rule of the kit's own stylesheet", async () => {
    const kit = fileURLToPath(new URL("../../kit/", import.meta.url));
    const { compile, optimize } = createRequire(`${kit}package.json`)(
      "@tailwindcss/node",
    ) as typeof import("@tailwindcss/node");
    const compiler = await compile(
      '@import "tailwindcss" source(none);\n@import "./src/styles/index.css";\n',
      { base: kit, onDependency() {} },
    );
    const css = optimize(compiler.build([]), { minify: true }).code;
    expect(css.match(/\.style-penguin /g)!.length).toBeGreaterThan(1000);
    const { stats } = optimizeWebCss(css, "", { jsChunks: [""], emitKitExtra: true });
    expect(stats.strippedStylePenguin).toBeGreaterThan(1000);
  }, 120_000);

  it("weighs :nth-child(… of S) as one class and the heaviest S", () => {
    expect(selectorSpecificity(".a:nth-child(2n + 1)")).toEqual([0, 2, 0]);
    expect(selectorSpecificity(".a:nth-last-child(1 of :not([b], span[c]))")).toEqual([0, 3, 1]);
    expect(selectorSpecificity(".a:nth-last-child(1 of:where(.b))")).toEqual([0, 2, 0]);
    const { code } = optimizeWebCss(
      "@layer components.recipes{.style-penguin .pk-a>.pk-b:nth-last-child(1 of:not([b],i[c])){color:red}}",
      "",
      { jsChunks: ['const c = "pk-a pk-b"'] },
    );
    expect(code).toContain(".pk-a>.pk-b:nth-last-child(1 of:not([b],i[c])){color:red}");
    expect(code).not.toContain(".style-penguin");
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

  it("writes a list that names several scrollers' vendor pseudo as one rule for each", () => {
    const css =
      "@layer components.recipes{.style-penguin .a::-webkit-scrollbar,.style-penguin .b::-webkit-scrollbar,.style-penguin .c,.style-penguin .d{width:11px}}";
    const js = 'const x = "a b c d";';
    const { code } = optimizeWebCss(css, js);
    expect(code).toContain(
      ".c,.d{width:11px}.a::-webkit-scrollbar{width:11px}.b::-webkit-scrollbar{width:11px}",
    );
    expect(() => verifyKitExtraCascade(code, "", { jsChunks: [js] })).not.toThrow();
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
      "@media(hover:hover){.style-penguin .pk-a:hover{color:red}}",
      ".style-penguin .pk-b{padding:4px}",
      "@media(hover:hover){.style-penguin .pk-c:hover{color:red}}",
      // Intervening conflicting `color` rule prevents merging `.pk-d` into `.pk-e` across `.pk-mid`
      ".style-penguin .pk-d{color:blue}",
      ".style-penguin .pk-mid{color:green}",
      ".style-penguin .pk-e{color:blue}",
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
      "@layer components.recipes{.style-penguin .pk-status-tone-success{color:green}.style-penguin .pk-unused{color:red}}",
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
