import { describe, expect, it } from "vitest";
// @ts-expect-error -- a plain .mjs build script, without declarations
import { dropDeadDeclarations, dropUnreadTailwindVariables } from "../scripts/dedupe-declarations.mjs";

const dedupe = (css: string) =>
  (dropDeadDeclarations(css) as { code: string; dropped: number }).code;

describe("dropping dead declarations from the built CSS", () => {
  it("drops a declaration the same block repeats later", () => {
    expect(
      dedupe(".a{-webkit-mask-image:var(--m);-webkit-mask-image:var(--m);mask-image:var(--m)}"),
    ).toBe(".a{-webkit-mask-image:var(--m);mask-image:var(--m)}");
    expect(dedupe(".a:after{content:var(--c);color:red;content:var(--c)}")).toBe(
      ".a:after{color:red;content:var(--c)}",
    );
  });

  it("keeps a real fallback: an earlier value a later one may not replace", () => {
    const css = ".a{width:max(55%,10px);width:max(round(55%,2px),10px)}";
    expect(dedupe(css)).toBe(css);
    const units = ".a{height:100vh;height:100dvh}";
    expect(dedupe(units)).toBe(units);
  });

  it("drops an earlier value that a later var() or custom property always overrides", () => {
    expect(dedupe(".a{line-height:var(--tw-leading,1.5);line-height:var(--lh)}")).toBe(
      ".a{line-height:var(--lh)}",
    );
    expect(dedupe(".a{--x:1px;--x:2px}")).toBe(".a{--x:2px}");
  });

  it("keeps an !important declaration a later normal one cannot override", () => {
    const css = ".a{color:red!important;color:var(--c)}";
    expect(dedupe(css)).toBe(css);
  });

  it("judges each run of declarations on its own, across nested rules and at-rules", () => {
    const nested = ".a{color:var(--c);&:hover{color:blue}color:var(--c)}";
    expect(dedupe(nested)).toBe(nested);
    expect(dedupe("@media (width>1px){.a{color:var(--c);color:var(--c)}}.a{color:var(--c)}")).toBe(
      "@media (width>1px){.a{color:var(--c)}}.a{color:var(--c)}",
    );
  });

  it("reads an escaped quote in a class name as part of the name, not as a string", () => {
    const rule = String.raw`.content-\[\'\'\]{content:"";color:var(--c);color:var(--c)}`;
    expect(dedupe(`${rule}.b{color:var(--c);color:var(--c)}`)).toBe(
      String.raw`.content-\[\'\'\]{content:"";color:var(--c)}.b{color:var(--c)}`,
    );
  });

  it("never splits strings or parentheses", () => {
    const css = '.a:after{content:"a;b}c";background:url("x;y")}';
    expect(dedupe(css)).toBe(css);
  });
});

describe("dropping Tailwind's private variables nobody reads", () => {
  const lean = (css: string) =>
    (dropUnreadTailwindVariables(css) as { code: string; dropped: number }).code

  it("drops an unread one with its @property, and what only that one read", () => {
    expect(
      lean(
        ".a{--tw-w:600;font-weight:600}.b{color:red;--tw-w:1}" +
          '.c{--tw-x:var(--tw-y);--tw-y:1px;top:0}@property --tw-w{syntax:"*";inherits:false}.d{top:1px}',
      ),
    ).toBe(".a{font-weight:600}.b{color:red}.c{top:0}.d{top:1px}")
  })

  it("keeps one that a value, a query or a transition names, and every name of our own", () => {
    for (const css of [
      '.a{--tw-w:1px}.b{width:var(--tw-w,2px)}@property --tw-w{syntax:"*";inherits:false}',
      ".a{--tw-w:1px}@container style(--tw-w:1px){.b{top:0}}",
      ".a{--tw-w:1px;transition-property:--tw-w}",
      ".a{--pk-w:1px;--w:2px}",
    ])
      expect(lean(css)).toBe(css)
  })
})
