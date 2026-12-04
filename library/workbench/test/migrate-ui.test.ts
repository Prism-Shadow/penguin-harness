import { createHash } from "node:crypto";
import fsSync from "node:fs";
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
    "ButtonProps",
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

export function HoistedVarShadow() {
  if (true) {
    var FieldLabel = ({ children }: { children: string }) => <span data-local>{children}</span>;
  }
  return <FieldLabel>Hoisted local</FieldLabel>;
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
    // Shadowed parameter `FieldLabel` and `ICONS` inside `Outer`, and hoisted `var FieldLabel` inside `HoistedVarShadow`, must NOT be rewritten AND must NOT keep dead root imports!
    expect(out).toContain("return <FieldLabel>{ICONS.trash}</FieldLabel>;");
    expect(out).toContain("return <FieldLabel>Hoisted local</FieldLabel>;");
    expect(out).not.toContain('from "@prismshadow/penguin-ui"');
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
      <CardHeader title="Fish &amp; Chips" />
      <label><FieldLabel required={count > 0}>Nested</FieldLabel><input /></label>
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
    // HTML entities in JSX StringLiteral attributes decode once instead of double-escaping!
    expect(out).toContain('<CardTitle>{"Fish & Chips"}</CardTitle>');
    // Dynamic `required={count > 0}` inside `<label>` preserves dynamic required indicator!
    expect(out).toContain("{(count > 0) ? <span aria-hidden");
    // Leading space in ` status` after `</b>` is preserved!
    expect(out).toContain('<Label htmlFor="s"><b>Server</b> status</Label>');
    // Direct JSX initializer `footer=<button>Save</button>` is preserved!
    expect(out).toContain("<DialogFooter><button>Save</button></DialogFooter>");
    // Explicit `children="Explicit body"` does not duplicate children (`TS2710`)!
    expect(out).toContain(
      '<Alert tone="info"><AlertTitle>Heading</AlertTitle><AlertDescription>Explicit body</AlertDescription></Alert>',
    );
    // JS string `"a&copy;"` is wrapped in `={"a&copy;"}` so JSX does not entity-decode `&copy;`, and `onValueChange` narrows to `"a&copy;" | "b"`!
    expect(out).toContain('value={"a&copy;"}');
    expect(out).toContain('as "a&copy;" | "b"');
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

  it("supports namespace imports (import * as UI), UI.ModalProps types, dynamic ICONS[name], and local barrel side-effect preservation", () => {
    const kitSource = `globalThis.__kitInit = true;\nexport { Modal } from "@prismshadow/penguin-ui";\n`;
    const appSource = `import * as UI from "@prismshadow/penguin-ui";
import { ICONS } from "@prismshadow/penguin-ui";
import { Modal } from "./kit.js";

export type Borrowed = UI.ModalProps["title"];

export function Page({ iconKey }: { iconKey: string }) {
  return (
    <UI.Card padding="none">
      <Modal open={true} onClose={() => {}} title="From kit">{ICONS[iconKey]}</Modal>
      <UI.NoticeStrip tone="info">{UI.ICONS.trash}</UI.NoticeStrip>
      <UI.Prose text="kept on root namespace" />
    </UI.Card>
  );
}
`;
    const localBarrelExports = new Map([["ui/kit:Modal", "Modal"]]);
    const kitOut = transformWorkbenchUiSource(ts, kitSource, "ui/kit.ts", SURFACE, {
      localBarrelExports,
    });
    const appOut = transformWorkbenchUiSource(ts, appSource, "ui/app.tsx", SURFACE, {
      localBarrelExports,
    });
    expect(kitOut).toBe("globalThis.__kitInit = true;\n");
    expect(appOut).not.toBeNull();
    // Side-effect import `import "./kit.js";` is preserved when all named specifiers migrate away!
    expect(appOut).toContain('import "./kit.js";');
    // `<UI.Card>` rewrites to `<Card>` from `/primitives`, while `<UI.Prose>` stays on `UI`!
    expect(appOut).not.toContain("<UI.Card");
    expect(appOut).toContain('<Card padding="none">');
    expect(appOut).toContain("<UI.Prose");
    // `UI.ModalProps` is synthesized without leaving a broken root namespace member!
    expect(appOut).not.toContain("UI.ModalProps");
    // Dynamic `ICONS[iconKey]` synthesizes a local `const ICONS` map instead of importing retired `ICONS`!
    expect(appOut).toContain("const ICONS: Readonly<Record<string, string>> =");
    expect(appOut).toContain('<AlertStrip tone="info">');

    // Mixed barrel `import { Modal, ICONS, type ModalProps, type Settings } from "./kit.js"` keeps
    // `import "./kit.js";` side-effect evaluation, synthesizes `ModalProps` + `ICONS`, and preserves
    // parameter default bindings when a function body declares `var`!
    const mixedBarrelApp = `import { Modal, ICONS, type ModalProps, type Settings } from "./kit.js";
import { Button, ConfirmModal, Tabs, type MenuItemProps } from "@prismshadow/penguin-ui";

export function withDefault(Btn = Button) {
  var Button = "local-var-in-body";
  return { Btn, Button };
}

export function Mixed({
  name,
  cfg,
  item,
  busy,
  onNamedTab,
}: {
  name: string;
  cfg: Settings;
  item: MenuItemProps;
  busy: boolean;
  onNamedTab: (k: "one" | "two") => void;
}): ModalProps["title"] {
  const aria: string | undefined = item["aria-label"];
  let mutKey = "one" as "one" | "two";
  return String(
    <div>
      <Modal
        open={true}
        onClose={() => {}}
        title={aria ?? cfg.title}
        titleInfo={<ConfirmModal open={true} onClose={() => {}} onConfirm={() => {}} title="Nested" confirmLabel="OK" cancelLabel="No" busy={busy}>Sure?</ConfirmModal>}
      >
        {ICONS[name]}
      </Modal>
      <Tabs active="one" onChange={() => {}} items={[{ key: mutKey, label: (mutKey = "two") }]} />
      <Tabs active="one" onChange={onNamedTab} items={[{ key: "one", label: "1" }, { key: "two", label: "2" }]} />
    </div>,
  );
}
`;
    const mixedMap = new Map([
      ["ui/kit:Modal", "Modal"],
      ["ui/kit:ICONS", "ICONS"],
      ["ui/kit:ModalProps", "ModalProps"],
    ]);
    const mixedOut = transformWorkbenchUiSource(ts, mixedBarrelApp, "ui/mixed.tsx", SURFACE, {
      localBarrelExports: mixedMap,
    })!;
    expect(mixedOut).not.toBeNull();
    expect(mixedOut).toContain('import "./kit.js";\nimport { type Settings } from "./kit.js";');
    expect(mixedOut).toContain("type ModalProps =");
    expect(mixedOut).toContain("const ICONS: Readonly<Record<string, string>> =");
    expect(mixedOut).toContain("Button,");
    expect(mixedOut).not.toContain("info={{");
    // Verify the generated TSX parses with zero syntax diagnostics!
    const parsedMixed = ts.createSourceFile(
      "ui/mixed.tsx",
      mixedOut,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    expect(
      (parsedMixed as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics ?? [],
    ).toHaveLength(0);
  });
});

describe("migrateWorkbenchUi staging, atomicity, concurrency, and permissions", () => {
  function mockRuntime(onTypesRequested?: () => void): UiRuntime {
    const primDts = `
      export declare function AlertStrip(props: { tone: "info" | "warning" | "danger" | "success"; children?: unknown }): any;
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
      types: () => {
        onTypesRequested?.();
        return types;
      },
      file: async () => null,
    };
  }

  it("hides active pre-flight staging from listFolders, aborts on concurrent edit or newly added file during beforeWrite, and preserves 0o664 modes", async () => {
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
      await fs.writeFile(aPath, origA);
      await fs.chmod(aPath, 0o664);

      const folder1 = (await readFolder(wbDir, "demo"))!;
      let sawActiveStagingDir = false;
      const runtimeWithActiveStagingCheck = mockRuntime(() => {
        // Pre-flight `compileWorkbenchUi` calls `runtime.types()` WHILE `.migrate-ui.penguin-tmp-*` is live on disk!
        const rawEntries = fsSync.readdirSync(tmpRoot);
        if (rawEntries.some((n) => n.startsWith(".migrate-ui.penguin-tmp"))) {
          sawActiveStagingDir = true;
        }
      });

      // 1. Concurrent edit during `beforeWrite` must NOT be clobbered!
      const editedA = `// concurrent user edit\n${origA}`;
      const abortedOnEdit = await migrateWorkbenchUi(ts, folder1, runtimeWithActiveStagingCheck, {
        beforeWrite: async () => {
          await fs.writeFile(aPath, editedA, "utf8");
        },
      });
      expect(sawActiveStagingDir).toBe(true);
      expect(abortedOnEdit).toBeNull();
      expect(await fs.readFile(aPath, "utf8")).toBe(editedA);

      // Verify `listFolders` explicitly ignores `.migrate-ui.penguin-tmp-*` directories on disk!
      const fakeStage = path.join(tmpRoot, ".migrate-ui.penguin-tmp-check");
      await fs.mkdir(path.join(fakeStage, "ui"), { recursive: true });
      await fs.writeFile(path.join(fakeStage, "package.json"), '{"name":"hidden"}');
      const listedWhileStaged = await listFolders(tmpRoot);
      expect(listedWhileStaged.map((f) => f.id)).toEqual(["demo"]);
      await fs.rm(fakeStage, { recursive: true, force: true });

      // 2. Newly added `ui/a.js` twin during `beforeWrite` must abort BEFORE mutating `ui/a.tsx`!
      await fs.writeFile(aPath, origA);
      await fs.chmod(aPath, 0o664);
      const folder2 = (await readFolder(wbDir, "demo"))!;
      const abortedOnAddedTwin = await migrateWorkbenchUi(ts, folder2, mockRuntime(), {
        beforeWrite: async () => {
          await fs.writeFile(path.join(wbDir, "ui", "a.js"), "export {};\n");
        },
      });
      expect(abortedOnAddedTwin).toBeNull();
      expect(await fs.readFile(aPath, "utf8")).toBe(origA);
      await fs.rm(path.join(wbDir, "ui", "a.js"));

      // 3. Clean run preserves the file's mode despite the process umask. POSIX records the
      //    group-writable `0o664` set above; Windows has no group/other bits and reports `0o666`
      //    for any writable file, so compare against what the filesystem actually recorded.
      const modeBefore = (await fs.stat(aPath)).mode & 0o777;
      if (process.platform !== "win32") expect(modeBefore).toBe(0o664);
      const folder3 = (await readFolder(wbDir, "demo"))!;
      const ok = await migrateWorkbenchUi(ts, folder3, mockRuntime(), {
        beforeWrite: async () => {},
      });
      expect(ok).not.toBeNull();
      expect((await fs.stat(aPath)).mode & 0o777).toBe(modeBefore);
      expect(await fs.readFile(aPath, "utf8")).toContain("AlertStrip");
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("rolls back the entire batch on synchronous rename failure, recovers from interrupted .migrate-ui-journal, and rejects post-publish revision drift", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "wb-mig-undo-"));
    const origRenameSync = fsSync.renameSync;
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
      fsSync.renameSync = ((
        oldP: Parameters<typeof origRenameSync>[0],
        newP: Parameters<typeof origRenameSync>[1],
      ) => {
        if (String(newP) === bPath) {
          destRenames++;
          if (destRenames === 1) {
            const err = new Error("EBUSY: resource busy") as NodeJS.ErrnoException;
            err.code = "EBUSY";
            throw err;
          }
        }
        return origRenameSync(oldP, newP);
      }) as typeof fsSync.renameSync;

      const failed = await migrateWorkbenchUi(ts, folder, mockRuntime(), {
        beforeWrite: async () => {},
      });
      fsSync.renameSync = origRenameSync;

      expect(failed).toBeNull();
      expect(await fs.readFile(aPath, "utf8")).toBe(srcA);
      expect(await fs.readFile(bPath, "utf8")).toBe(srcB);
      expect((await fs.readdir(wbDir)).some((n) => n.includes(".migrate-ui"))).toBe(false);

      // 2. Post-publish revision mismatch (an extra file slipped into `ui/` during final rename) rolls back cleanly!
      const folderDrift = (await readFolder(wbDir, "two-files"))!;
      let injectedExtra = false;
      fsSync.renameSync = ((
        oldP: Parameters<typeof origRenameSync>[0],
        newP: Parameters<typeof origRenameSync>[1],
      ) => {
        const res = origRenameSync(oldP, newP);
        if (!injectedExtra && String(newP) === bPath) {
          injectedExtra = true;
          fsSync.writeFileSync(path.join(wbDir, "ui", "extra.js"), "export const x = 1;\n");
        }
        return res;
      }) as typeof fsSync.renameSync;

      const drifted = await migrateWorkbenchUi(ts, folderDrift, mockRuntime(), {
        beforeWrite: async () => {},
      });
      fsSync.renameSync = origRenameSync;
      expect(drifted).toBeNull();
      expect(await fs.readFile(aPath, "utf8")).toBe(srcA);
      expect(await fs.readFile(bPath, "utf8")).toBe(srcB);
      await fs.rm(path.join(wbDir, "ui", "extra.js"));

      // 3. Crash-recovery journal restores half-migrated batch on next load, ignores path traversal,
      // and never overwrites an in-place user edit on the same inode!
      const outsidePath = path.join(tmpRoot, "outside.tsx");
      await fs.writeFile(aPath, srcA);
      await fs.writeFile(bPath, srcB);
      const journalDir = path.join(wbDir, ".migrate-ui-journal.penguin-tmp");
      await fs.mkdir(path.join(journalDir, "originals"), { recursive: true });
      await fs.writeFile(path.join(journalDir, "originals", "0"), srcA);
      await fs.writeFile(path.join(journalDir, "originals", "1"), "SHOULD_NOT_ESCAPE");
      const crashedBytes = "// half-crashed migrated a.tsx\n";
      await fs.writeFile(aPath, crashedBytes);
      const crashedAStat = await fs.lstat(aPath);
      const crashedSha = createHash("sha256").update(crashedBytes).digest("hex");
      await fs.writeFile(
        path.join(journalDir, "journal.json"),
        JSON.stringify({
          expectedPostRevision: "interrupted-revision",
          entries: [
            {
              index: 0,
              rel: "ui/a.tsx",
              incomingIno: Number(crashedAStat.ino),
              incomingSha256: crashedSha,
              mode: 0o644,
            },
            {
              index: 1,
              rel: "../outside.tsx",
              incomingIno: 0,
              incomingSha256: crashedSha,
              mode: 0o644,
            },
          ],
        }),
      );
      const crashedFolder = (await readFolder(wbDir, "two-files"))!;
      let sawRestoredBeforeWrite = false;
      const recovered = await migrateWorkbenchUi(ts, crashedFolder, mockRuntime(), {
        beforeWrite: async () => {
          sawRestoredBeforeWrite = (await fs.readFile(aPath, "utf8")) === srcA;
        },
      });
      expect(sawRestoredBeforeWrite).toBe(true);
      expect(fsSync.existsSync(outsidePath)).toBe(false);
      expect(recovered).not.toBeNull();
      expect(await fs.readFile(aPath, "utf8")).toContain("AlertStrip");
      expect(await fs.readFile(bPath, "utf8")).toContain("Label");
      expect((await fs.readdir(wbDir)).some((n) => n.includes(".migrate-ui-journal"))).toBe(false);

      // 4. In-place edit on the same inode is preserved (sha256 mismatch prevents clobbering user bytes)!
      await fs.mkdir(path.join(journalDir, "originals"), { recursive: true });
      await fs.writeFile(path.join(journalDir, "originals", "0"), srcA);
      const inPlaceUserBytes = `// user saved in place\nexport const A = () => null;\n`;
      await fs.writeFile(aPath, inPlaceUserBytes);
      const sameInoStat = await fs.lstat(aPath);
      await fs.writeFile(
        path.join(journalDir, "journal.json"),
        JSON.stringify({
          expectedPostRevision: "interrupted-revision",
          entries: [
            {
              index: 0,
              rel: "ui/a.tsx",
              incomingIno: Number(sameInoStat.ino),
              incomingSha256: "stale-migrated-sha256",
              mode: 0o644,
            },
          ],
        }),
      );
      const inPlaceFolder = (await readFolder(wbDir, "two-files"))!;
      await migrateWorkbenchUi(ts, inPlaceFolder, mockRuntime(), {
        beforeWrite: async () => {},
      });
      expect(await fs.readFile(aPath, "utf8")).toBe(inPlaceUserBytes);
    } finally {
      fsSync.renameSync = origRenameSync;
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});
