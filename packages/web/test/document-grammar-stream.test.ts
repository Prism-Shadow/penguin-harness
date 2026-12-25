// @vitest-environment jsdom
/**
 * Streaming and settled parity for `documentGrammar` and `ReplyMarkdown`:
 *
 * - Given any document at rest (history replies, workspace FileDocument, PathCapsulesProvider),
 *   `documentGrammar` renders byte-for-byte identically to plain whole-document ReactMarkdown.
 * - Given a streaming reply (including nested-list definitions, HTML types 1-5, bracket math,
 *   Unicode-space-only lines U+3000/U+00A0/etc., and PathCapsulesProvider), settled DOM equals
 *   history DOM byte-for-byte (including inter-block text nodes, zero normalization) while
 *   leading blocks stay mounted across settle.
 * - Given a short reply (< 232ms) settling under fade reveal, `ReplyMarkdown` keeps
 *   `data-settling` across `transitioncancel` until `--pk-stream-veil` `transitionend`.
 * - Given a streaming `ReplyMarkdown` hidden and revealed by React 19 `<Activity>` (session
 *   switch mid-stream), restarted arrival animations are re-pinned synchronously before paint
 *   without waiting for `animationstart`.
 * - Given a streaming `ReplyMarkdown` whose arrivals finish fading (or that unmounts mid-stream),
 *   its MutationObservers are disconnected and its `animationstart` listener is removed.
 */
import * as React from "react";
import { Activity, act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentReader, Markdown } from "@prismshadow/penguin-kit";
import {
  REHYPE_PLUGINS,
  REMARK_PLUGINS,
  UiStringsProvider,
  useMarkdownReader,
} from "@prismshadow/penguin-ui";
import { FileDocument } from "@prismshadow/penguin-library-workspace/web/files/reader-tools";
import { PathCapsulesProvider } from "@prismshadow/penguin-library-organization/web";
import { ReplyMarkdown } from "@prismshadow/penguin-library-session/web/chat/reply-markdown";
import { SessionUiStateProvider } from "@prismshadow/penguin-library-session/web/chat/session-ui-state";
import { uiStringsFor } from "../src/lib/ui-strings";
import { documentGrammar } from "../src/lib/document-grammar";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const RICH_DOC = [
  "# Release Summary",
  "",
  "Checking **粗体（注）**后面 and `npm run build`。Also（`pnpm test`）works, ~100ms, ~~old~~, https://example.com/a(b).",
  "",
  "Links: [safe](https://example.com/docs) and [bad](javascript:alert(1)).",
  "",
  "Inline math $E = mc^2$ and punctuation $x + 1$, plus display math:",
  "",
  "$$",
  "\\sqrt{x^2 + y^2} + \\underbrace{a + b}_{n} \\xrightarrow{f} c",
  "$$",
  "",
  "| Metric | Before | After |",
  "| :--- | :---: | ---: |",
  "| Frame time | 18.4ms | 11.2ms |",
  "| Notes | Long descriptive cell that wraps cleanly | OK |",
  "",
  "- [x] Done task with [link](https://example.com/task)",
  "- [ ] Pending task",
  "",
  "Raw HTML stays escaped: <script>alert(1)</script> <!-- hidden -->",
  "",
  "```ts",
  "export const x = 1;",
  "```",
].join("\n");

const FOOTNOTE_AND_REF_DOC = [
  "See [the spec][spec] and this note[^1].",
  "",
  "[spec]: https://example.com/spec",
  "[^1]: Footnote body with `code`.",
].join("\n");

const CITATION_DOC =
  "Claim one [1] and missing [9] in `code [1]` and [link [1]](https://example.com).";

const CITATIONS = [{ url: "https://example.com/src-1", title: "Source One", summary: "Excerpt" }];

const WHOLE_PIPELINE = {
  components: documentGrammar.components,
  remarkPlugins: documentGrammar.remarkPlugins,
  rehypePlugins: documentGrammar.rehypePlugins,
  streamingRehypePlugins: documentGrammar.streamingRehypePlugins,
  splitBlocks: false,
};

/** Normalize only Base UI's generated `useId()` tooltip IDs; never strip DOM text/newlines. */
const stripGeneratedIds = (html: string) => html.replace(/id="base-ui-[^"]+"/g, 'id="base-ui-ID"');

