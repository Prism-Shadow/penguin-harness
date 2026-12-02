import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  migrateWorkbenchUi,
  transformWorkbenchUiSource,
  type RuntimeSurface,
} from "../src/compile-ui.js";
import { listFolders, readFolder } from "../src/store.js";
import type { UiRuntime } from "../src/ui-runtime.js";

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
    "Table",
    "TableBody",
    "TableCell",
    "TableHead",
    "TableHeader",
    "TableHeaderCell",
    "TableHeaderProps",
    "TableRow",
    "Tabs",
    "TabsList",
    "TabsTrigger",
  ]),
  icons: new Set([
    "DownloadGlyphIcon",
    "Gauge",
    "GaugeIcon",
    "IconGlyph",
    "MoreHorizontalIcon",
    "PenLineIcon",
    "PlusGlyphIcon",
    "Trash2Icon",
  ]),
  alertDialogAcceptsNodeGlyph: true,
  iconAcceptsDecor: true,
  tabsGeneric: true,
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
    <LegacyModal key="m1" open={open} onClose={() => {}} title="Settings" headerless bare>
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
    expect(out).toContain('<Dialog key="m1" open={open} onClose={() => {}}>');
    expect(out).toContain('<DialogContent ariaLabel="Settings">');
    expect(out).not.toContain("<DialogHeader");
    expect(out).not.toContain("<DialogBody");
    expect(out).toContain("<Trash2Icon size={14} />");
    expect(out).toContain('"Keep Modal and ICONS and NoticeStripTone untouched in strings"');
    expect(transformWorkbenchUiSource(ts, out!, "ui/view.tsx", SURFACE)).toBeNull();
  });

  it("respects lexical scope shadowing in both directions and avoids alias/type-only import collisions", () => {
    const input = `import {
  CardHeader as cardHeader,
  Dropdown,
  FieldLabel,
  ICONS,
  MenuItem,
  Modal as Dialog,
  type ButtonProps as Label,
} from "@prismshadow/penguin-ui";

export function Outer({ FieldLabel, ICONS }: { FieldLabel: (p: { children: string }) => null; ICONS: { trash: string } }) {
  return <FieldLabel>{ICONS.trash}</FieldLabel>;
}

export function InnerCapture({ Label: CustomLabel }: { Label: (p: { children: string }) => null }) {
  return (
    <div>
      <CustomLabel>ok</CustomLabel>
      <FieldLabel htmlFor="x">Real primitive label</FieldLabel>
      <cardHeader title="Lowercase alias" />
      <Dialog open={true} onClose={() => {}} title="Aliased modal">Body</Dialog>
      <Dropdown open={true} setOpen={() => {}} button={<button>Open</button>}>
        <MenuItem label="Pick" glyph={ICONS.penLine} onSelect={() => {}} />
      </Dropdown>
    </div>
  );
}
`;
    const out = transformWorkbenchUiSource(ts, input, "ui/scope.tsx", SURFACE)!;
    expect(out).not.toBeNull();
    // Shadowed parameter `FieldLabel` and `ICONS` inside `Outer` must NOT be rewritten!
    expect(out).toContain("return <FieldLabel>{ICONS.trash}</FieldLabel>;");
    // Unshadowed `FieldLabel` inside `InnerCapture` must NOT emit `<Label>` because `Label` is both a type alias and an inner parameter!
    expect(out).toContain("Label as __Ui_Label");
    expect(out).toContain('<__Ui_Label htmlFor="x">Real primitive label</__Ui_Label>');
    // Lowercase `cardHeader` alias must NOT emit intrinsic `<cardHeader>`!
    expect(out).not.toContain("<cardHeader");
    expect(out).toContain("<CardHeader><CardTitle>Lowercase alias</CardTitle></CardHeader>");
    // `Modal as Dialog` must NOT produce duplicate `Dialog` imports!
    expect(out).toContain("Dialog as __Ui_Dialog");
    // `MenuItem` preserves `decor="menu"` and `text-fg-subtle`!
    expect(out).toContain('<PenLineIcon decor="menu" className="text-fg-subtle" />');
    expect(transformWorkbenchUiSource(ts, out, "ui/scope.tsx", SURFACE)).toBeNull();
  });

  it("escapes special JSX characters and HTML entities in moved strings, preserves JsxText leading whitespace, and supports direct JSX initializers", () => {
    const input = `import { CardHeader, FieldLabel, Modal, Notice, Tabs } from "@prismshadow/penguin-ui";

export function Escaping({ count }: { count: number }) {
  return (
    <div>
      <CardHeader title="Example {count} <tag>" />
      <FieldLabel htmlFor="s"><b>Server</b> status</FieldLabel>
      <Modal open={true} onClose={() => {}} title="Save" footer=<button>Save</button>>
        <Notice tone="info" title="Heading" children="Explicit body" />
      </Modal>
      <Tabs
        items={[
          { key: "a&copy;", label: "First {count}", badge: "x&amp;y" },
          { key: "b", label: "Second" },
        ]}
        active="a&copy;"
        onChange={(k) => {
          if (k === "b") void count;
        }}
      />
    </div>
  );
}
`;
    const out = transformWorkbenchUiSource(ts, input, "ui/escape.tsx", SURFACE)!;
    expect(out).not.toBeNull();
    // `{count}` in string literal must stay a string literal, NEVER executable JSX!
    expect(out).toContain('<CardTitle>{"Example {count} <tag>"}</CardTitle>');
    // Leading space in ` status` after `</b>` is preserved!
    expect(out).toContain('<Label htmlFor="s"><b>Server</b> status</Label>');
    // Direct JSX initializer `footer=<button>Save</button>` is preserved!
    expect(out).toContain("<DialogFooter><button>Save</button></DialogFooter>");
    // Explicit `children="Explicit body"` does not duplicate children (`TS2710`)!
    expect(out).toContain(
      '<Alert tone="info"><AlertTitle>Heading</AlertTitle><AlertDescription>Explicit body</AlertDescription></Alert>',
    );
    // JS string `"a&copy;"` is wrapped in `={"a&copy;"}` so JSX does not entity-decode `&copy;`, and `<Tabs<"a&copy;" | "b">>` preserves union inference!
    expect(out).toContain('<Tabs<"a&copy;" | "b"> value={"a&copy;"}');
    expect(out).toContain('value={"a&copy;"} badge={"x&amp;y"}>{"First {count}"}</TabsTrigger>');
  });

  it("evaluates hook/call props unconditionally once in ConfirmModal and guards dynamic optional slots", () => {
    const input = `import { CardHeader, ConfirmModal, ICONS, Modal } from "@prismshadow/penguin-ui";

declare function useBusy(): boolean;
declare function useLocked(): boolean;
declare function makeClose(): () => void;

export function HooksAndSlots({ canSave, desc }: { canSave: boolean; desc?: string }) {
  return (
    <div>
      <CardHeader title="Head" description={desc} />
      <Modal open={true} onClose={() => {}} title="Edit" footer={canSave && <button>Save</button>}>
        Body
      </Modal>
      <ConfirmModal
        open={true}
        onClose={makeClose()}
        onConfirm={() => {}}
        title="Overwrite?"
        confirmLabel="Overwrite"
        cancelLabel="Cancel"
        tone="primary"
        glyph={ICONS.download}
        busy={useBusy()}
        confirmDisabled={useLocked()}
      >
        Proceed carefully.
      </ConfirmModal>
    </div>
  );
}
`;
    const stringGlyphSurface: RuntimeSurface = { ...SURFACE, alertDialogAcceptsNodeGlyph: false };
    const out = transformWorkbenchUiSource(ts, input, "ui/hooks.tsx", stringGlyphSurface)!;
    expect(out).not.toBeNull();
    const fnBody = out.split("export function HooksAndSlots")[1]!;
    // Each hook/factory runs exactly ONCE in an IIFE inside the component, never duplicated or short-circuited!
    expect(fnBody.match(/useBusy\(\)/g)).toHaveLength(1);
    expect(fnBody.match(/useLocked\(\)/g)).toHaveLength(1);
    expect(fnBody.match(/makeClose\(\)/g)).toHaveLength(1);
    // Optional dynamic `footer` and `description` guard against rendering empty wrappers when falsy/undefined!
    expect(out).toContain("? <DialogFooter>");
    expect(out).toContain("!== undefined ? <CardDescription>");
    // On a `glyph?: string` runtime, `glyph={ICONS.download}` inlines the SVG path string and drops `ICONS` completely!
    expect(out).not.toContain("ICONS");
    expect(out).toContain('glyph="M12 4v11');
  });

  it("keeps root Gauge chart on @prismshadow/penguin-ui, maps legacy TableHead to TableHeader, preserves non-foldable Menu props, and synthesizes retired *Props types", () => {
    const input = `import {
  Dropdown,
  Gauge,
  Menu,
  Table,
  TableHead,
  TableHeaderCell,
  type ModalProps,
  type NoticeVariant,
} from "@prismshadow/penguin-ui";

export type MyModal = Pick<ModalProps, "open" | "title"> & { variant: NoticeVariant };

export function Metrics({ rows }: { rows: React.ReactNode }) {
  return (
    <div>
      <Gauge value={3} max={10} figure="3" label="CPU" />
      <Table><TableHead><TableHeaderCell>Col</TableHeaderCell></TableHead></Table>
      <Dropdown open={true} setOpen={() => {}} button={<button>Menu</button>}>
        <Menu key="m" children={rows} />
      </Dropdown>
    </div>
  );
}
`;
    const out = transformWorkbenchUiSource(ts, input, "ui/gauge.tsx", SURFACE)!;
    expect(out).not.toBeNull();
    // `Gauge` MUST stay on `@prismshadow/penguin-ui` (chart), NEVER redirected to `/icons`!
    expect(out).toContain('import { Gauge } from "@prismshadow/penguin-ui";');
    expect(out).not.toContain('from "@prismshadow/penguin-ui/icons"');
    // Root `TableHead` (`<thead><tr>`) renames to `TableHeader`!
    expect(out).toContain(
      "<Table><TableHeader><TableHeaderCell>Col</TableHeaderCell></TableHeader></Table>",
    );
    // `<Menu key="m" children={rows} />` is NOT dropped by folding — `<DropdownMenuList key="m" children={rows} />` is preserved inside `bare`!
    expect(out).toContain("<DropdownMenuContent bare>");
    expect(out).toContain('<DropdownMenuList key="m" children={rows} />');
    // Retired `ModalProps` and `NoticeVariant` are synthesized locally without leaving broken root imports!
    expect(out).toContain("type ModalProps =");
    expect(out).toContain("type NoticeVariant =");
  });

  it("supports namespace imports (import * as UI) and multi-file local barrel re-exports", () => {
    const kitSource = `export { Button, Modal } from "@prismshadow/penguin-ui";\n`;
    const appSource = `import * as UI from "@prismshadow/penguin-ui";
import { Button, Modal } from "./kit.js";

export function Page() {
  return (
    <UI.Card>
      <Button>From kit</Button>
      <Modal open={true} onClose={() => {}} title="From kit">Hi</Modal>
      <UI.NoticeStrip tone="info">{UI.ICONS.trash}</UI.NoticeStrip>
      <UI.Prose text="kept on root namespace" />
    </UI.Card>
  );
}
`;
    const localBarrelExports = new Map([
      ["ui/kit:Button", "Button"],
      ["ui/kit:Modal", "Modal"],
    ]);
    const kitOut = transformWorkbenchUiSource(ts, kitSource, "ui/kit.ts", SURFACE, {
      localBarrelExports,
    });
    const appOut = transformWorkbenchUiSource(ts, appSource, "ui/app.tsx", SURFACE, {
      localBarrelExports,
    });
    expect(kitOut).toBe('export { Button } from "@prismshadow/penguin-ui/primitives";\n');
    expect(appOut).not.toBeNull();
    expect(appOut).toContain('import * as UI from "@prismshadow/penguin-ui";');
    expect(appOut).toContain('import { Button } from "./kit.js";');
    expect(appOut).not.toContain("Modal");
    expect(appOut).toContain("<UI.Prose");
    expect(appOut).toContain('<AlertStrip tone="info">');
  });
});

