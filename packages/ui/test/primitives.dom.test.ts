// @vitest-environment jsdom
/**
 * Parity, accessibility, and interaction scenarios for `@prismshadow/penguin-ui/primitives` and
 * `/icons`.
 *
 * Scenarios:
 * - Given conflicting Tailwind utilities (`p-*`/`px-*`, `!important`, `text-*` size/align/wrap/
 *   overflow/color, `bg-*` position/size/repeat/clip/color, `rounded-*` sides/corners), `cn()`
 *   merges only colliding properties within the same variant and priority bucket.
 * - Given named icons and `Button` / `buttonClass` variant aliases, rendered SVG and button classes
 *   match `GlyphIcon` + `ICONS` and canonical `Button` variants byte-for-byte.
 * - Given compound `Alert*`, `Card*`, `Tabs*`, `Table*`, `Dialog*`, `AlertDialog*`, and
 *   `DropdownMenu*` (including `React.Fragment`-wrapped slots and slot `className` overrides),
 *   rendered DOM and normalized ARIA ID cross-links match the legacy components.
 * - Given `Dialog` with `useGuardedClose` (`locked` or `dirty`) alongside `onOpenChange`, Escape,
 *   close cross, and scrim clicks invoke `onClose` only and never bypass the guard via
 *   `onOpenChange(false)`.
 * - Given an uncontrolled `DropdownMenu` (default closed or `defaultOpen`), clicking the trigger
 *   toggles the menu, Escape closes it, and controlled callers with an existing trigger `onClick`
 *   do not double-toggle.
 * - Given `ReportDialog` with unsized `<Button>` actions, buttons render at the `md` default rung
 *   while direct `DialogFooter` children still default to `sm`.
 * - Given `ChecklistRow` with an `Object.prototype` key (`"constructor"`), it falls back to the
 *   `unknown` mark instead of crashing.
 * - Given compound `Tabs` with active and inactive `TabsContent`, triggers and tabpanels cross-link
 *   `id`, `aria-controls`, and `aria-labelledby`, manage roving `tabIndex` and arrow/Home/End keys,
 *   extract readable badge text from nested elements, and honor `e.preventDefault()` in `onClick`.
 * - Given standalone `Label` wrapping an `<input>` or using `htmlFor`, it always renders `<label>`,
 *   and standalone `AlertDialogAction` outside `<AlertDialogContent>` throws.
 */
import { Fragment, createElement as h, createRef, useState } from "react";
import { jsxDEV } from "react/jsx-dev-runtime";
import { renderToStaticMarkup as renderStatic } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Checklist, ChecklistRow } from "../src/components/data/checklist/checklist";
import { TableHead as LegacyTableHead } from "../src/components/data/table/table";
import { Notice } from "../src/components/feedback/notice/notice";
import { GlyphIcon } from "../src/components/icons/glyph-icon/glyph-icon";
import { ICONS } from "../src/components/icons/icons";
import { ConfirmModal } from "../src/components/overlays/confirm-modal/confirm-modal";
import { Dropdown } from "../src/components/overlays/dropdown/dropdown";
import { Menu, MenuItem, MenuSeparator } from "../src/components/overlays/menu/menu";
import { Modal } from "../src/components/overlays/modal/modal";
import { ReportDialog } from "../src/components/overlays/report-dialog/report-dialog";
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertTitle,
  Button,
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Label,
  Separator,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  answerDiscard,
  buttonClass,
  cn,
  registerUnsavedHost,
  unsavedStore,
  useGuardedClose,
  useUnsavedChanges,
} from "../src/primitives";
import {
  BotIcon,
  DownloadIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
} from "../src/primitives/lucide-icons";
import { fire, mount, pressEscape, type, unmountAll } from "./helpers/dom";

const pressKey = (target: EventTarget, key: string) =>
  fire(target, new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

afterEach(async () => {
  answerDiscard(false);
  unsavedStore.setState({ entries: [], asking: false });
  await unmountAll();
});

/**
 * Normalizes generated React IDs per render while preserving attribute names and cross-references:
 * `id=":r1:"` and `aria-labelledby=":r1:"` both become `="__id_1__"`, whereas a mismatched
 * reference becomes `="__id_2__"` and fails parity assertions.
 */
function normalizeIds(html: string): string {
  const seen = new Map<string, string>();
  return html.replace(
    /\b(id|for|aria-labelledby|aria-describedby|aria-controls)="([^"]+)"/g,
    (_full, attr: string, rawIds: string) => {
      const normalized = rawIds
        .trim()
        .split(/\s+/)
        .map((rawId) => {
          let token = seen.get(rawId);
          if (token === undefined) {
            token = `__id_${seen.size + 1}__`;
            seen.set(rawId, token);
          }
          return token;
        })
        .join(" ");
      return `${attr}="${normalized}"`;
    },
  );
}