const snapshotChildNodes = (el: Element) =>
  Array.from(el.childNodes).map((n) => [
    n.nodeType,
    n.nodeName,
    n.nodeType === 3 ? n.textContent : "",
  ]);

const roots: Root[] = [];
const containers: HTMLDivElement[] = [];

afterEach(async () => {
  for (const r of roots.splice(0)) {
    await act(async () => {
      r.unmount();
    });
  }
  for (const c of containers.splice(0)) c.remove();
});

function mountDom(node: React.ReactElement): {
  container: HTMLDivElement;
  rerender: (next: React.ReactElement) => Promise<void>;
  unmount: () => Promise<void>;
} {
  const container = document.createElement("div");
  document.body.appendChild(container);
  containers.push(container);
  const root = createRoot(container);
  roots.push(root);
  return {
    container,
    rerender: async (next) => {
      await act(async () => {
        root.render(next);
      });
    },
    unmount: async () => {
      const idx = roots.indexOf(root);
      if (idx >= 0) roots.splice(idx, 1);
      await act(async () => {
        root.unmount();
      });
    },
  };
}

describe("documentGrammar streaming and settled DOM parity", () => {
  it("matches whole-document rendering across a full corpus (including Unicode-space lines) at rest and after settle without normalization", async () => {
    const fixtures: Array<[string, string]> = [
      [
        "nested list with 4-space indented link definition",
        [
          "Read [the nested guide][g1] first.",
          "",
          "- level 1",
          "  - level 2",
          "",
          "    [g1]: https://example.com/guide",
        ].join("\n"),
      ],
      [
        "nested list with indented footnote definition",
        [
          "Result verified[^fn1].",
          "",
          "- item a",
          "  - item b",
          "",
          "    [^fn1]: Indented footnote explanation.",
        ].join("\n"),
      ],
      [
        "bracket display math containing blank lines",
        ["Before math.", "", "\\[", "a = 1", "", "b = 2", "\\]", "", "After math."].join("\n"),
      ],
      [
        "HTML types 1-5 containing blank lines",
        [
          "Start.",
          "",
          "<?pi line 1",
          "",
          "line 2?>",
          "",
          "<!DOCTYPE html",
          "",
          "SYSTEM>",
          "",
          "<![CDATA[",
          "alpha",
          "",
          "beta",
          "]]>",
          "",
          "<!-- c1",
          "",
          "c2 -->",
          "",
          "<script>",
          "const a = 1;",
          "",
          "const b = 2;",
          "</script>",
          "",
          "End.",
        ].join("\n"),
      ],
      [
        "U+3000 ideographic space mid-paragraph and standalone",
        "第一行\n\u3000\n第二行\n\n\u3000\n\n第三行",
      ],
      ["U+00A0 NBSP mid-paragraph and standalone", "a\n\u00A0\nb\n\n\u00A0\n\nc"],
      [
        "other Unicode spaces, BOM, vertical tab, and form feed",
        "p1\n\u2002\np1b\n\n\u2003\n\n\u2009\n\n\u202F\n\n\u205F\n\n\uFEFF\n\nv1\n\v\nv2\n\n\f\n\nend",
      ],
      [
        "CRLF with U+3000 and real CRLF blank lines",
        "第一行\r\n\u3000\r\n第二行\r\n\r\n\u3000\r\n\r\n第三行",
      ],
      ["rich document (headings, tables, math, tasks, raw HTML, fences)", RICH_DOC],
      ["footnotes and reference links", FOOTNOTE_AND_REF_DOC],
    ];

    for (const [label, source] of fixtures) {
      expect(
        renderToStaticMarkup(React.createElement(Markdown, { pipeline: documentGrammar }, source)),
        `${label} (at rest)`,
      ).toBe(
        renderToStaticMarkup(React.createElement(Markdown, { pipeline: WHOLE_PIPELINE }, source)),
      );

      const streamed = mountDom(React.createElement("div"));
      const history = mountDom(React.createElement("div"));
      await streamed.rerender(
        React.createElement(
          Markdown,
          { pipeline: documentGrammar, streaming: true },
          source.slice(0, Math.max(1, Math.floor(source.length / 2))),
        ),
      );
      await streamed.rerender(
        React.createElement(Markdown, { pipeline: documentGrammar, streaming: false }, source),
      );
      await history.rerender(
        React.createElement(Markdown, { pipeline: WHOLE_PIPELINE, streaming: false }, source),
      );
      const streamedHost = streamed.container.querySelector('[data-slot="markdown"]')!;
      const historyHost = history.container.querySelector('[data-slot="markdown"]')!;
      expect(streamedHost.innerHTML, `${label} (settled innerHTML)`).toBe(historyHost.innerHTML);
      expect(snapshotChildNodes(streamedHost), `${label} (settled childNodes)`).toEqual(
        snapshotChildNodes(historyHost),
      );
    }
  });

  it("matches citations, block trailers, malformed KaTeX, PathCapsulesProvider, and workspace FileDocument byte-for-byte", async () => {
    const trailer = (hrefs: string[]) =>
      React.createElement("div", { "data-trailer": hrefs.join(",") });
    expect(
      stripGeneratedIds(
        renderToStaticMarkup(
          React.createElement(
            Markdown,
            { pipeline: documentGrammar, citations: CITATIONS, blockTrailer: trailer },
            CITATION_DOC,
          ),
        ),
      ),
    ).toBe(
      stripGeneratedIds(
        renderToStaticMarkup(
          React.createElement(
            Markdown,
            { pipeline: WHOLE_PIPELINE, citations: CITATIONS, blockTrailer: trailer },
            CITATION_DOC,
          ),
        ),
      ),
    );

    const broken = "Broken math: $$\\invalidcommand{$$";
    expect(
      renderToStaticMarkup(React.createElement(Markdown, { pipeline: documentGrammar }, broken)),
    ).toBe(
      renderToStaticMarkup(React.createElement(Markdown, { pipeline: WHOLE_PIPELINE }, broken)),
    );
    expect(
      renderToStaticMarkup(
        React.createElement(
          ReactMarkdown,
          { remarkPlugins: REMARK_PLUGINS, rehypePlugins: REHYPE_PLUGINS },
          broken,
        ),
      ),
    ).toContain("katex");

    // PathCapsulesProvider + documentGrammar streaming keeps leading DOM mounted on settle and
    // matches history byte-for-byte.
    const pathDoc = [
      "See <app_data_dir>/organizations/co/workspace/report.md and `session-2026-12-20-10-00-00-12345678`.",
      "",
      "Also /Users/x/proj_1/organizations/co/handbook/ and session-2026-12-20-10-00-00-abcdef01.",
    ].join("\n");
    const streamed = mountDom(React.createElement("div"));
    const history = mountDom(React.createElement("div"));
    const firstPart = pathDoc.slice(0, pathDoc.indexOf("Also") + 4);
    await streamed.rerender(
      React.createElement(PathCapsulesProvider, {
        projectId: "proj_1",
        children: React.createElement(
          Markdown,
          { pipeline: documentGrammar, streaming: true },
          firstPart,
        ),
      }),
    );
    const firstP = streamed.container.querySelector("p");
    await streamed.rerender(
      React.createElement(PathCapsulesProvider, {
        projectId: "proj_1",
        children: React.createElement(
          Markdown,
          { pipeline: documentGrammar, streaming: false },
          pathDoc,
        ),
      }),
    );
    await history.rerender(
      React.createElement(PathCapsulesProvider, {
        projectId: "proj_1",
        children: React.createElement(
          Markdown,
          { pipeline: WHOLE_PIPELINE, streaming: false },
          pathDoc,
        ),
      }),
    );
    expect(streamed.container.querySelector("p")).toBe(firstP);
    const streamedMd = streamed.container.querySelector('[data-slot="markdown"]')!;
    const historyMd = history.container.querySelector('[data-slot="markdown"]')!;
    expect(stripGeneratedIds(streamedMd.innerHTML)).toBe(stripGeneratedIds(historyMd.innerHTML));
    expect(snapshotChildNodes(streamedMd)).toEqual(snapshotChildNodes(historyMd));

    // Workspace FileDocument at rest renders whole document identically to plain whole-doc reader.
    const readerOpts = { isFindKey: () => false, findShortcut: "Cmd+F" };
    function FileReaderHarness() {
      const reader = useMarkdownReader(readerOpts);
      return React.createElement(FileDocument, { reader, text: RICH_DOC });
    }
    function WholeReaderHarness() {
      const reader = useMarkdownReader(readerOpts);
      return React.createElement(DocumentReader, {
        reader,
        outlineLabel: uiStringsFor("en").reader.outline,
        text: RICH_DOC,
        pipeline: WHOLE_PIPELINE,
        components: {
          div: ({
            node: _n,
            className,
            children,
            ...rest
          }: React.ComponentProps<"div"> & { node?: unknown }) =>
            className === "md-table"
              ? React.createElement(React.Fragment, null, children)
              : React.createElement("div", { ...rest, className }, children),
        },
      });
    }
    const fileMount = mountDom(React.createElement("div"));
    const wholeMount = mountDom(React.createElement("div"));
    await fileMount.rerender(
      React.createElement(UiStringsProvider, {
        strings: uiStringsFor("en"),
        children: React.createElement(FileReaderHarness),
      }),
    );
    await wholeMount.rerender(
      React.createElement(UiStringsProvider, {
        strings: uiStringsFor("en"),
        children: React.createElement(WholeReaderHarness),
      }),
    );
    const fileMd = fileMount.container.querySelector('[data-slot="markdown"]')!;
    const wholeMd = wholeMount.container.querySelector('[data-slot="markdown"]')!;
    expect(fileMd.innerHTML).toBe(wholeMd.innerHTML);
    expect(snapshotChildNodes(fileMd)).toEqual(snapshotChildNodes(wholeMd));
  });
});