describe("migrateWorkbenchUi staging, atomicity, concurrency, and permissions", () => {
  function mockRuntime(): UiRuntime {
    const primDts = `
      export declare function AlertStrip(props: { tone: string; children?: unknown }): any;
      export declare function Label(props: { htmlFor?: string; children?: unknown }): any;
    `;
    const iconDts = `export declare function Trash2Icon(props: { size?: number }): any;\n`;
    const reactDts = `
      export namespace JSX {
        interface IntrinsicElements { [elem: string]: any; }
      }
      export type ReactNode = any;
    `;
    const types = new Map<string, Uint8Array>([
      [
        "node_modules/@prismshadow/penguin-ui/package.json",
        Buffer.from(
          JSON.stringify({
            name: "@prismshadow/penguin-ui",
            exports: {
              ".": { types: "./index.d.ts" },
              "./primitives": { types: "./primitives.d.ts" },
              "./icons": { types: "./icons.d.ts" },
            },
          }),
        ),
      ],
      ["node_modules/@prismshadow/penguin-ui/index.d.ts", Buffer.from("export {};\n")],
      ["node_modules/@prismshadow/penguin-ui/primitives.d.ts", Buffer.from(primDts)],
      ["node_modules/@prismshadow/penguin-ui/icons.d.ts", Buffer.from(iconDts)],
      [
        "node_modules/react/package.json",
        Buffer.from(
          JSON.stringify({
            name: "react",
            exports: {
              ".": { types: "./index.d.ts" },
              "./jsx-runtime": { types: "./jsx-runtime.d.ts" },
            },
          }),
        ),
      ],
      ["node_modules/react/index.d.ts", Buffer.from(reactDts)],
      [
        "node_modules/react/jsx-runtime.d.ts",
        Buffer.from(
          "export declare function jsx(t: any, p: any, k?: any): any;\nexport const jsxs = jsx;\nexport namespace JSX { interface IntrinsicElements { [k: string]: any; } }\n",
        ),
      ],
    ]);
    return {
      manifest: {
        version: "0.2.20-test",
        imports: {
          "@prismshadow/penguin-ui": "ui.js",
          "@prismshadow/penguin-ui/primitives": "prim.js",
          "@prismshadow/penguin-ui/icons": "icons.js",
          react: "react.js",
          "react/jsx-runtime": "jsx.js",
        },
        stylesheet: "ui.css",
        types: "types",
      },
      types: () => types,
      file: async () => null,
    };
  }

  it("hides pre-flight staging from listFolders, aborts on concurrent edit or newly added file during beforeWrite, and preserves file modes", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "wb-mig-unit-"));
    try {
      const wbDir = path.join(tmpRoot, "demo");
      await fs.mkdir(path.join(wbDir, "ui"), { recursive: true });
      await fs.writeFile(
        path.join(wbDir, "package.json"),
        JSON.stringify({ name: "demo", type: "module" }),
      );
      const aPath = path.join(wbDir, "ui", "a.tsx");
      const origA = `import { NoticeStrip } from "@prismshadow/penguin-ui";\nexport const A = () => <NoticeStrip tone="info">A</NoticeStrip>;\n`;
      await fs.writeFile(aPath, origA, { mode: 0o640 });
      await fs.chmod(aPath, 0o640);

      const folder1 = (await readFolder(wbDir, "demo"))!;
      // 1. Concurrent edit during `beforeWrite` must NOT be clobbered!
      const editedA = `// concurrent user edit\n${origA}`;
      const abortedOnEdit = await migrateWorkbenchUi(ts, folder1, mockRuntime(), {
        beforeWrite: async () => {
          // Also verify no staging folder is visible to `listFolders(tmpRoot)`!
          const listed = await listFolders(tmpRoot);
          expect(listed.map((f) => f.id)).toEqual(["demo"]);
          await fs.writeFile(aPath, editedA, "utf8");
        },
      });
      expect(abortedOnEdit).toBeNull();
      expect(await fs.readFile(aPath, "utf8")).toBe(editedA);

      // 2. Newly added `ui/a.js` twin during `beforeWrite` must abort BEFORE mutating `ui/a.tsx`!
      await fs.writeFile(aPath, origA, { mode: 0o640 });
      await fs.chmod(aPath, 0o640);
      const folder2 = (await readFolder(wbDir, "demo"))!;
      const abortedOnAddedTwin = await migrateWorkbenchUi(ts, folder2, mockRuntime(), {
        beforeWrite: async () => {
          await fs.writeFile(path.join(wbDir, "ui", "a.js"), "export {};\n");
        },
      });
      expect(abortedOnAddedTwin).toBeNull();
      expect(await fs.readFile(aPath, "utf8")).toBe(origA);
      await fs.rm(path.join(wbDir, "ui", "a.js"));

      // 3. Clean run preserves file mode `0o640`!
      const folder3 = (await readFolder(wbDir, "demo"))!;
      const ok = await migrateWorkbenchUi(ts, folder3, mockRuntime());
      expect(ok).not.toBeNull();
      expect((await fs.stat(aPath)).mode & 0o777).toBe(0o640);
      expect(await fs.readFile(aPath, "utf8")).toContain("AlertStrip");
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("rolls back the entire batch and leaves zero .penguin-tmp leftovers if rename fails on the second file", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "wb-mig-undo-"));
    const origRename = fs.rename;
    try {
      const wbDir = path.join(tmpRoot, "two-files");
      await fs.mkdir(path.join(wbDir, "ui"), { recursive: true });
      await fs.writeFile(
        path.join(wbDir, "package.json"),
        JSON.stringify({ name: "two-files", type: "module" }),
      );
      const aPath = path.join(wbDir, "ui", "a.tsx");
      const bPath = path.join(wbDir, "ui", "b.tsx");
      const srcA = `import { NoticeStrip } from "@prismshadow/penguin-ui";\nexport const A = () => <NoticeStrip tone="info">A</NoticeStrip>;\n`;
      const srcB = `import { FieldLabel } from "@prismshadow/penguin-ui";\nexport const B = () => <FieldLabel htmlFor="x">B</FieldLabel>;\n`;
      await fs.writeFile(aPath, srcA);
      await fs.writeFile(bPath, srcB);

      const folder = (await readFolder(wbDir, "two-files"))!;
      let destRenames = 0;
      fs.rename = (async (
        oldP: Parameters<typeof origRename>[0],
        newP: Parameters<typeof origRename>[1],
      ) => {
        if (String(newP) === bPath) {
          destRenames++;
          if (destRenames === 1) {
            const err = new Error("EBUSY: resource busy") as NodeJS.ErrnoException;
            err.code = "EBUSY";
            throw err;
          }
        }
        return origRename(oldP, newP);
      }) as typeof fs.rename;

      const failed = await migrateWorkbenchUi(ts, folder, mockRuntime());
      fs.rename = origRename;

      expect(failed).toBeNull();
      // Both `ui/a.tsx` and `ui/b.tsx` were rolled back to their exact legacy bytes, with zero `.penguin-tmp` files left!
      expect(await fs.readFile(aPath, "utf8")).toBe(srcA);
      expect(await fs.readFile(bPath, "utf8")).toBe(srcB);
      const rootEntries = await fs.readdir(wbDir);
      expect(rootEntries.some((n) => n.includes(".penguin-tmp"))).toBe(false);
    } finally {
      fs.rename = origRename;
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});
