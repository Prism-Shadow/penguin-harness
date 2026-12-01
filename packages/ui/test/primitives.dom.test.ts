// @vitest-environment jsdom
/**
 * Parity and interaction tests for `@prismshadow/penguin-ui/primitives` and `/icons`.
 *
 * Every compound primitive (`Dialog*`, `AlertDialog*`, `DropdownMenu*`, `Alert*`, `Card*`,
 * `Tabs*`, `Button` aliases, `cn()`, and named icons) must produce DOM, classes, ARIA attributes
 * and dismissal behavior equivalent to the legacy prop-based components.
 */
import { createElement as h } from "react";
import { jsxDEV } from "react/jsx-dev-runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmModal } from "../src/components/overlays/confirm-modal/confirm-modal";
import { Dropdown } from "../src/components/overlays/dropdown/dropdown";
import { Menu, MenuItem, MenuSeparator } from "../src/components/overlays/menu/menu";
import { Modal } from "../src/components/overlays/modal/modal";
import { Notice } from "../src/components/feedback/notice/notice";
import { GlyphIcon } from "../src/components/icons/glyph-icon/glyph-icon";
import { ICONS } from "../src/components/icons/icons";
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
} from "../src/primitives";
import { BotIcon, PlusIcon, SearchIcon, Trash2Icon } from "../src/primitives/lucide-icons";
import { renderToStaticMarkup as renderStatic } from "react-dom/server";
import { fire, mount, unmountAll } from "./helpers/dom";

afterEach(unmountAll);

const normalizeIds = (html: string) =>
  html.replace(/\b(?:id|aria-labelledby|aria-controls)="[^"]+"/g, 'id="__id__"');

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

describe("Button variant aliases", () => {
  it("maps default -> primary, outline -> secondary, destructive -> danger with canonical data-variant", () => {
    expect(renderStatic(h(Button, { variant: "default" }, "Save"))).toBe(
      renderStatic(h(Button, { variant: "primary" }, "Save")),
    );
    expect(renderStatic(h(Button, { variant: "outline" }, "Cancel"))).toBe(
      renderStatic(h(Button, { variant: "secondary" }, "Cancel")),
    );
    expect(renderStatic(h(Button, { variant: "destructive" }, "Delete"))).toBe(
      renderStatic(h(Button, { variant: "danger" }, "Delete")),
    );
  });
});

describe("Alert / Card / Tabs / Label / Separator static parity", () => {
  it("renders Alert with identical DOM to Notice", () => {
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
        h(AlertTitle, null, "Connection lost"),
        h(AlertDescription, null, "Check network settings."),
      ),
    );
    expect(alertHtml).toBe(noticeHtml);
  });

  it("renders compound CardHeader with identical DOM to prop-based CardHeader", () => {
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
          h(CardTitle, { info: "Monthly total." }, "Spend"),
          h(CardAction, null, h(Button, { size: "sm" }, "Export")),
        ),
      ),
    );
    expect(normalizeIds(compound)).toBe(normalizeIds(legacy));
  });

  it("renders compound TabsList + TabsTrigger with identical DOM to prop-based Tabs", () => {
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
    const compound = renderStatic(
      h(
        Tabs,
        { value: "a", onValueChange: noop },
        h(
          TabsList,
          null,
          h(TabsTrigger, { value: "a", badge: "1 update" }, "Overview"),
          h(TabsTrigger, { value: "b" }, "Logs"),
        ),
        h(TabsContent, { value: "b" }, "Hidden panel"),
      ),
    );
    expect(compound).toBe(legacy);
  });

  it("renders Label and Separator with accessible semantics", () => {
    expect(renderStatic(h(Label, { htmlFor: "name", required: true, children: "Name" }))).toContain(
      '<label for="name"',
    );
    expect(renderStatic(h(Separator, { decorative: false, orientation: "vertical" }))).toContain(
      'role="separator"',
    );
  });
});

describe("Dialog, AlertDialog, and DropdownMenu DOM parity", () => {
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

    const scrim = document.querySelector(".ui-scrim")!;
    await fire(scrim, new MouseEvent("mousedown", { bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders AlertDialog with identical portal DOM to ConfirmModal", async () => {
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
    const alertDialogMarkup = normalizeIds(document.body.innerHTML);
    expect(alertDialogMarkup).toBe(confirmMarkup);
  });

  it("renders DropdownMenu with identical DOM to Dropdown + Menu", async () => {
    const setOpen = vi.fn();
    const onSelect = vi.fn();
    await mount(
      h(Dropdown, {
        open: true,
        setOpen,
        button: h(Button, { size: "sm" }, "Actions"),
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
        h(DropdownMenuTrigger, null, h(Button, { size: "sm" }, "Actions")),
        h(
          DropdownMenuContent,
          { label: "Row actions", density: "sm" },
          h(DropdownMenuItem, { glyph: ICONS.copy, onSelect }, "Duplicate"),
          h(DropdownMenuSeparator),
          h(DropdownMenuItem, { glyph: ICONS.trash, variant: "destructive", onSelect }, "Delete"),
        ),
      ),
    );
    const compoundMarkup = normalizeIds(document.body.innerHTML);
    expect(compoundMarkup).toBe(legacyMarkup);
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
          h(DialogFooter, null, h(Button, null, "Save")),
        ),
      ),
    );
    expect(normalizeIds(document.body.innerHTML)).toBe(modalHtml);
  });
});