describe("cn()", () => {
  it("merges classes and resolves conflicting single-property Tailwind utilities", () => {
    expect(cn("px-3 py-2 text-sm", false, undefined, ["px-4", { "text-xs": true }])).toBe(
      "py-2 px-4 text-xs",
    );
    expect(cn("p-4", "px-2")).toBe("p-4 px-2");
    expect(cn("px-2 py-1", "p-3")).toBe("p-3");
    expect(cn("bg-surface hover:bg-surface", "bg-card hover:bg-control-hover")).toBe(
      "bg-card hover:bg-control-hover",
    );
  });

  it("preserves !important utilities against non-important overrides while merging important peers", () => {
    expect(cn("!p-4", "p-2")).toBe("!p-4 p-2");
    expect(cn("p-4!", "p-2")).toBe("p-4! p-2");
    expect(cn("!p-4", "!p-2")).toBe("!p-2");
    expect(cn("p-4", "!p-2")).toBe("!p-2");
  });

  it("separates text-size (including /lineHeight), text-align, text-overflow, text-wrap, and text-color groups", () => {
    expect(
      cn(
        "text-sm text-left text-ellipsis text-nowrap text-fg-muted",
        "text-xs text-right text-clip text-balance text-fg",
      ),
    ).toBe("text-xs text-right text-clip text-balance text-fg");
    expect(cn("text-xs text-fg", "text-center")).toBe("text-xs text-fg text-center");
    expect(cn("text-sm text-fg", "text-[length:var(--custom)]")).toBe(
      "text-fg text-[length:var(--custom)]",
    );
    expect(cn("text-sm/6", "text-fg")).toBe("text-sm/6 text-fg");
    expect(cn("text-[14px]/5", "text-fg")).toBe("text-[14px]/5 text-fg");
    expect(cn("text-sm/6", "text-xs")).toBe("text-xs");
  });

  it("separates bg-attachment, bg-clip, bg-origin, bg-position, bg-repeat, bg-size, bg-blend, and bg-color", () => {
    expect(
      cn(
        "bg-surface bg-fixed bg-clip-border bg-origin-border bg-center bg-no-repeat bg-cover bg-blend-multiply",
        "bg-card bg-scroll bg-clip-padding bg-origin-padding bg-top bg-repeat-x bg-contain bg-blend-screen",
      ),
    ).toBe(
      "bg-card bg-scroll bg-clip-padding bg-origin-padding bg-top bg-repeat-x bg-contain bg-blend-screen",
    );
    expect(cn("bg-blend-multiply", "bg-card")).toBe("bg-blend-multiply bg-card");
    expect(cn("bg-card", "bg-no-repeat bg-center bg-cover")).toBe(
      "bg-card bg-no-repeat bg-center bg-cover",
    );
  });

  it("distinguishes rounded side and corner utilities while allowing all-corner rounded-* to clear them", () => {
    expect(cn("rounded-t-lg", "rounded-b-sm")).toBe("rounded-t-lg rounded-b-sm");
    expect(cn("rounded-tl-lg rounded-tr-lg", "rounded-t-sm")).toBe("rounded-t-sm");
    expect(cn("rounded-lg", "rounded-none")).toBe("rounded-none");
    expect(cn("rounded-t-lg rounded-b-sm", "rounded-md")).toBe("rounded-md");
    expect(cn("rounded-lg", "rounded-t-none")).toBe("rounded-lg rounded-t-none");
  });
});

describe("named icons (@prismshadow/penguin-ui/icons)", () => {
  it("renders identical SVG markup to GlyphIcon + ICONS across registry keys", () => {
    expect(renderStatic(h(BotIcon, { size: 16, decor: "nav" }))).toBe(
      renderStatic(h(GlyphIcon, { d: ICONS.robot, size: 16, decor: "nav" })),
    );
    expect(renderStatic(h(Trash2Icon, { size: 13 }))).toBe(
      renderStatic(h(GlyphIcon, { d: ICONS.trash, size: 13 })),
    );
    expect(renderStatic(h(SearchIcon, { className: "text-fg-muted" }))).toBe(
      renderStatic(h(GlyphIcon, { d: ICONS.search, className: "text-fg-muted" })),
    );
    expect(renderStatic(h(PlusIcon, { size: 14 }))).toBe(
      renderStatic(h(GlyphIcon, { d: ICONS.plus, size: 14 })),
    );
  });
});

describe("Button and buttonClass variant aliases", () => {
  it("maps default -> primary, outline -> secondary, destructive -> danger on both Button and buttonClass", () => {
    expect(renderStatic(h(Button, { variant: "default" }, "Save"))).toBe(
      renderStatic(h(Button, { variant: "primary" }, "Save")),
    );
    expect(renderStatic(h(Button, { variant: "outline" }, "Cancel"))).toBe(
      renderStatic(h(Button, { variant: "secondary" }, "Cancel")),
    );
    expect(renderStatic(h(Button, { variant: "destructive" }, "Delete"))).toBe(
      renderStatic(h(Button, { variant: "danger" }, "Delete")),
    );
    expect(buttonClass("default", "sm")).toBe(buttonClass("primary", "sm"));
    expect(buttonClass("outline", "sm")).toBe(buttonClass("secondary", "sm"));
    expect(buttonClass("destructive", "md")).toBe(buttonClass("danger", "md"));
  });
});