describe("ReplyMarkdown veil, Activity reveal re-pinning, and observer disconnect", () => {
  const FROST_TOKENS = {
    "--ui-stream-reveal": "fade",
    "--ui-stream-rate": "220",
    "--ui-dur-reveal": "360ms",
  };

  function applyFrost() {
    for (const [k, v] of Object.entries(FROST_TOKENS)) {
      document.documentElement.style.setProperty(k, v);
    }
  }

  function makeNative<T extends (...args: never[]) => unknown>(fn: T): T {
    Object.defineProperty(fn, "toString", {
      value: () => "function getAnimations() { [native code] }",
    });
    return fn;
  }

  it("keeps data-settling across transitioncancel on short replies (< 232ms) until transitionend", async () => {
    vi.useFakeTimers({
      toFake: [
        "setTimeout",
        "clearTimeout",
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "performance",
      ],
    });
    applyFrost();
    const origGetAnimations = (Element.prototype as { getAnimations?: unknown }).getAnimations;
    Object.defineProperty(Element.prototype, "getAnimations", {
      configurable: true,
      value: makeNative(() => []),
    });
    try {
      const { container, rerender } = mountDom(React.createElement("div"));
      await rerender(React.createElement(ReplyMarkdown, { text: "Short", streaming: true }));
      await act(async () => {
        vi.advanceTimersByTime(60);
      });
      await rerender(React.createElement(ReplyMarkdown, { text: "Short", streaming: false }));
      await act(async () => {
        vi.advanceTimersByTime(60);
      });
      const hostEl = container.querySelector('[data-slot="markdown"]')!;
      expect(hostEl.getAttribute("data-state")).toBe("done");
      expect(hostEl.hasAttribute("data-settling")).toBe(true);

      const cancelEv = new Event("transitioncancel", { bubbles: true });
      Object.defineProperty(cancelEv, "propertyName", { value: "--pk-stream-veil" });
      await act(async () => {
        hostEl.dispatchEvent(cancelEv);
      });
      expect(hostEl.hasAttribute("data-settling")).toBe(true);

      const endEv = new Event("transitionend", { bubbles: true });
      Object.defineProperty(endEv, "propertyName", { value: "--pk-stream-veil" });
      await act(async () => {
        hostEl.dispatchEvent(endEv);
      });
      expect(hostEl.hasAttribute("data-settling")).toBe(false);
    } finally {
      vi.useRealTimers();
      document.documentElement.removeAttribute("style");
      if (origGetAnimations === undefined) {
        delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
      } else {
        Object.defineProperty(Element.prototype, "getAnimations", {
          configurable: true,
          value: origGetAnimations,
        });
      }
    }
  });

  it("shows words left mid-fade in full ink on React <Activity> reveal, fades what comes after, and disconnects observers once arrivals clear (Item 13 & D4)", async () => {
    vi.useFakeTimers({
      toFake: [
        "setTimeout",
        "clearTimeout",
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "performance",
      ],
    });
    applyFrost();
    const origGetAnimations = (Element.prototype as { getAnimations?: unknown }).getAnimations;
    const anims = new WeakMap<Element, Array<{ startTime: number | null }>>();
    const isHidden = (el: Element): boolean => {
      for (let p: HTMLElement | null = el as HTMLElement; p; p = p.parentElement) {
        if (p.style.display === "none" || p.hidden) return true;
      }
      return false;
    };
    Object.defineProperty(Element.prototype, "getAnimations", {
      configurable: true,
      value: makeNative(function (this: Element) {
        // Real browsers return no animations while an ancestor has display:none, and create a
        // fresh unpinned Animation (startTime = null) when display:none is removed.
        if (isHidden(this)) {
          anims.delete(this);
          return [];
        }
        if (!this.hasAttribute("data-arrive")) return [];
        let list = anims.get(this);
        if (!list) {
          list = [{ startTime: null }];
          anims.set(this, list);
        }
        return list;
      }),
    });

    const addSpy = vi.spyOn(HTMLElement.prototype, "addEventListener");
    const removeSpy = vi.spyOn(HTMLElement.prototype, "removeEventListener");
    const disconnectSpy = vi.spyOn(MutationObserver.prototype, "disconnect");

    let setMode: ((m: "visible" | "hidden") => void) | null = null;
    let setReply: ((r: { text: string; streaming: boolean }) => void) | null = null;
    function Harness() {
      const [mode, updateMode] = React.useState<"visible" | "hidden">("visible");
      const [reply, updateReply] = React.useState({ text: "", streaming: true });
      setMode = updateMode;
      setReply = updateReply;
      return React.createElement(Activity, {
        mode,
        children: React.createElement(
          "div",
          { "data-testid": "session-pane" },
          React.createElement(ReplyMarkdown, { text: reply.text, streaming: reply.streaming }),
        ),
      });
    }

    try {
      const { container } = mountDom(React.createElement("div"));
      const root = roots[roots.length - 1]!;
      await act(async () => {
        root.render(React.createElement(Harness));
      });
      await act(async () => {
        setReply?.({ text: "Streaming words arriving now ", streaming: true });
      });
      await act(async () => {
        vi.advanceTimersByTime(80);
      });

      const host = container.querySelector('[data-slot="markdown"]')!;
      const arriving = [...host.querySelectorAll("[data-arrive]")];
      expect(arriving.length).toBeGreaterThan(0);
      for (const el of arriving) {
        const expected = Number(el.getAttribute("data-arrive"));
        expect(anims.get(el)?.[0]?.startTime).toBe(expected);
      }

      // Hide session via <Activity mode="hidden"> (session switch away mid-stream).
      await act(async () => {
        setMode?.("hidden");
      });
      // Simulate browser cancelling CSS animations while hidden.
      for (const el of arriving) {
        expect(isHidden(el)).toBe(true);
        anims.delete(el);
      }

      // Reveal session via <Activity mode="visible"> (session switch back mid-stream).
      // What was there stands in full ink: no run of it is left to fade a second time.
      await act(async () => {
        setMode?.("visible");
      });
      expect(isHidden(host)).toBe(false);
      expect(host.textContent!.trim()).toBe("Streaming words arriving now");
      expect(host.querySelector("[data-arrive]")).toBeNull();

      // What comes from then on fades in, pinned to its arrival.
      await act(async () => {
        setReply?.({ text: "Streaming words arriving now and later ", streaming: true });
      });
      await act(async () => {
        vi.advanceTimersByTime(80);
      });
      const later = [...host.querySelectorAll("[data-arrive]")];
      expect(later.length).toBeGreaterThan(0);
      for (const el of later) {
        expect(anims.get(el)?.[0]?.startTime).toBe(Number(el.getAttribute("data-arrive")));
      }

      // D4: Finish stream and let arrivals expire -> observers disconnect and listener is removed.
      const disconnectsBefore = disconnectSpy.mock.calls.length;
      const animAdds = addSpy.mock.calls.filter((c) => c[0] === "animationstart").length;
      await act(async () => {
        setReply?.({ text: "Streaming words arriving now and later done.", streaming: false });
      });
      await act(async () => {
        vi.advanceTimersByTime(1500);
      });
      expect(host.querySelector("[data-arrive]")).toBeNull();
      expect(disconnectSpy.mock.calls.length).toBeGreaterThan(disconnectsBefore);
      const animRemoves = removeSpy.mock.calls.filter((c) => c[0] === "animationstart").length;
      expect(animRemoves).toBeGreaterThanOrEqual(animAdds);
    } finally {
      vi.useRealTimers();
      addSpy.mockRestore();
      removeSpy.mockRestore();
      disconnectSpy.mockRestore();
      document.documentElement.removeAttribute("style");
      if (origGetAnimations === undefined) {
        delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
      } else {
        Object.defineProperty(Element.prototype, "getAnimations", {
          configurable: true,
          value: origGetAnimations,
        });
      }
    }
  });
});

