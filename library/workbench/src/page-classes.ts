/**
 * The stylesheet of the classes a page puts on elements of its own.
 *
 * The component kit's sheet holds the utilities its components use and no others, so a page that
 * wrote `grid-cols-3` got it or not by chance. A page that draws with the kit therefore gets what it
 * names, compiled with the kit's own tokens and variants: `text-muted-foreground`, `md:grid-cols-2`
 * and `grid-cols-[1fr_20rem]` mean in a page what they mean in the app.
 *
 * The kit's classes are compiled along with them. Of two classes for one property the later rule
 * wins, and Tailwind puts them in the order that makes `w-1/2 sm:w-full` work, but only within one
 * sheet: with the page's alone behind the kit's, its `w-1/2` would beat the kit's `sm:w-full`.
 *
 * Every word of the sources is offered to Tailwind, which takes the classes and leaves the rest. A
 * class put together at run time (`"gap-" + n`) is in no source, so it is not found.
 */
import type { UiRuntime } from "./ui-runtime.js";

const SHEET = `@layer theme, base, components, utilities;
@import "theme.css" layer(theme);
@reference "kit.css";
@layer utilities { @tailwind utilities; }`;

/** The words of a source that may be classes: whatever stands between blanks and quotes. */
export function classCandidates(text: string): Set<string> {
  return new Set(text.split(/[\s"'`]+/).filter((word) => /^[-@!*\[a-z0-9]/.test(word)));
}

export async function compilePageClasses(
  runtime: UiRuntime,
  sources: readonly string[],
): Promise<string> {
  // Loaded here, and not with the server: most workbenches never need it.
  const { compile } = await import("tailwindcss");
  const compiler = await compile(SHEET, {
    base: "/",
    loadStylesheet: async (id) => ({
      path: `/${id}`,
      base: "/",
      content: runtime.classSource(id),
    }),
  });
  const kit = JSON.parse(runtime.classSource("candidates.json")) as string[];
  return compiler.build([
    ...new Set([...kit, ...sources.flatMap((text) => [...classCandidates(text)])]),
  ]);
}