describe("Alert / Card / Tabs / Table / Label / Separator / Checklist static parity", () => {
  it("renders Alert (including Fragment-wrapped slots) with identical DOM to Notice", () => {
    const noop = () => {};
    const noticeHtml = renderStatic(
      h(Notice, {
        tone: "danger",
        variant: "callout",
        title: "Connection lost",
        glyph: ICONS.alertCircle,
        retry: { label: "Retry", onClick: noop },
        children: "Check network settings.",
      }),
    );
    const alertHtml = renderStatic(
      h(
        Alert,
        {
          tone: "destructive",
          variant: "callout",
          glyph: ICONS.alertCircle,
          retry: { label: "Retry", onClick: noop },
        },
        h(
          Fragment,
          null,
          h(AlertTitle, null, "Connection lost"),
          h(AlertDescription, null, "Check network settings."),
        ),
      ),
    );
    expect(alertHtml).toBe(noticeHtml);
  });

  it("renders compound CardHeader (including Fragment-wrapped CardAction) with identical DOM to prop-based CardHeader and merges slot classNames", () => {
    const legacy = renderStatic(
      h(
        Card,
        { padding: "none" },
        h(CardHeader, {
          title: "Spend",
          info: "Monthly total.",
          actions: h(Button, { size: "sm" }, "Export"),
        }),
      ),
    );
    const compound = renderStatic(
      h(
        Card,
        { padding: "none" },
        h(
          CardHeader,
          null,
          h(
            Fragment,
            null,
            h(CardTitle, { info: "Monthly total." }, "Spend"),
            h(CardAction, null, h(Button, { size: "sm" }, "Export")),
          ),
        ),
      ),
    );
    expect(normalizeIds(compound)).toBe(normalizeIds(legacy));

    const flushOverride = renderStatic(
      h(Card, { padding: "none" }, h(CardContent, { className: "p-0" }, "Flush")),
    );
    expect(flushOverride).toContain('class="p-0"');
    expect(flushOverride).not.toContain("p-3");
  });

  it("renders compound TabsList + TabsTrigger with identical normalized DOM to prop-based Tabs, and wires active/inactive TabsContent ARIA IDs", () => {
    const noop = () => {};
    const legacy = renderStatic(
      h(Tabs, {
        items: [
          { key: "a", label: "Overview", badge: "1 update" },
          { key: "b", label: "Logs" },
        ],
        active: "a",
        onChange: noop,
      }),
    );
    const compoundBarOnly = renderStatic(
      h(
        Tabs,
        { value: "a", onValueChange: noop },
        h(
          TabsList,
          null,
          h(TabsTrigger, { value: "a", badge: "1 update" }, "Overview"),
          h(TabsTrigger, { value: "b" }, "Logs"),
        ),
      ),
    );
    expect(normalizeIds(compoundBarOnly)).toBe(normalizeIds(legacy));

    const withPanels = normalizeIds(
      renderStatic(
        h(
          Tabs,
          { value: "a", onValueChange: noop },
          h(
            TabsList,
            null,
            h(TabsTrigger, { value: "a", badge: "1 update" }, h("span", null, "Overview")),
            h(TabsTrigger, { value: "b" }, "Logs"),
          ),
          h(TabsContent, { value: "a" }, "Active panel"),
          h(TabsContent, { value: "b" }, "Hidden panel"),
        ),
      ),
    );
    expect(withPanels).toContain('aria-label="Overview · 1 update"');
    expect(withPanels).toContain(
      'id="__id_1__" aria-selected="true" aria-controls="__id_2__" tabindex="0"',
    );
    // Inactive unmounted panel must not leave a dangling aria-controls on its trigger.
    expect(withPanels).toContain('id="__id_3__" aria-selected="false" tabindex="-1"');
    expect(withPanels).toContain(
      '<div role="tabpanel" id="__id_2__" aria-labelledby="__id_1__" tabindex="0">Active panel</div>',
    );
    expect(withPanels).not.toContain("Hidden panel");

    // Collision-free domSlug ("." vs "_2e_"), Object.prototype key "constructor", custom IDs,
    // first-enabled tabIndex=0 fallback, and dynamic <HumanLabel /> + sr-only badge naming.
    function HumanLabel() {
      return h("span", null, "Human Overview");
    }
    const edgeTabsHtml = renderStatic(
      h(
        Tabs,
        null,
        h(
          TabsList,
          null,
          h(TabsTrigger, { value: "disabled-first", disabled: true }, "Disabled"),
          h(TabsTrigger, { value: ".", id: "custom-dot-tab", badge: "1 update" }, h(HumanLabel)),
          h(TabsTrigger, { value: "_2e_" }, "Literal"),
          h(TabsTrigger, { value: "constructor" }, "Constructor"),
        ),
        h(
          TabsContent,
          { value: ".", id: "custom-dot-panel", forceMount: true },
          "Force-mounted dot panel",
        ),
        h(TabsContent, { value: "constructor", forceMount: true }, "Constructor panel"),
      ),
    );
    // With no initial active value and a disabled first tab, the first enabled trigger gets tabindex="0".
    expect(edgeTabsHtml).toContain(
      'id="custom-dot-tab" aria-selected="false" aria-controls="custom-dot-panel" tabindex="0"',
    );
    // Dynamic child component label is not overwritten by aria-label=". · 1 update".
    expect(edgeTabsHtml).not.toContain('aria-label=". · 1 update"');
    expect(edgeTabsHtml).toContain(
      '<span>Human Overview</span><span class="sr-only"> · 1 update</span>',
    );
    expect(edgeTabsHtml).toContain('id="custom-dot-panel" aria-labelledby="custom-dot-tab"');
    expect(edgeTabsHtml).toContain("-tab-_5f_2e_5f_");
    expect(edgeTabsHtml).toContain("-tab-constructor");
  });

  it("navigates compound Tabs via ArrowRight/ArrowLeft/Home/End and honors e.preventDefault() in TabsTrigger onClick", async () => {
    const onValueChange = vi.fn();
    function ControlledTabs() {
      const [val, setVal] = useState("a");
      return h(
        Tabs,
        {
          value: val,
          onValueChange: (next) => {
            setVal(next);
            onValueChange(next);
          },
        },
        h(
          TabsList,
          null,
          h(TabsTrigger, { value: "a" }, "One"),
          h(TabsTrigger, { value: "disabled", disabled: true }, "Disabled"),
          h(TabsTrigger, { value: "b" }, "Two"),
          h(
            TabsTrigger,
            {
              value: "blocked",
              onClick: (e) => {
                e.preventDefault();
              },
            },
            "Blocked",
          ),
        ),
        h(TabsContent, { value: "a" }, "Panel A"),
        h(TabsContent, { value: "b" }, "Panel B"),
      );
    }

    await mount(h(ControlledTabs));
    const tabs = () => [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    tabs()[0]!.focus();

    await pressKey(tabs()[0]!, "ArrowRight");
    expect(onValueChange).toHaveBeenLastCalledWith("b");
    expect(document.querySelector('[role="tabpanel"]')?.textContent).toBe("Panel B");

    await pressKey(tabs()[2]!, "Home");
    expect(onValueChange).toHaveBeenLastCalledWith("a");

    await fire(tabs()[3]!, new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(onValueChange).not.toHaveBeenCalledWith("blocked");
    expect(document.querySelector('[role="tabpanel"]')?.textContent).toBe("Panel A");
  });

  it("renders valid single <thead><tr><th> markup for shadcn TableHeader+TableRow, extracted HeaderRow, and legacy TableHead, and merges cell classNames with cn()", () => {
    const legacyHtml = renderStatic(
      h(
        Table,
        null,
        h(
          LegacyTableHead,
          null,
          h(TableHeaderCell, null, "Name"),
          h(TableHeaderCell, { align: "right" }, "Cost"),
        ),
        h(
          TableBody,
          null,
          h(TableRow, null, h(TableCell, null, "alpha"), h(TableCell, { numeric: true }, "$1")),
        ),
      ),
    );
    const shadcnHtml = renderStatic(
      h(
        Table,
        null,
        h(
          TableHeader,
          null,
          h(TableRow, null, h(TableHead, null, "Name"), h(TableHead, { align: "right" }, "Cost")),
        ),
        h(
          TableBody,
          null,
          h(TableRow, null, h(TableCell, null, "alpha"), h(TableCell, { numeric: true }, "$1")),
        ),
      ),
    );
    function ExtractedHeaderRow() {
      return h(
        TableRow,
        null,
        h(TableHead, null, "Name"),
        h(TableHead, { align: "right" }, "Cost"),
      );
    }
    const extractedRowHtml = renderStatic(
      h(
        Table,
        null,
        h(TableHeader, null, h(ExtractedHeaderRow)),
        h(
          TableBody,
          null,
          h(TableRow, null, h(TableCell, null, "alpha"), h(TableCell, { numeric: true }, "$1")),
        ),
      ),
    );
    expect(shadcnHtml).toBe(legacyHtml);
    expect(extractedRowHtml).toBe(legacyHtml);
    expect(extractedRowHtml.match(/<thead\b/g)).toHaveLength(1);
    expect(extractedRowHtml.match(/<tr\b/g)).toHaveLength(2);

    const flushCellHtml = renderStatic(
      h(
        Table,
        null,
        h(TableHeader, null, h(TableRow, null, h(TableHead, { className: "p-0" }, "FlushHead"))),
        h(TableBody, null, h(TableRow, null, h(TableCell, { className: "p-0" }, "FlushCell"))),
      ),
    );
    expect(flushCellHtml).not.toContain("px-3");
    expect(flushCellHtml).not.toContain("py-2");
    expect(flushCellHtml).toContain("p-0");
  });

  it("renders standalone Label as a native <label> in both htmlFor and wrapped-input forms, and Separator with accessible role", () => {
    expect(renderStatic(h(Label, { htmlFor: "name", required: true, children: "Name" }))).toContain(
      '<label for="name" class="text-xs font-semibold text-fg-muted mb-1 block"',
    );
    const wrapped = renderStatic(h(Label, null, "Enable ", h("input", { type: "checkbox" })));
    expect(wrapped).toMatch(/^<label\b[^>]*>Enable <input type="checkbox"\/><\/label>$/);
    expect(renderStatic(h(Separator, { decorative: false, orientation: "vertical" }))).toContain(
      'role="separator"',
    );
  });

  it("guards ChecklistRow against Object.prototype keys like constructor", () => {
    const html = renderStatic(
      h(
        Checklist,
        null,
        h(ChecklistRow, {
          label: "Sandbox",
          state: "constructor" as never,
          stateLabel: "Unknown",
        }),
      ),
    );
    expect(html).toContain('aria-label="Unknown"');
  });
});

describe("Dialog, AlertDialog, ReportDialog, and DropdownMenu DOM parity & guards", () => {
  it("renders Dialog with identical portal DOM to Modal and closes on scrim mousedown", async () => {
    const onClose = vi.fn();
    await mount(
      h(Modal, {
        open: true,
        title: "Edit agent",
        onClose,
        footer: h(Button, { size: "sm" }, "Cancel"),
        children: h("p", null, "Form content"),
      }),
    );
    const modalMarkup = normalizeIds(document.body.innerHTML);
    await unmountAll();

    await mount(
      h(
        Dialog,
        { open: true, onClose },
        h(
          DialogContent,
          null,
          h(DialogHeader, null, h(DialogTitle, null, "Edit agent")),
          h(DialogBody, null, h("p", null, "Form content")),
          h(DialogFooter, null, h(Button, { size: "sm" }, "Cancel")),
        ),
      ),
    );
    const dialogMarkup = normalizeIds(document.body.innerHTML);
    expect(dialogMarkup).toBe(modalMarkup);
    expect(dialogMarkup).toContain('aria-labelledby="__id_1__"');
    expect(dialogMarkup).toContain('<h2 id="__id_1__"');

    const scrim = document.querySelector(".ui-scrim")!;
    await fire(scrim, new MouseEvent("mousedown", { bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("never calls onOpenChange(false) when guarded onClose holds dismissal (locked or dirty)", async () => {
    const setOpen = vi.fn();
    function GuardedDialog({ locked, dirty }: { locked: boolean; dirty: boolean }) {
      useUnsavedChanges(dirty, { scope: "edit-test" });
      const guardedClose = useGuardedClose(() => setOpen(false), "edit-test", { locked });
      return h(
        Dialog,
        { open: true, onClose: guardedClose, onOpenChange: setOpen },
        h(
          DialogContent,
          null,
          h(DialogHeader, null, h(DialogTitle, null, "Guarded")),
          h(DialogBody, null, "Draft"),
        ),
      );
    }

    // Locked save in flight: close button, Escape, and scrim all do nothing.
    await mount(h(GuardedDialog, { locked: true, dirty: false }));
    const closeBtn = document.querySelector<HTMLButtonElement>('[data-slot="head"] button')!;
    await fire(closeBtn, new MouseEvent("click", { bubbles: true }));
    await pressKey(document.querySelector('[role="dialog"]')!, "Escape");
    await fire(
      document.querySelector(".ui-scrim")!,
      new MouseEvent("mousedown", { bubbles: true }),
    );
    expect(setOpen).not.toHaveBeenCalled();
    await unmountAll();

    // Dirty draft with registered UnsavedChangesHost: asks first via unsavedStore and never invokes setOpen(false).
    const unregisterHost = registerUnsavedHost();
    try {
      await mount(h(GuardedDialog, { locked: false, dirty: true }));
      await fire(
        document.querySelector<HTMLButtonElement>('[data-slot="head"] button')!,
        new MouseEvent("click", { bubbles: true }),
      );
      expect(unsavedStore.getState().asking).toBe(true);
      expect(setOpen).not.toHaveBeenCalled();
      answerDiscard(false);

      await pressEscape();
      expect(unsavedStore.getState().asking).toBe(true);
      expect(setOpen).not.toHaveBeenCalled();
      answerDiscard(false);

      await fire(
        document.querySelector(".ui-scrim")!,
        new MouseEvent("mousedown", { bubbles: true }),
      );
      expect(unsavedStore.getState().asking).toBe(true);
      expect(setOpen).not.toHaveBeenCalled();
    } finally {
      unregisterHost();
    }
  });

  it("wires custom DialogTitle/DialogDescription IDs, runs React 19 callback ref cleanups once, and isolates closed nested Dialogs", async () => {
    const panelRef = createRef<HTMLDivElement>();
    const cleanupCalls: string[] = [];
    const callbackRefCalls: Array<HTMLDivElement | null> = [];
    const callbackRef = (el: HTMLDivElement | null) => {
      callbackRefCalls.push(el);
      if (el !== null) {
        return () => {
          cleanupCalls.push("cleaned");
        };
      }
      return undefined;
    };

    await mount(
      h(
        Dialog,
        { open: true, onOpenChange: () => {} },
        h(
          DialogContent,
          { ref: panelRef, style: { maxWidth: 420 }, "data-testid": "custom-dlg" },
          h(
            DialogHeader,
            null,
            h(DialogTitle, { id: "my-dlg-title" }, "Title"),
            h(DialogDescription, { id: "my-dlg-desc" }, "Helpful subtitle"),
          ),
          h(DialogBody, { className: "p-0" }, "Body"),
        ),
      ),
    );
    const panel = document.querySelector<HTMLDivElement>('[role="dialog"]')!;
    expect(panelRef.current).toBe(panel);
    expect(panel.getAttribute("data-testid")).toBe("custom-dlg");
    expect(panel.style.maxWidth).toBe("420px");
    expect(panel.getAttribute("aria-labelledby")).toBe("my-dlg-title");
    expect(panel.getAttribute("aria-describedby")).toBe("my-dlg-desc");
    const body = document.querySelector<HTMLDivElement>('[data-slot="body"]')!;
    expect(body.className).toContain("p-0");
    expect(body.className).not.toContain("px-4");
    await unmountAll();
    expect(panelRef.current).toBeNull();

    // React 19 cleanup callback ref: invokes cleanup once on unmount and never calls callbackRef(null).
    await mount(
      h(
        Dialog,
        { open: true, onOpenChange: () => {} },
        h(
          DialogContent,
          { ref: callbackRef },
          h(
            DialogBody,
            null,
            "Headerless outer dialog with closed nested Dialog",
            h(
              Dialog,
              { open: false, onOpenChange: () => {} },
              h(
                DialogContent,
                null,
                h(DialogHeader, null, h(DialogTitle, null, "Nested closed title")),
                h(DialogDescription, null, "Nested closed desc"),
              ),
            ),
          ),
        ),
      ),
    );
    const barePanel = document.querySelector<HTMLDivElement>('[role="dialog"]')!;
    expect(barePanel.hasAttribute("aria-labelledby")).toBe(false);
    expect(barePanel.hasAttribute("aria-describedby")).toBe(false);
    expect(callbackRefCalls).toHaveLength(1);
    expect(callbackRefCalls[0]).toBe(barePanel);
    await unmountAll();
    expect(cleanupCalls).toEqual(["cleaned"]);
    expect(callbackRefCalls).toHaveLength(1);
  });

  it("renders AlertDialog with identical portal DOM to ConfirmModal, supports JSX glyph nodes, and rejects standalone AlertDialogAction", async () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    await mount(
      h(ConfirmModal, {
        open: true,
        title: "Delete session",
        onClose,
        onConfirm,
        cancelLabel: "Cancel",
        confirmLabel: "Delete",
        tone: "danger",
        children: "This cannot be undone.",
      }),
    );
    const confirmMarkup = normalizeIds(document.body.innerHTML);
    await unmountAll();

    await mount(
      h(
        AlertDialog,
        { open: true, onClose },
        h(
          AlertDialogContent,
          { title: "Delete session", tone: "danger" },
          h(AlertDialogBody, null, "This cannot be undone."),
          h(
            AlertDialogFooter,
            null,
            h(AlertDialogCancel, { onClick: onClose }, "Cancel"),
            h(AlertDialogAction, { onClick: onConfirm }, "Delete"),
          ),
        ),
      ),
    );
    expect(normalizeIds(document.body.innerHTML)).toBe(confirmMarkup);
    await unmountAll();

    await mount(
      h(
        AlertDialog,
        { open: true, onClose },
        h(
          AlertDialogContent,
          { title: "Install update", tone: "primary", glyph: h(DownloadIcon, { size: 18 }) },
          h(AlertDialogBody, null, "Ready to install."),
          h(AlertDialogFooter, null, h(AlertDialogAction, { onClick: onConfirm }, "Install")),
        ),
      ),
    );
    expect(document.body.querySelector("svg")).not.toBeNull();

    expect(() => renderStatic(h(AlertDialogAction, null, "Orphan"))).toThrow(
      /Dialog subcomponents must be rendered inside <Dialog>/,
    );
  });

  it("preserves md default Button sizing inside ReportDialog actions while keeping sm default in direct DialogFooter", async () => {
    await mount(
      h(ReportDialog, {
        open: true,
        onClose: () => {},
        title: "Failure details",
        report: "stack trace",
        reportLabel: "Report",
        actions: h(Button, null, "Copy"),
      }),
    );
    const copyBtn = [...document.querySelectorAll("button")].find((b) => b.textContent === "Copy")!;
    expect(copyBtn.className).toContain("px-3 py-1.5 text-sm");
  });

  it("renders DropdownMenu with identical DOM to Dropdown + Menu and supports Fragment-wrapped slots", async () => {
    const setOpen = vi.fn();
    const onSelect = vi.fn();
    await mount(
      h(Dropdown, {
        open: true,
        setOpen,
        button: h(
          Button,
          { size: "sm", "aria-haspopup": "menu", "aria-expanded": true, onClick: () => {} },
          "Actions",
        ),
        children: h(Menu, {
          label: "Row actions",
          density: "sm",
          children: [
            h(MenuItem, { key: "dup", label: "Duplicate", glyph: ICONS.copy, onSelect }),
            h(MenuSeparator, { key: "sep" }),
            h(MenuItem, {
              key: "del",
              label: "Delete",
              glyph: ICONS.trash,
              danger: true,
              onSelect,
            }),
          ],
        }),
      }),
    );
    const legacyMarkup = normalizeIds(document.body.innerHTML);
    await unmountAll();

    await mount(
      h(
        DropdownMenu,
        { open: true, onOpenChange: setOpen },
        h(
          Fragment,
          null,
          h(DropdownMenuTrigger, null, h(Button, { size: "sm" }, "Actions")),
          h(
            DropdownMenuContent,
            { label: "Row actions", density: "sm" },
            h(DropdownMenuItem, { glyph: ICONS.copy, onSelect }, "Duplicate"),
            h(DropdownMenuSeparator),
            h(DropdownMenuItem, { glyph: ICONS.trash, variant: "destructive", onSelect }, "Delete"),
          ),
        ),
      ),
    );
    const compoundMarkup = normalizeIds(document.body.innerHTML);
    expect(compoundMarkup).toBe(legacyMarkup);
  });

  it("toggles uncontrolled DropdownMenu on trigger click, closes on Escape, supports defaultOpen, and avoids double-toggling controlled triggers", async () => {
    await mount(
      h(
        DropdownMenu,
        null,
        h(DropdownMenuTrigger, null, h(Button, { size: "sm" }, "Actions")),
        h(
          DropdownMenuContent,
          { label: "Menu" },
          h(DropdownMenuItem, { onSelect: () => {} }, "Rename"),
        ),
      ),
    );
    const trigger = () =>
      document.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[role="menu"]')).toBeNull();

    await fire(trigger(), new MouseEvent("click", { bubbles: true }));
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector('[role="menu"]')).not.toBeNull();

    await pressEscape();
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[role="menu"]')).toBeNull();

    await fire(trigger(), new MouseEvent("click", { bubbles: true }));
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    await unmountAll();

    await mount(
      h(
        DropdownMenu,
        { defaultOpen: true },
        h(DropdownMenuTrigger, null, h(Button, { size: "sm" }, "Open initially")),
        h(DropdownMenuContent, { label: "Initial" }, h(DropdownMenuItem, null, "Row")),
      ),
    );
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    await unmountAll();

    // Controlled caller with its own trigger onClick must toggle once, not twice.
    function ControlledMenu() {
      const [open, setOpen] = useState(false);
      return h(
        DropdownMenu,
        { open, onOpenChange: setOpen },
        h(
          DropdownMenuTrigger,
          null,
          h(Button, { size: "sm", onClick: () => setOpen((v) => !v) }, "Controlled"),
        ),
        h(DropdownMenuContent, { label: "Controlled" }, h(DropdownMenuItem, null, "Item")),
      );
    }
    await mount(h(ControlledMenu));
    await fire(trigger(), new MouseEvent("click", { bubbles: true }));
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    await unmountAll();

    // Uncontrolled plain text trigger wraps in <button type="button"> and toggles on click.
    await mount(
      h(
        DropdownMenu,
        null,
        h(DropdownMenuTrigger, null, "Plain Actions"),
        h(DropdownMenuContent, { label: "Plain" }, h(DropdownMenuItem, null, "Row")),
      ),
    );
    expect(trigger().textContent).toBe("Plain Actions");
    await fire(trigger(), new MouseEvent("click", { bubbles: true }));
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    await unmountAll();

    // Uncontrolled multi-child trigger (<Button>Open</Button><span>Hint</span>) toggles without <button><button> nesting.
    await mount(
      h(
        DropdownMenu,
        null,
        h(
          DropdownMenuTrigger,
          null,
          h(Button, { size: "sm" }, "Open"),
          h("span", { "data-testid": "trigger-hint" }, "Hint"),
        ),
        h(DropdownMenuContent, { label: "Multi" }, h(DropdownMenuItem, null, "Row")),
      ),
    );
    expect(document.querySelector("button button")).toBeNull();
    await fire(
      document.querySelector('[data-testid="trigger-hint"]')!,
      new MouseEvent("click", { bubbles: true }),
    );
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    await fire(trigger(), new MouseEvent("click", { bubbles: true }));
    expect(document.querySelector('[role="menu"]')).toBeNull();
    await unmountAll();

    // Controlled non-button bare anchor (e.g. ChannelComposer WallpaperSurface + textarea) never receives injected onClick.
    const onControlledChange = vi.fn();
    await mount(
      h(
        DropdownMenu,
        { open: true, onOpenChange: onControlledChange },
        h(
          DropdownMenuTrigger,
          null,
          h("div", { "data-testid": "composer-anchor" }, h("textarea", { "aria-label": "Msg" })),
        ),
        h(DropdownMenuContent, { bare: true }, h("div", { role: "listbox" }, "Suggestions")),
      ),
    );
    const anchor = document.querySelector('[data-testid="composer-anchor"]')!;
    expect(anchor.hasAttribute("aria-expanded")).toBe(false);
    expect(anchor.hasAttribute("aria-haspopup")).toBe(false);
    await fire(document.querySelector("textarea")!, new MouseEvent("click", { bubbles: true }));
    expect(onControlledChange).not.toHaveBeenCalled();
  });

  it("preserves stateful component state when reordering keyed Fragments in CardHeader and keyed AlertDescriptions in Alert", async () => {
    function StatefulBadge({ id }: { id: string }) {
      const [count, setCount] = useState(0);
      return h(
        "button",
        {
          type: "button",
          "data-badge-id": id,
          onClick: () => setCount((c) => c + 1),
        },
        `${id}:${count}`,
      );
    }

    function ReorderableSurface() {
      const [order, setOrder] = useState<readonly string[]>(["a", "b"]);
      return h(
        "div",
        null,
        h(
          "button",
          {
            type: "button",
            "data-testid": "swap",
            onClick: () => setOrder((prev) => [...prev].reverse()),
          },
          "Swap",
        ),
        h(
          Card,
          null,
          h(
            CardHeader,
            null,
            order.map((id) => h(Fragment, { key: id }, h(StatefulBadge, { id: `card-${id}` }))),
          ),
        ),
        h(
          Alert,
          { tone: "info" },
          order.map((id) =>
            h(AlertDescription, { key: id }, h(StatefulBadge, { id: `alert-${id}` })),
          ),
        ),
      );
    }

    await mount(h(ReorderableSurface));
    await fire(
      document.querySelector('[data-badge-id="card-a"]')!,
      new MouseEvent("click", { bubbles: true }),
    );
    await fire(
      document.querySelector('[data-badge-id="alert-a"]')!,
      new MouseEvent("click", { bubbles: true }),
    );
    expect(document.querySelector('[data-badge-id="card-a"]')!.textContent).toBe("card-a:1");
    expect(document.querySelector('[data-badge-id="alert-a"]')!.textContent).toBe("alert-a:1");

    await fire(
      document.querySelector('[data-testid="swap"]')!,
      new MouseEvent("click", { bubbles: true }),
    );

    const cardBadges = [...document.querySelectorAll('[data-badge-id^="card-"]')].map(
      (el) => el.textContent,
    );
    const alertBadges = [...document.querySelectorAll('[data-badge-id^="alert-"]')].map(
      (el) => el.textContent,
    );
    expect(cardBadges).toEqual(["card-b:0", "card-a:1"]);
    expect(alertBadges).toEqual(["alert-b:0", "alert-a:1"]);
  });

  it("preserves CardAction attributes and emits zero jsxDEV key warnings on multi-child CardAction and Alert", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const cardEl = jsxDEV(
        Card,
        {
          children: jsxDEV(
            CardHeader,
            {
              children: [
                jsxDEV(CardTitle, { children: "Spend" }, undefined, false),
                jsxDEV(
                  CardAction,
                  {
                    className: "ml-auto",
                    "data-testid": "card-actions",
                    children: [
                      jsxDEV(Button, { size: "sm", children: "Cancel" }, undefined, false),
                      jsxDEV(Button, { size: "sm", children: "Export" }, undefined, false),
                    ],
                  },
                  undefined,
                  true,
                ),
              ],
            },
            undefined,
            true,
          ),
        },
        undefined,
        false,
      );
      const cardHtml = renderStatic(cardEl);
      expect(cardHtml).toContain('data-testid="card-actions"');
      expect(cardHtml).toContain("ml-auto");

      const alertEl = jsxDEV(
        Alert,
        {
          tone: "info",
          children: [
            jsxDEV(AlertTitle, { children: "Heads up" }, undefined, false),
            jsxDEV(AlertDescription, { children: "First line." }, undefined, false),
            jsxDEV("p", { children: "Second line." }, undefined, false),
          ],
        },
        undefined,
        true,
      );
      expect(renderStatic(alertEl)).toContain("Second line.");
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("ignores falsy conditional children in DialogHeader and defaults DialogFooter buttons to size sm", async () => {
    const subtitle: string | false = false;
    await mount(
      h(Modal, {
        open: true,
        title: "Settings",
        onClose: () => {},
        footer: h(Button, { size: "sm" }, "Save"),
        children: "Body",
      }),
    );
    const modalHtml = normalizeIds(document.body.innerHTML);
    await unmountAll();

    await mount(
      h(
        Dialog,
        { open: true, onClose: () => {} },
        h(
          DialogContent,
          null,
          h(
            DialogHeader,
            null,
            h(DialogTitle, null, "Settings"),
            subtitle && h(DialogDescription, null, subtitle),
          ),
          h(DialogBody, null, "Body"),
          h(DialogFooter, null, h(Button, { size: "sm" }, "Save")),
        ),
      ),
    );
    expect(normalizeIds(document.body.innerHTML)).toBe(modalHtml);
    await unmountAll();

    // Unsized <Button> inside direct DialogFooter inherits size="sm" via ButtonSizeContext.
    await mount(
      h(
        Dialog,
        { open: true, onClose: () => {} },
        h(
          DialogContent,
          null,
          h(DialogHeader, null, h(DialogTitle, null, "Settings")),
          h(DialogBody, null, "Body"),
          h(DialogFooter, null, h(Button, null, "Save")),
        ),
      ),
    );
    expect(normalizeIds(document.body.innerHTML)).toBe(modalHtml);
  });

  it("opens and closes controlled DropdownMenu when Button trigger omits explicit onClick, without double-toggling explicit onClick or toggling text inputs", async () => {
    // 1. Controlled <DropdownMenu open={open} onOpenChange={setOpen}> with <Button> and NO onClick
    function ControlledImplicitToggle() {
      const [open, setOpen] = useState(false);
      return h(
        DropdownMenu,
        { open, onOpenChange: setOpen },
        h(DropdownMenuTrigger, null, h(Button, { "aria-label": "ctrl-btn" }, "Actions")),
        h(DropdownMenuContent, null, h(DropdownMenuItem, { onSelect: () => {} }, "Rename")),
      );
    }
    await mount(h(ControlledImplicitToggle));
    const btn = document.querySelector<HTMLButtonElement>('[aria-label="ctrl-btn"]')!;
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[role="menu"]')).toBeNull();
    await fire(btn, new MouseEvent("click", { bubbles: true }));
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    await fire(btn, new MouseEvent("click", { bubbles: true }));
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[role="menu"]')).toBeNull();
    await unmountAll();

    // 2. Controlled <Button onClick={() => setOpen(v => !v)}> must NOT double-toggle
    function ControlledExplicitToggle() {
      const [open, setOpen] = useState(false);
      return h(
        DropdownMenu,
        { open, onOpenChange: setOpen },
        h(
          DropdownMenuTrigger,
          null,
          h(Button, { "aria-label": "explicit-btn", onClick: () => setOpen((v) => !v) }, "Options"),
        ),
        h(DropdownMenuContent, null, h(DropdownMenuItem, { onSelect: () => {} }, "Delete")),
      );
    }
    await mount(h(ControlledExplicitToggle));
    const explicitBtn = document.querySelector<HTMLButtonElement>('[aria-label="explicit-btn"]')!;
    await fire(explicitBtn, new MouseEvent("click", { bubbles: true }));
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    await unmountAll();

    // 3. Controlled <input type="text"> anchor (both plain and asChild) must NOT dismiss on click
    const onOpenChange = vi.fn();
    for (const asChild of [false, true]) {
      await mount(
        h(
          DropdownMenu,
          { open: true, onOpenChange },
          h(
            DropdownMenuTrigger,
            { asChild },
            h("input", { "data-testid": "text-anchor", type: "text" }),
          ),
          h(DropdownMenuContent, { bare: true }, h("div", { role: "listbox" }, "Suggestions")),
        ),
      );
      await fire(
        document.querySelector('[data-testid="text-anchor"]')!,
        new MouseEvent("click", { bubbles: true }),
      );
      expect(onOpenChange).not.toHaveBeenCalled();
      await unmountAll();
    }
  });

  it("scopes sibling mapped arrays and Children.toArray spreads with overlapping keys in flattenChildren", async () => {
    function DraftField({ name }: { name: string }) {
      const [v, set] = useState("");
      return h("input", {
        name,
        value: v,
        onChange: (e: { target: { value: string } }) => set(e.target.value),
      });
    }
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      for (const kind of ["CardHeader", "Alert"] as const) {
        const host = kind === "CardHeader" ? CardHeader : Alert;
        function View({ left, spreadRight }: { left: string[]; spreadRight?: boolean }) {
          const group = (side: string, ids: string[]) =>
            ids.map((id) =>
              kind === "Alert"
                ? h(AlertDescription, { key: id }, h(DraftField, { name: side + id }))
                : h(DraftField, { key: id, name: side + id }),
            );
          if (spreadRight) {
            // Direct siblings pre-keyed as `.0:$a` via React.Children.toArray must not collide with `left`!
            const preKeyedRight = [
              kind === "Alert"
                ? h(AlertDescription, { key: ".0:$a" }, h(DraftField, { name: "right-a" }))
                : h(DraftField, { key: ".0:$a", name: "right-a" }),
              kind === "Alert"
                ? h(AlertDescription, { key: ".0:$b" }, h(DraftField, { name: "right-b" }))
                : h(DraftField, { key: ".0:$b", name: "right-b" }),
            ];
            return h(host, null, group("left-", left), ...preKeyedRight);
          }
          return h(host, null, group("left-", left), group("right-", ["a", "b"]));
        }
        for (const spreadRight of [false, true]) {
          const root = await mount(h(View, { left: ["a", "b"], spreadRight }));
          const rightA = document.querySelector<HTMLInputElement>('[name="right-a"]')!;
          await type(rightA, "unsaved draft");

          await root.rerender(h(View, { left: ["b", "a"], spreadRight }));
          const fields = [...document.querySelectorAll<HTMLInputElement>("input")];
          expect(fields).toHaveLength(4);
          expect(fields.map((f) => f.name)).toEqual(["left-b", "left-a", "right-a", "right-b"]);
          expect(fields.filter((f) => f.value !== "").map((f) => f.name)).toEqual(["right-a"]);
          await unmountAll();
        }
      }
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });
});