/**
 * The theme's reveal (`data-reveal`, which the kit's `pk-reply-arrival` keys on) belongs to a reply
 * arriving while the reader watches (the motion audit's F2):
 * - Given a finished reply rendered again (history, a conversation switch), it carries no
 *   `data-reveal`, so nothing blurs back in.
 * - Given a reply streaming under a fading theme, it carries `data-reveal="fade"` (the reader sheet
 *   keys its veil on it) and drops it once settled.
 * - Given a theme that shows the stream at once, the block's own reveal plays once: the attribute
 *   goes after `pk-reply-arrival` ends, and a reply mounted again mid-stream (its conversation was left and
 *   opened again) does not replay it.
 */
describe("ReplyMarkdown reveals only what arrives live", () => {
  afterEach(() => {
    document.documentElement.removeAttribute("style");
  });

  it("renders a finished reply with no reveal", async () => {
    document.documentElement.style.setProperty("--ui-stream-reveal", "fade");
    const { container, rerender } = mountDom(React.createElement("div"));
    await rerender(React.createElement(ReplyMarkdown, { text: "Done already.", streaming: false }));
    const hostEl = container.querySelector('[data-slot="markdown"]')!;
    expect(hostEl.getAttribute("data-state")).toBe("done");
    expect(hostEl.hasAttribute("data-reveal")).toBe(false);
  });

  it("reveals a streaming reply under its theme's style", async () => {
    document.documentElement.style.setProperty("--ui-stream-reveal", "fade");
    const { container, rerender } = mountDom(React.createElement("div"));
    await rerender(React.createElement(ReplyMarkdown, { text: "Arriving", streaming: true }));
    const hostEl = container.querySelector('[data-slot="markdown"]')!;
    expect(hostEl.getAttribute("data-reveal")).toBe("fade");
  });

  it("plays an instant theme's block reveal once, also across a remount mid-stream", async () => {
    document.documentElement.style.setProperty("--ui-stream-reveal", "instant");
    const { container, rerender } = mountDom(React.createElement("div"));
    const reply = (key: string, persistKey: string) =>
      rerender(
        React.createElement(
          SessionUiStateProvider,
          { scopeKey: "reveal-test", sessionId: "s1" } as never,
          React.createElement(ReplyMarkdown, {
            key,
            text: "Arriving",
            streaming: true,
            persistKey,
          }),
        ),
      );
    const revealed = () =>
      container.querySelector('[data-slot="markdown"]')!.getAttribute("data-reveal");
    await reply("first", "reveal-1");
    expect(revealed()).toBe("instant");
    // jsdom has no AnimationEvent, where React may listen under the prefixed name.
    for (const type of ["animationend", "webkitAnimationEnd"]) {
      const end = new Event(type, { bubbles: true });
      Object.defineProperty(end, "animationName", { value: "pk-reply-arrival" });
      await act(async () => {
        container.querySelector('[data-slot="markdown"]')!.dispatchEvent(end);
      });
    }
    expect(revealed()).toBeNull();
    await reply("again", "reveal-1");
    expect(revealed()).toBeNull();
    await reply("another reply", "reveal-2");
    expect(revealed()).toBe("instant");
  });
});
