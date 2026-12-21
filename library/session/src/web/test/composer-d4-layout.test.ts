/**
 * Round d4 composer layout pins (W1), each with the earlier state it must keep:
 *
 * - The context popover's two lists share one grid: the parts legend bleeds into the panel's
 *   padding as the Top 5 ranking does (d3 put the ranking's text on the title's x), in the
 *   panel's 12px face with the ranking's row padding, so swatch x = title x and both lists'
 *   figures end on the header's edge.
 * - The permission chip's built-in "workspace-write-ask" preset reads "Write with ask" in
 *   English (whole beside the model's name at 1440); its name still truncates as the safety net
 *   d3 gave it, and it hides below a full-width composer (48rem, d5; 47rem since its card stands on the tray, E4), fading out on `motion-fit`, before the select values
 *   (45rem) and the model name (30.5rem).
 * - The call graph's node times use the app's duration notation ("1m5s"), not the kit's
 *   default ("1m 05s" / "1 分 05 秒").
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BUILTIN_PRESETS } from "@prismshadow/penguin-web/internal";

const source = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const classOf = (text: string, marker: string) => {
  const at = text.indexOf(marker);
  expect(at).toBeGreaterThanOrEqual(0);
  return text.slice(at, at + 800);
};

describe("context popover lists on one grid", () => {
  const gauge = source("../chat/context-gauge.tsx");
  it("bleeds the legend into the padding as the ranking rows do", () => {
    expect(gauge).toContain('<ul className="-mx-1.5 mt-1.5 flex flex-col">');
    // The ranking keeps d3's bleed (its text on the title's x).
    expect(gauge).toContain('"-mx-1.5 flex items-center gap-2 rounded-sm px-1.5 py-1');
  });
  it("sets legend rows in the ranking's padding and 12px face", () => {
    const legend = classOf(gauge, "<Toggle");
    for (const token of ["h-auto", "min-h-0", "px-1.5", "py-1", "text-xs", "font-normal"])
      expect(legend).toContain(token);
  });
});

describe("permission chip name", () => {
  it("names the ask-first workspace preset 'Write with ask' in English, zh unchanged", () => {
    const preset = BUILTIN_PRESETS.find((p) => p.id === "workspace-write-ask");
    expect(preset?.name).toBe("Write with ask");
    expect(preset?.nameZh).toBe("仅工作区可写并询问");
  });
  // Since the composer redesign the level is a quiet icon button, as skills beside it: its shield
  // (shape and tone) shows the level, its name lives in the tooltip and the accessible name, so
  // nothing in the row truncates or steps out at a width.
  it("is a quiet icon button whose name is the tooltip and the accessible name", () => {
    const select = source("../chat/permission-select.tsx");
    expect(select).toContain('size="icon-sm"');
    expect(select).toContain("aria-label={trigger}");
    expect(select).toContain("const trigger = `${P.label}: ${levelName}`");
    expect(select).not.toContain("max-w-36");
    expect(select).not.toContain("45rem");
    expect(select).not.toMatch(/@max-2xl|@2xl:/);
  });
});

describe("call graph node times", () => {
  it("use the app's formatter, live and settled", () => {
    const view = source("../chat/agent-topology-view.tsx");
    expect(view).toContain("format={humanizeDurationLive}");
    expect(view).toContain("format={humanizeDuration}");
  });
});
