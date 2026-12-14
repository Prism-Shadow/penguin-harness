/**
 * Narrow-width provider disambiguation in PickerOverlay and full-list detail budgeting in slash-menu.
 *
 * - Given two `gpt-5` items (`openai-prod-us` vs `openai-prod-eu`) alongside a wide third item
 *   (`claude-opus-5-new-version-latest`), when rendered at 34 or 40 cols and filtered with `g`,
 *   both rows remain visually distinct with preserved suffixes, keep the exact same description
 *   column and panel height, stay within terminal width, and Ctrl+S saves the chosen provider.
 * - Given sufficient width (60 cols) or overflowing CJK/mixed descriptions (including a 1-col
 *   description slot), PickerOverlay shows full descriptions when they fit and CJK-safe
 *   middle-ellipsized suffixes without exceeding terminal width when they overflow.
 * - Given 65+ slash commands where the 65th item has both a long label and an overflowing
 *   description (smaller than the first 64 items' descriptions), selecting it shows both the full
 *   label and its description while preserving fixed menu height across selection and widths.
 */
import {
  stripTerminalSequences,
  visibleWidth,
  type AutocompleteItem,
} from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/tui/screen/copy.js";
import { PickerOverlay } from "../src/tui/screen/overlays.js";
import { renderSlashSuggestionMenu } from "../src/tui/screen/slash-menu.js";
import { createScreenTheme } from "../src/tui/screen/theme.js";
import type { PickerItem } from "../src/tui/screen/types.js";

const plainTheme = createScreenTheme(false);
const enCopy = getScreenCopy("en");

function descStartColumn(line: string, label: string): number {
  const afterLabel = line.indexOf(label) + label.length;
  const rest = line.slice(afterLabel);
  const offset = rest.search(/\S/);
  return offset === -1 ? -1 : afterLabel + offset;
}

describe("PickerOverlay provider description disambiguation", () => {
  const providerItems: readonly PickerItem<string>[] = [
    { id: "us", label: "gpt-5", value: "openai-prod-us/gpt-5", description: "openai-prod-us" },
    { id: "eu", label: "gpt-5", value: "openai-prod-eu/gpt-5", description: "openai-prod-eu" },
    {
      id: "claude",
      label: "claude-opus-5-new-version-latest",
      value: "anthropic/claude-opus-5-new-version-latest",
      description: "anthropic",
    },
  ];

  it.each([34, 40])(
    "at %d cols keeps duplicate gpt-5 providers distinct and columns stable after filtering g",
    (width) => {
      const saved: PickerItem<string>[] = [];
      const picker = new PickerOverlay(
        { title: "Switch model", items: providerItems, saveHint: "save default" },
        plainTheme,
        enCopy,
        {
          onSelect: (item) => saved.push(item),
          onCancel: () => {},
        },
        () => 24,
        () => width,
      );

      const before = picker.render(width);
      const beforeRows = before.filter((line) => line.includes("gpt-5"));
      expect(beforeRows).toHaveLength(2);
      const beforeCol = descStartColumn(beforeRows[0]!, "gpt-5");
      expect(beforeCol).toBeGreaterThan(0);
      expect(descStartColumn(beforeRows[1]!, "gpt-5")).toBe(beforeCol);

      picker.handleInput("g");
      const after = picker.render(width);
      expect(after).toHaveLength(before.length);
      for (const line of after) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      }

      const afterRows = after.filter((line) => line.includes("gpt-5"));
      expect(afterRows).toHaveLength(2);
      expect(descStartColumn(afterRows[0]!, "gpt-5")).toBe(beforeCol);
      expect(descStartColumn(afterRows[1]!, "gpt-5")).toBe(beforeCol);
      expect(afterRows[0]).toContain("-us");
      expect(afterRows[1]).toContain("-eu");
      expect(afterRows[0]!.trim()).not.toBe(afterRows[1]!.trim());

      picker.handleInput("\x1b[B");
      picker.handleInput("\x13");
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({ id: "eu", saveDefault: true });
    },
  );

  it("renders full descriptions when space allows and CJK-safe middle-ellipsis when constrained", () => {
    const items: readonly PickerItem<string>[] = [
      { id: "us", label: "gpt-5", value: "us", description: "中文接口-prod-us" },
      { id: "eu", label: "gpt-5", value: "eu", description: "中文接口-prod-eu" },
      {
        id: "tight",
        label: "a".repeat(31),
        value: "tight",
        description: "provider-one-col",
      },
    ];
    const picker = new PickerOverlay(
      { title: "Switch model", items },
      plainTheme,
      enCopy,
      { onSelect: () => {}, onCancel: () => {} },
      () => 24,
      () => 60,
    );

    const wideRows = picker.render(60).filter((line) => line.includes("gpt-5"));
    expect(wideRows[0]).toContain("中文接口-prod-us");
    expect(wideRows[1]).toContain("中文接口-prod-eu");

    const narrow = picker.render(40);
    for (const line of narrow) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(40);
    }
    const narrowRows = narrow.filter((line) => line.includes("gpt-5"));
    expect(narrowRows[0]).toContain("中文");
    expect(narrowRows[0]).toContain("-us");
    expect(narrowRows[1]).toContain("中文");
    expect(narrowRows[1]).toContain("-eu");
    const tightRow = narrow.find((line) => line.includes("a".repeat(31)));
    expect(tightRow).toContain("…");
  });
});

