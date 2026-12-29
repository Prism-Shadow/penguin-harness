/**
 * The memory-change card's header (features/chat/memory-changes-card.tsx), rendered to static
 * markup. The card's own brain mark leads it; a second brain glyph on the action would read as
 * a duplicate rather than as a way into the list.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryChangesCard } from "@prismshadow/penguin-library-session/web/chat/memory-changes-card";
import {
  deletedChangeKeys,
  type ScopeFiles,
} from "@prismshadow/penguin-library-session/web/chat/memory-nav";
import { type MemoryChangeRow, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";

afterEach(() => {
  setActiveStrings(zh);
});

describe("MemoryChangesCard rows", () => {
  const at = "2026-08-20T00:00:00.000Z";
  const listing: ScopeFiles[] = [
    {
      info: { scopeKey: "user", kind: "user" },
      files: [
        {
          name: "csv-tools.md",
          title: "csv-tools",
          description: "",
          size: 1,
          modifiedAt: at,
          files: [{ path: "csv-tools/dedupe.py", size: 1, modifiedAt: at }],
        },
        { name: "prefs.md", title: "prefs", description: "", size: 1, modifiedAt: at, files: [] },
      ],
      orphanFiles: [],
    },
  ];

  it("keeps a file written into a memory's folder, under that memory, and drops one deleted since", () => {
    const rows: MemoryChangeRow[] = [
      { scope: "user", file: "csv-tools/dedupe.py", op: "write" },
      { scope: "user", file: "prefs.md", op: "edit" },
      { scope: "user", file: "csv-tools.md", op: "write" },
      { scope: "user", file: "csv-tools/gone.py", op: "write" },
    ];
    const deletedKeys = deletedChangeKeys(listing, rows) ?? undefined;
    const html = renderToStaticMarkup(
      createElement(MemoryChangesCard, { rows, deletedKeys, onLocateChange: () => {} }),
    );
    // A row holds its full path in its text (the kit's path cut adds a title only while cut).
    const text = html.replace(/<[^>]+>/g, "");
    const order = ["csv-tools.md", "csv-tools/dedupe.py", "prefs.md"].map((p) => text.indexOf(p));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).not.toContain("gone.py");
  });
});
