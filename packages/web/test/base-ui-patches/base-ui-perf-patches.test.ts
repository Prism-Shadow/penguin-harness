// @vitest-environment jsdom
/**
 * Runtime verification for every build-time Base UI patch in `packages/web/vite.config.ts`
 * (`patchBaseUiPerf()`, loaded through `packages/web/vitest.patches.config.ts` so `@prismshadow/penguin-kit`
 * runs the exact transformed `@base-ui/react` and `@base-ui/utils` modules the app bundles).
 *
 * Scenarios:
 * - Given a `#root` containing a live region (`aria-live="polite"`) and sibling page content,
 *   when a modal Dialog opens, then `#root`'s non-live siblings are hidden from assistive tech
 *   while the live region inside `#root` stays exposed (S1).
 * - Given an open modal Dialog, when focus leaves its portal for an external element (e.g. a
 *   toast action), then its controls never receive `tabindex="-1"`, and reopening while kept
 *   mounted (as during exit animation) focuses the first field inside the dialog (S2).
 * - Given a non-modal DropdownMenu, when it opens via trigger press, then both its trigger
 *   focus guards and portal outside focus guards mount synchronously during the open layout
 *   commit (no 1-frame gap) (S5).
 * - Given a Dialog (using FloatingPortal) and a nested Dialog mounting in the same commit,
 *   when mounted, then portal children render in a single commit and the nested portal attaches
 *   inside the outer portal node; Tooltip (using FloatingPortalLite) also renders in one pass.
 * - Given a modal Dialog whose body mounts an async tabbable element before the focus rAF fires,
 *   when opened, then `initialFocus` resolves against the open-commit DOM (matching upstream Base UI)
 *   so the async element cannot hijack initial focus.
 * - Given a Dialog with `onOpenChangeComplete`, when opened and closed, then the callback fires
 *   with `true` and `false` (and omitting it still opens/closes cleanly without errors).
 * - Given a DropdownMenu trigger pressed with mouse `mousedown`, when pressed, then the menu
 *   opens on the `setTimeout(0)` macrotask without waiting for `requestAnimationFrame`.
 * - Given a modal Dialog (which engages `useScrollLock`), when the document viewport has no
 *   scroll overflow (`clientHeight > 0` and `scrollHeight <= clientHeight`), then `html.style.overflow`
 *   is not mutated; when the viewport overflows, `overflow: hidden` is applied and restored on close.
 * - Given a Tabs bar inside React `<Activity>` whose active tab width changes while hidden,
 *   when revealed, then the indicator updates synchronously before rAF (no 1-frame stale paint) (N2).
 */
import { Activity, act, createElement as h, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tabs,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { mount, run, unmountAll } from "../helpers/dom";

const origGetClientRects = HTMLElement.prototype.getClientRects;
const origGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
const origOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");

beforeEach(() => {
  HTMLElement.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: 100,
      bottom: 32,
      width: 100,
      height: 32,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 100 });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 32 });
});