describe("renderSlashSuggestionMenu full-list detail budget", () => {
  it("reserves room for both overflowing label and description on a 65th item outside top-64", () => {
    const items: AutocompleteItem[] = [];
    for (let i = 0; i < 64; i += 1) {
      items.push({
        value: `cmd${i}`,
        label: `/cmd${i}`,
        description: "a".repeat(48),
      });
    }
    const targetLabel = "/very-long-command-name-beyond-primary-column";
    const targetDesc = "important-65th-description-overflows-col";
    items.push({
      value: targetLabel.slice(1),
      label: targetLabel,
      description: targetDesc,
    });

    const first = renderSlashSuggestionMenu({
      items,
      prefix: "/",
      selectedIndex: 0,
      maxVisible: 5,
      width: 60,
      paddingX: 1,
      theme: plainTheme,
    });
    const last = renderSlashSuggestionMenu({
      items,
      prefix: "/",
      selectedIndex: 64,
      maxVisible: 5,
      width: 60,
      paddingX: 1,
      theme: plainTheme,
    });

    expect(last.lines).toHaveLength(first.lines.length);
    const detailText = last.lines
      .slice(5, -1)
      .map((line) => stripTerminalSequences(line))
      .join("\n");
    expect(detailText).toContain("very-long-command");
    expect(detailText).toContain(targetDesc);

    // Narrow mode on the same array also accounts for wrapping beyond the 64th item.
    const narrowFirst = renderSlashSuggestionMenu({
      items,
      prefix: "/",
      selectedIndex: 0,
      maxVisible: 5,
      width: 30,
      paddingX: 1,
      theme: plainTheme,
    });
    const narrowLast = renderSlashSuggestionMenu({
      items,
      prefix: "/",
      selectedIndex: 64,
      maxVisible: 5,
      width: 30,
      paddingX: 1,
      theme: plainTheme,
    });
    expect(narrowLast.lines).toHaveLength(narrowFirst.lines.length);
    expect(narrowLast.lines.slice(5, -1).join("")).toContain("important-65th");
  });

  it("caps detail lines at 3 when a 65th item has both overflowing label and multi-line description", () => {
    const items: AutocompleteItem[] = [];
    for (let i = 0; i < 64; i += 1) {
      items.push({
        value: `short${i}`,
        label: `/s${i}`,
        description: "brief",
      });
    }
    items.push({
      value: "long-cmd",
      label: "/extra-long-slash-command-name-overflow",
      description:
        "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron",
    });

    const rendered = renderSlashSuggestionMenu({
      items,
      prefix: "/",
      selectedIndex: 64,
      maxVisible: 5,
      width: 56,
      paddingX: 1,
      theme: plainTheme,
    });

    // 5 visible rows + 3 detail lines + 1 scroll indicator = 9 lines
    expect(rendered.lines).toHaveLength(9);
    const detailLines = rendered.lines.slice(5, 8);
    expect(detailLines[0]).toContain("extra-long-slash");
    expect(detailLines[1]).toContain("alpha");
    expect(detailLines[2]!.trim().length).toBeGreaterThan(0);
  });
});
