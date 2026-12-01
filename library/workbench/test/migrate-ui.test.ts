import ts from "typescript";
import { describe, expect, it } from "vitest";
import { transformWorkbenchUiSource, type RuntimeSurface } from "../src/compile-ui.js";

const SURFACE: RuntimeSurface = {
  primitives: new Set([
    "Alert",
    "AlertDescription",
    "AlertDialog",
    "AlertDialogAction",
    "AlertDialogBody",
    "AlertDialogCancel",
    "AlertDialogContent",
    "AlertDialogFooter",
    "AlertStrip",
    "AlertStripTone",
    "AlertTitle",
    "Badge",
    "Button",
    "Card",
    "CardAction",
    "CardDescription",
    "CardHeader",
    "CardTitle",
    "Dialog",
    "DialogBody",
    "DialogContent",
    "DialogFooter",
    "DialogHeader",
    "DialogTitle",
    "DropdownMenu",
    "DropdownMenuContent",
    "DropdownMenuItem",
    "DropdownMenuLabel",
    "DropdownMenuList",
    "DropdownMenuRadioItem",
    "DropdownMenuSeparator",
    "DropdownMenuTrigger",
    "ICON_SIZE",
    "Input",
    "Label",
    "Tabs",
    "TabsList",
    "TabsTrigger",
  ]),
  icons: new Set([
    "DownloadGlyphIcon",
    "IconGlyph",
    "MoreHorizontalIcon",
    "PenLineIcon",
    "PlusGlyphIcon",
    "Trash2Icon",
  ]),
  alertDialogAcceptsNodeGlyph: true,
};

describe("transformWorkbenchUiSource", () => {
  it("supports aliased legacy imports, bracket-indexed ICONS, and type aliases without touching string literals", () => {
    const input = `import {
  Modal as LegacyModal,
  GlyphIcon as GI,
  ICONS as Icons,
  type NoticeStripTone,
} from "@prismshadow/penguin-ui";

const copy = "Keep Modal and ICONS and NoticeStripTone untouched in strings";

export function View({ open, tone }: { open: boolean; tone: NoticeStripTone }) {
  return (
    <LegacyModal open={open} onClose={() => {}} title="Settings" headerless bare>
      <GI d={Icons["trash"]} size={14} />
      <span data-tone={tone}>{copy}</span>
    </LegacyModal>
  );
}
`;
    const out = transformWorkbenchUiSource(ts, input, "ui/view.tsx", SURFACE);
    expect(out).not.toBeNull();
    expect(out).toContain(
      'import { Dialog, DialogContent, type AlertStripTone as NoticeStripTone } from "@prismshadow/penguin-ui/primitives";',
    );
    expect(out).toContain('import { Trash2Icon } from "@prismshadow/penguin-ui/icons";');
    expect(out).not.toContain('from "@prismshadow/penguin-ui"');
    expect(out).toContain("<Dialog open={open} onClose={() => {}}>");
    expect(out).toContain('<DialogContent ariaLabel="Settings">');
    expect(out).not.toContain("<DialogHeader");
    expect(out).not.toContain("<DialogBody");
    expect(out).toContain("<Trash2Icon size={14} />");
    expect(out).toContain('"Keep Modal and ICONS and NoticeStripTone untouched in strings"');
    expect(transformWorkbenchUiSource(ts, out!, "ui/view.tsx", SURFACE)).toBeNull();
  });

  it("leaves locally declared components untouched and avoids colliding with top-level user bindings", () => {
    const input = `import { Dropdown, FieldLabel, MenuItem } from "@prismshadow/penguin-ui";

const Label = "User constant";
function Menu({ children }: { children: React.ReactNode }) {
  return <section className="custom-menu">{children}</section>;
}

export function Panel() {
  return (
    <div>
      <FieldLabel htmlFor="x">{Label}</FieldLabel>
      <Dropdown open={true} setOpen={() => {}} button={<button>Open</button>}>
        <Menu>
          <MenuItem label="Pick" onSelect={() => {}} />
        </Menu>
      </Dropdown>
    </div>
  );
}
`;
    const out = transformWorkbenchUiSource(ts, input, "ui/panel.tsx", SURFACE);
    expect(out).not.toBeNull();
    // User's local `Menu` is NOT the `@prismshadow/penguin-ui` Menu, so `<Dropdown>` wraps it with `bare` and leaves `<Menu>` intact!
    expect(out).toContain("<DropdownMenuContent bare>");
    expect(out).toContain("<Menu>");
    // User's `const Label` does not collide with the imported primitive `Label`
    expect(out).toContain("Label as __ui_Label");
    expect(out).toContain('<__ui_Label htmlFor="x">{Label}</__ui_Label>');
    expect(transformWorkbenchUiSource(ts, out!, "ui/panel.tsx", SURFACE)).toBeNull();
  });

  it("preserves ConfirmModal busy, confirmDisabled, secondaryLabel/onSecondary, and static glyph", () => {
    const input = `import { ConfirmModal, ICONS } from "@prismshadow/penguin-ui";

export function Prompt({ busy, locked }: { busy: boolean; locked: boolean }) {
  return (
    <ConfirmModal
      open={true}
      onClose={() => {}}
      onConfirm={() => {}}
      secondaryLabel="Switch anyway"
      onSecondary={() => {}}
      title="Overwrite?"
      confirmLabel="Overwrite"
      cancelLabel="Cancel"
      tone="primary"
      glyph={ICONS.download}
      busy={busy}
      confirmDisabled={locked}
    >
      Proceed carefully.
    </ConfirmModal>
  );
}
`;
    const out = transformWorkbenchUiSource(ts, input, "ui/prompt.tsx", SURFACE);
    expect(out).not.toBeNull();
    expect(out).toContain("glyph={<DownloadGlyphIcon />}");
    expect(out).toContain(
      "<AlertDialogCancel disabled={busy} onClick={() => {}}>Cancel</AlertDialogCancel>",
    );
    expect(out).toContain(
      '<Button size="sm" onClick={() => {}} disabled={busy}>Switch anyway</Button>',
    );
    expect(out).toContain(
      "<AlertDialogAction disabled={(busy) || (locked)} onClick={() => {}}>Overwrite</AlertDialogAction>",
    );
    expect(transformWorkbenchUiSource(ts, out!, "ui/prompt.tsx", SURFACE)).toBeNull();
  });
});