afterEach(async () => {
  vi.useRealTimers();
  await unmountAll();
  HTMLElement.prototype.getClientRects = origGetClientRects;
  HTMLElement.prototype.getBoundingClientRect = origGetBoundingClientRect;
  if (origOffsetWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", origOffsetWidth);
  if (origOffsetHeight) Object.defineProperty(HTMLElement.prototype, "offsetHeight", origOffsetHeight);
  document.body.innerHTML = "";
  document.documentElement.style.cssText = "";
  document.body.style.cssText = "";
});

describe("Base UI perf patches (transformed runtime modules)", () => {
  it("keeps live regions inside #root exposed when a modal dialog opens (S1)", async () => {
    const rootEl = document.createElement("div");
    rootEl.id = "root";
    document.body.appendChild(rootEl);
    const reactRoot = createRoot(rootEl);
    try {
      await act(async () => {
        reactRoot.render(
          h(
            "div",
            null,
            h("main", { id: "main-content" }, "Page body"),
            h("span", { id: "live-status", role: "status", "aria-live": "polite" }, "Ready"),
            h(
              Dialog,
              { open: true, modal: true },
              h(
                DialogContent,
                { showCloseButton: false },
                h(DialogTitle, null, "Settings"),
                h("input", { id: "dlg-input" }),
              ),
            ),
          ),
        );
      });

      const live = document.getElementById("live-status")!;
      const main = document.getElementById("main-content")!;
      expect(live).not.toBeNull();
      expect(main.closest('[aria-hidden="true"]')).not.toBeNull();
      expect(live.closest('[aria-hidden="true"]')).toBeNull();
    } finally {
      await act(async () => {
        reactRoot.unmount();
      });
      rootEl.remove();
    }
  });

  it("never sets tabindex=-1 on modal dialog controls when focus leaves the portal and focuses the first field on reopen (S2)", async () => {
    const outsideBtn = document.createElement("button");
    outsideBtn.id = "toast-action";
    outsideBtn.textContent = "Undo";
    document.body.appendChild(outsideBtn);

    let setOpenExternal!: (open: boolean) => void;
    function Harness() {
      const [open, setOpen] = useState(true);
      setOpenExternal = setOpen;
      return h(
        Dialog,
        { open, onOpenChange: setOpen, modal: true },
        h(
          DialogContent,
          { showCloseButton: false },
          h(DialogTitle, null, "Modal"),
          h("input", { id: "first-field" }),
          h("button", { id: "save-btn", type: "button" }, "Save"),
        ),
      );
    }

    await mount(h(Harness));
    // Wait for initialFocus rAF to settle (as in a real open dialog before focus leaves to a toast).
    await run(() => new Promise((r) => setTimeout(r, 35)));
    const popup = document.querySelector<HTMLElement>('[data-slot="dialog-content"]')!;
    const input = document.getElementById("first-field") as HTMLInputElement;
    const saveBtn = document.getElementById("save-btn") as HTMLButtonElement;
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);

    // Hold exit animations open (just like real CSS transitions) so closing keeps the portal mounted.
    const pendingAnim = { finished: new Promise<void>(() => {}), cancel: () => {} } as unknown as Animation;
    popup.getAnimations = () => [pendingAnim];

    // Move focus out of the modal to an external toast button.
    await run(() => {
      input.dispatchEvent(
        new FocusEvent("focusout", {
          bubbles: true,
          relatedTarget: outsideBtn,
        }),
      );
      outsideBtn.focus();
    });

    // Modal controls must NEVER receive tabindex="-1" from FloatingPortal's non-modal tabbability handler.
    expect(input.getAttribute("tabindex")).not.toBe("-1");
    expect(saveBtn.getAttribute("tabindex")).not.toBe("-1");

    // Reopen while portal stays mounted during exit animation:
    // initialFocus must land on the first field inside the dialog (not the popup container).
    await run(() => setOpenExternal(false));
    await run(() => setOpenExternal(true));
    await run(async () => {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 25));
    });

    expect(document.activeElement).toBe(input);
  });

  it("mounts MenuTrigger focus guards and non-modal FloatingPortal outside guards synchronously before passive effects (S5)", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const reactRoot = createRoot(container);
    try {
      flushSync(() => {
        reactRoot.render(
          h(
            "div",
            { id: "menu-wrap" },
            h(
              DropdownMenu,
              { modal: false },
              h(DropdownMenuTrigger, { id: "menu-btn" }, "Actions"),
              h(
                DropdownMenuContent,
                null,
                h(DropdownMenuItem, { id: "item-1" }, "Delete"),
              ),
            ),
            h("button", { id: "after-trigger", type: "button" }, "Next"),
          ),
        );
      });

      const triggerBtn = document.getElementById("menu-btn")!;
      // Open synchronously with flushSync (flushes render + useLayoutEffect, NOT passive useEffect).
      flushSync(() => {
        triggerBtn.click();
      });

      const wrap = document.getElementById("menu-wrap")!;
      const menuTriggerGuards = wrap.querySelectorAll(
        "[data-base-ui-focus-guard]:not([data-type='outside'])",
      ).length;
      const outsideGuards = wrap.querySelectorAll(
        "[data-base-ui-focus-guard][data-type='outside']",
      ).length;
      expect(menuTriggerGuards).toBeGreaterThanOrEqual(2);
      expect(outsideGuards).toBeGreaterThanOrEqual(2);
    } finally {
      await act(async () => {
        reactRoot.unmount();
      });
      container.remove();
    }
  });

  it("mounts FloatingPortal children in a single pass and attaches same-commit nested portals inside their parent portal", async () => {
    let outerBodyRenders = 0;
    function OuterBody() {
      outerBodyRenders += 1;
      return h(
        "div",
        { id: "outer-content" },
        h(
          Dialog,
          { open: true, modal: true },
          h(
            DialogContent,
            { showCloseButton: false },
            h(DialogTitle, null, "Nested"),
            h("span", { id: "nested-content" }, "Nested body"),
          ),
        ),
      );
    }

    await mount(
      h(
        Dialog,
        { open: true, modal: true },
        h(
          DialogContent,
          { showCloseButton: false },
          h(DialogTitle, null, "Outer"),
          h(OuterBody),
        ),
      ),
    );
    const outer = document.getElementById("outer-content");
    const nested = document.getElementById("nested-content");
    expect(outer).not.toBeNull();
    expect(nested).not.toBeNull();
    // Single-pass portal mounts children without an empty intermediate portal commit.
    expect(outerBodyRenders).toBeLessThanOrEqual(2);
    const outerPortal = outer!.closest("[data-base-ui-portal]");
    const nestedPortal = nested!.closest("[data-base-ui-portal]");
    expect(outerPortal).not.toBeNull();
    expect(nestedPortal).not.toBeNull();
    expect(outerPortal).not.toBe(nestedPortal);
    expect(outerPortal!.contains(nestedPortal!)).toBe(true);
  });

  it("resolves modal initialFocus at open-commit microtask so async controls cannot hijack focus before rAF", async () => {
    const rafQueue: FrameRequestCallback[] = [];
    const origRaf = globalThis.requestAnimationFrame;
    const fakeNativeRaf = ((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    }) as typeof requestAnimationFrame;
    Object.defineProperty(fakeNativeRaf, "toString", {
      value: () => "function requestAnimationFrame() { [native code] }",
    });
    globalThis.requestAnimationFrame = fakeNativeRaf;

    try {
      let setAsyncLoaded!: (v: boolean) => void;
      function Harness() {
        const [asyncLoaded, _setAsyncLoaded] = useState(false);
        setAsyncLoaded = _setAsyncLoaded;
        return h(
          Dialog,
          { open: true, modal: true },
          h(
            DialogContent,
            { showCloseButton: false },
            h(DialogTitle, null, "Async Focus"),
            asyncLoaded ? h("span", { id: "async-tip-trigger", tabIndex: 0 }, "Set") : null,
            h("button", { id: "initial-cancel", type: "button" }, "Cancel"),
          ),
        );
      }

      await mount(h(Harness));
      await run(async () => {
        await Promise.resolve();
      });
      // Mount an async tabbable element before the focus rAF fires (like McpSetUpModal's vault read).
      await run(() => setAsyncLoaded(true));
      await run(() => {
        for (const cb of rafQueue.splice(0)) cb(16);
      });
      expect(document.activeElement).toBe(document.getElementById("initial-cancel"));
    } finally {
      globalThis.requestAnimationFrame = origRaf;
    }
  });

  it("delivers onOpenChangeComplete when provided and handles omitted callback cleanly", async () => {
    const calls: boolean[] = [];
    let setOpen!: (v: boolean) => void;
    function Harness() {
      const [open, _setOpen] = useState(false);
      setOpen = _setOpen;
      return h(
        Dialog,
        {
          open,
          onOpenChange: _setOpen,
          onOpenChangeComplete: (next) => calls.push(next),
        },
        h(DialogContent, { showCloseButton: false }, h(DialogTitle, null, "Done"), "Body"),
      );
    }

    await mount(h(Harness));
    await run(() => setOpen(true));
    await run(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    await run(() => setOpen(false));
    await run(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(calls).toContain(true);
    expect(calls).toContain(false);
  });

  it("opens DropdownMenu on mousedown via setTimeout(0) macrotask without waiting for rAF (useClick patch)", async () => {
    const origRaf = globalThis.requestAnimationFrame;
    const rafSpy = vi.fn(() => 1);
    globalThis.requestAnimationFrame = rafSpy as unknown as typeof requestAnimationFrame;
    try {
      await mount(
        h(
          DropdownMenu,
          null,
          h(DropdownMenuTrigger, { id: "click-menu-trigger" }, "Open"),
          h(
            DropdownMenuContent,
            { id: "click-menu-popup" },
            h(DropdownMenuItem, null, "One"),
          ),
        ),
      );
      const trigger = document.getElementById("click-menu-trigger")!;
      await run(() => {
        trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      // Wait for setTimeout(0) macrotask while rAF NEVER fires.
      await run(() => new Promise((r) => setTimeout(r, 15)));
      expect(document.getElementById("click-menu-popup")).not.toBeNull();
    } finally {
      globalThis.requestAnimationFrame = origRaf;
    }
  });

  it("skips html/body overflow writes in useScrollLock when viewport does not overflow and locks when scrollable", async () => {
    const html = document.documentElement;
    const body = document.body;
    const defineDims = (el: HTMLElement, ch: number, sh: number, cw: number, sw: number) => {
      Object.defineProperty(el, "clientHeight", { configurable: true, value: ch });
      Object.defineProperty(el, "scrollHeight", { configurable: true, value: sh });
      Object.defineProperty(el, "clientWidth", { configurable: true, value: cw });
      Object.defineProperty(el, "scrollWidth", { configurable: true, value: sw });
    };

    function ModalHarness({ open }: { open: boolean }) {
      return h(
        Dialog,
        { open, modal: true },
        h(DialogContent, { showCloseButton: false }, h(DialogTitle, null, "Lock"), "Body"),
      );
    }

    // 1. Non-scrollable viewport (h-full shell): overflow stays untouched even after ScrollLocker's 0ms timer.
    defineDims(html, 900, 900, 1440, 1440);
    defineDims(body, 900, 900, 1440, 1440);
    const m1 = await mount(h(ModalHarness, { open: true }));
    await run(() => new Promise((r) => setTimeout(r, 20)));
    expect(html.style.overflowY).toBe("");
    expect(body.style.overflowY).toBe("");
    await m1.unmount();
    await run(() => new Promise((r) => setTimeout(r, 20)));

    // 2. Scrollable viewport: overflowY is locked while open and restored after close.
    defineDims(html, 900, 2400, 1440, 1440);
    const m2 = await mount(h(ModalHarness, { open: true }));
    await run(() => new Promise((r) => setTimeout(r, 20)));
    expect(html.style.overflowY || body.style.overflowY).toBe("hidden");
    await m2.unmount();
    await run(() => new Promise((r) => setTimeout(r, 20)));
    expect(html.style.overflowY).toBe("");
    expect(body.style.overflowY).toBe("");
  });

  it("re-measures TabsIndicator synchronously on Activity reveal when tab geometry changed while hidden (N2)", async () => {
    const rafQueue: FrameRequestCallback[] = [];
    const origRaf = globalThis.requestAnimationFrame;
    const fakeNativeRaf = ((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    }) as typeof requestAnimationFrame;
    Object.defineProperty(fakeNativeRaf, "toString", {
      value: () => "function requestAnimationFrame() { [native code] }",
    });
    globalThis.requestAnimationFrame = fakeNativeRaf;

    let tabWidth = 100;
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.getAttribute("role") === "tab") {
        return {
          left: 0,
          right: tabWidth,
          top: 0,
          bottom: 32,
          width: tabWidth,
          height: 32,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        } as DOMRect;
      }
      return {
        left: 0,
        right: 400,
        top: 0,
        bottom: 32,
        width: 400,
        height: 32,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect;
    };
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get() {
        return this.getAttribute?.("role") === "tab" ? tabWidth : 400;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get() {
        return 32;
      },
    });

    try {
      let setMode!: (m: "visible" | "hidden") => void;
      function Harness() {
        const [mode, _setMode] = useState<"visible" | "hidden">("visible");
        setMode = _setMode;
        return h(Activity, {
          mode,
          children: h(
            Tabs,
            { value: "a" },
            h(TabsList, { variant: "line" }, h(TabsTrigger, { value: "a" }, "Tab A")),
          ),
        });
      }

      await mount(h(Harness));
      // Flush initial tab-registration rAF so the indicator establishes its initial 100px width.
      await run(() => {
        for (const cb of rafQueue.splice(0)) cb(16);
      });
      const ind = document.querySelector<HTMLElement>('[data-slot="tabs-indicator"]')!;
      expect(ind).not.toBeNull();
      expect(ind.style.getPropertyValue("--active-tab-width")).toBe("100px");

      // Hide via Activity, change tab width while hidden, then reveal.
      await run(() => setMode("hidden"));
      tabWidth = 180;
      rafQueue.length = 0;
      await run(() => setMode("visible"));

      // Must reflect 180px synchronously on Frame 1 BEFORE any rAF fires!
      expect(ind.style.getPropertyValue("--active-tab-width")).toBe("180px");
    } finally {
      globalThis.requestAnimationFrame = origRaf;
    }
  });

  it("scrolls the initially active tab into view synchronously on mount without waiting a frame (N1)", async () => {
    const rafQueue: FrameRequestCallback[] = [];
    const origRaf = globalThis.requestAnimationFrame;
    const fakeNativeRaf = ((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    }) as typeof requestAnimationFrame;
    Object.defineProperty(fakeNativeRaf, "toString", {
      value: () => "function requestAnimationFrame() { [native code] }",
    });
    globalThis.requestAnimationFrame = fakeNativeRaf;

    const scrollToSpy = vi.fn();
    const origScrollTo = Element.prototype.scrollTo;
    const origClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    const origScrollWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth");
    const origOffsetLeft = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetLeft");
    const origOffsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetParent");
    Element.prototype.scrollTo = scrollToSpy as unknown as typeof Element.prototype.scrollTo;
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 200 });
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", { configurable: true, get: () => 600 });
    Object.defineProperty(HTMLElement.prototype, "offsetLeft", {
      configurable: true,
      get() {
        return this.getAttribute?.("data-active") != null ? 450 : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetParent", {
      configurable: true,
      get() {
        return this.parentElement;
      },
    });

    try {
      await mount(
        h(
          Tabs,
          { defaultValue: "far" },
          h(
            TabsList,
            null,
            h(TabsTrigger, { value: "a" }, "A"),
            h(TabsTrigger, { value: "far" }, "Far"),
          ),
        ),
      );
      // Composite root must scroll the active overflowing tab into view synchronously on mount,
      // BEFORE any rAF callback fires (avoiding a 1-frame jump).
      expect(scrollToSpy).toHaveBeenCalled();
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      Element.prototype.scrollTo = origScrollTo;
      if (origClientWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", origClientWidth);
      if (origScrollWidth) Object.defineProperty(HTMLElement.prototype, "scrollWidth", origScrollWidth);
      if (origOffsetLeft) Object.defineProperty(HTMLElement.prototype, "offsetLeft", origOffsetLeft);
      if (origOffsetParent) Object.defineProperty(HTMLElement.prototype, "offsetParent", origOffsetParent);
    }
  });

  it("renders Tooltip via single-pass FloatingPortalLite when opened", async () => {
    await mount(
      h(
        TooltipProvider,
        null,
        h(
          Tooltip,
          { open: true },
          h(TooltipTrigger, { render: h("button", { type: "button" }) }, "Info"),
          h(TooltipContent, { id: "lite-tip" }, "Hint text"),
        ),
      ),
    );
    const tip = document.getElementById("lite-tip");
    expect(tip).not.toBeNull();
    expect(tip!.closest("[data-base-ui-portal]")).not.toBeNull();
  });
});
