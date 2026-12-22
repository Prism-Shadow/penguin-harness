/**
 * The hints about a workbench's pages, apart from the loads they follow:
 * - They wait until no load is running, and no longer than two seconds for one that never ends.
 * - Only what is under `ui/` is read, and only files the rules know.
 * - The same pages are not read twice; a newer load of the workbench stops the one before.
 * - A scan that fails is logged and leaves no hints.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { PageHints } from "../src/page-hints.js";

// Every rule told, whichever of them library/ui-rules/src/rules/switches.ts holds back for now.
vi.mock("@prismshadow/penguin-library-ui-rules", async (original) => {
  const rules = await original<typeof import("@prismshadow/penguin-library-ui-rules")>();
  const switches = { "*": "on" } as const;
  return {
    ...rules,
    hintsAside: (files: Parameters<typeof rules.hintsAside>[0], options = {}) =>
      rules.hintsAside(files, { ...options, switches }),
  };
});

interface File {
  rel: string;
  body: Uint8Array;
}
const file = (rel: string, text: string): File => ({ rel, body: new TextEncoder().encode(text) });
const SMALL = file("ui/style.css", ".a { font-size: 11px; }");

const read = (pages: PageHints, rev: string, ...files: File[]) =>
  new Promise<void>((resolve) => pages.read("w", rev, files, resolve));

afterEach(() => void vi.useRealTimers());

describe("the hints about a workbench's pages", () => {
  it("name the file and the line, and are kept for the revision they were read at", async () => {
    const pages = new PageHints(() => [], console.error);
    expect(pages.of("w", "r1")).toBeUndefined();
    await read(pages, "r1", SMALL);
    expect(pages.of("w", "r1")![0]).toMatch(/^ui\/style\.css:1 — .*0\.75rem/);
    expect(pages.of("w", "r2")).toBeUndefined();
    pages.forget("w");
    expect(pages.of("w", "r1")).toBeUndefined();
  });

  it("read the pages and nothing else: a workbench without any has none", async () => {
    const pages = new PageHints(() => [], console.error);
    expect(pages.of("w", null)).toEqual([]);
    const handler = file("index.ts", 'export const css = ".a { font-size: 11px; }";');
    await read(pages, "r1", handler, file("ui/logo.png", "\u0000"));
    expect(pages.of("w", "r1")).toEqual([]);
  });

  it("wait for the loads that are running", async () => {
    let end!: () => void;
    const load = new Promise<void>((resolve) => (end = resolve));
    const pages = new PageHints(() => [load], console.error);
    const done = read(pages, "r1", SMALL);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(pages.of("w", "r1")).toBeUndefined();
    end();
    await done;
    expect(pages.of("w", "r1")).toHaveLength(2);
  });

  it("do not wait forever for a load that hangs", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const pages = new PageHints(() => [new Promise(() => {})], console.error);
    const done = read(pages, "r1", SMALL);
    await vi.advanceTimersByTimeAsync(2_000);
    await done;
    expect(pages.of("w", "r1")).toHaveLength(2);
  });

  it("follow the newest load only", async () => {
    const pages = new PageHints(() => [], console.error);
    const first = vi.fn();
    pages.read("w", "r1", [SMALL], first);
    await read(pages, "r2", file("ui/style.css", ".a { color: var(--wb-ink); }"));
    expect(first).not.toHaveBeenCalled();
    expect(pages.of("w", "r2")).toEqual([]);
  });

  it("are left out, and the reason logged, when the pages cannot be read", async () => {
    const log = vi.fn();
    const pages = new PageHints(() => [], log);
    const broken = {
      rel: "ui/style.css",
      get body(): Uint8Array {
        throw new Error("the disk went away");
      },
    };
    await read(pages, "r1", broken);
    expect(pages.of("w", "r1")).toEqual([]);
    expect(log.mock.calls[0]![0]).toContain("the disk went away");
    await read(pages, "r2", SMALL);
    expect(pages.of("w", "r2")).toHaveLength(2);
  });
});
