/**
 * Automatic AST migration of legacy user-authored Workbench TSX pages onto
 * `@prismshadow/penguin-ui/primitives` and `@prismshadow/penguin-ui/icons` once the server's
 * page runtime retires legacy prop-based wrappers (`Modal`, `ConfirmModal`, `Dropdown`, `Menu*`,
 * `Notice*`, `FieldLabel`, `GlyphIcon`) from `@prismshadow/penguin-ui`.
 *
 * - Given a server whose page runtime provides `/primitives` and `/icons` and whose root
 *   `@prismshadow/penguin-ui` no longer declares `Modal`, `ConfirmModal`, `Dropdown`, `Menu*`,
 *   `Notice*`, `FieldLabel`, or `GlyphIcon`, when an existing workbench on disk using those legacy
 *   components (alongside root-only `Prose` and `PlusIcon`) reloads, its `ui/app.tsx` upgrades to
 *   compound primitives and named icons, compiles and serves `ui/app.js` cleanly, and records both
 *   the pre-migration source and the migrated source in `agent_state.git/` history.
 * - Given a `.zip` archive of a legacy workbench uploaded to `POST …/workbenches/archive`, when
 *   imported onto that server, it migrates, loads with `error: null`, and preserves both versions
 *   in history.
 * - Given an already-migrated workbench reloaded again, no file is rewritten and no duplicate
 *   commit is recorded.
 * - Given a legacy workbench whose `ui/app.tsx` spreads dynamic props (`<Modal {...bag} />`) that
 *   static AST rewriting declines to guess, pre-flight compilation rejects the staging copy,
 *   leaves `ui/app.tsx` byte-for-byte untouched on disk, and reports the compiler diagnostic.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agentStateDir } from "@prismshadow/penguin-core";
import type {
  WorkbenchArchiveInstallResponse,
  WorkbenchInfo,
  WorkbenchVersion,
} from "../src/api/types.js";
import { webDistWithUiRuntime } from "./fixtures/workbench-runtime.js";
import { apiClient, createTestApp, makeTempRoot, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PROJECT = "owner_mig-ui";
const AGENT = "default_agent";
const BASE = `/api/projects/${PROJECT}/agents/${AGENT}/workbenches`;

const MANIFEST = {
  name: "Workbench",
  requires: { host: { iface: "@prismshadow/penguin-server#WorkbenchHost", from: "Host" } },
  provides: { main: "@prismshadow/penguin-server#WorkbenchMain" },
  contributes: {
    "WebModule.sessionTabs": [
      {
        id: "page.main",
        key: "main",
        title: "Page",
        renderer: { iframe: { src: "ui/index.html" } },
      },
    ],
  },
  children: [],
};

const INDEX = `/// <reference no-default-lib="true" />
/// <reference lib="es2022" />
import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";

export default {
  modules: {
    Workbench: {
      create() {
        return { api: { main: { async handle() { return { body: null }; } } } };
      },
    },
  },
} satisfies WorkbenchPackage;
`;

const HTML = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="app.js"></script>
  </body>
</html>
`;

const LEGACY_APP_TSX = `import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmModal,
  Dropdown,
  FieldLabel,
  GlyphIcon,
  ICONS,
  ICON_SIZE,
  Input,
  Menu,
  MenuItem,
  MenuSeparator,
  Modal,
  Notice,
  NoticeStrip,
  PlusIcon,
  Prose,
  Tabs,
  type NoticeStripTone,
} from "@prismshadow/penguin-ui";

export function App({ dynamicPath, tone }: { dynamicPath: string; tone: NoticeStripTone }) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tab, setTab] = useState("overview");

  return (
    <Card padding="none">
      <CardHeader
        title="Board"
        description="Legacy workbench"
        actions={
          <Dropdown
            open={menuOpen}
            setOpen={setMenuOpen}
            button={
              <Button size="sm" leading={<GlyphIcon d={ICONS.ellipsis} size={ICON_SIZE.iconButton} />}>
                Actions
              </Button>
            }
          >
            <Menu label="Board actions" density="sm">
              <MenuItem label="Edit" glyph={ICONS.penLine} onSelect={() => setOpen(true)} />
              <MenuSeparator />
              <MenuItem label="Delete" glyph={ICONS.trash} danger onSelect={() => setConfirm(true)} />
            </Menu>
          </Dropdown>
        }
      />
      <Tabs
        items={[
          { key: "overview", label: "Overview" },
          { key: "logs", label: "Logs" },
        ]}
        active={tab}
        onChange={setTab}
      />
      <NoticeStrip tone={tone}>Status line</NoticeStrip>
      <Badge tone="success"><PlusIcon /><GlyphIcon d={dynamicPath} size={14} /></Badge>
      <Prose text="hello" />
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Edit board"
        titleInfo="Board metadata"
        footer={<Button size="sm" variant="primary" onClick={() => setOpen(false)}>Save</Button>}
      >
        <Notice tone="attention" title="Heads up">Check settings.</Notice>
        <FieldLabel htmlFor="board-name" required>Name</FieldLabel>
        <Input id="board-name" defaultValue="Demo" />
      </Modal>
      <ConfirmModal
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => setConfirm(false)}
        title="Delete board?"
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
      >
        Cannot be undone.
      </ConfirmModal>
    </Card>
  );
}

createRoot(document.getElementById("root")!).render(<App dynamicPath="M0 0" tone="info" />);
`;

const POST_CLEANUP_ROOT_DTS = `import type { ReactElement } from "react";
export declare function Prose(props: { text: string }): ReactElement;
export declare function PlusIcon(props: { size?: number }): ReactElement;
`;

const PRIMITIVES_DTS = `import type { HTMLAttributes, InputHTMLAttributes, LabelHTMLAttributes, ReactElement, ReactNode } from "react";

export type AlertStripTone = "info" | "success" | "attention" | "danger" | "neutral";
export type AlertTone = AlertStripTone | "destructive";
export type ButtonVariantInput = "primary" | "secondary" | "danger" | "ghost" | "link" | "default" | "outline" | "destructive";
export type ButtonSize = "xs" | "sm" | "md" | "base" | "icon" | "icon-sm";

export declare const ICON_SIZE: { readonly iconButton: number; readonly inlineGlyph: number };

export declare function Badge(props: { tone?: string; children?: ReactNode }): ReactElement;
export declare function Button(props: {
  variant?: ButtonVariantInput;
  size?: ButtonSize;
  leading?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children?: ReactNode;
}): ReactElement;

export declare function Card(props: { padding?: "none" | "sm" | "md"; children?: ReactNode }): ReactElement;
export declare function CardHeader(props: { className?: string; children?: ReactNode }): ReactElement;
export declare function CardTitle(props: { level?: 2 | 3 | 4; info?: ReactNode; children?: ReactNode }): ReactElement;
export declare function CardDescription(props: { children?: ReactNode }): ReactElement;
export declare function CardAction(props: HTMLAttributes<HTMLDivElement>): ReactElement;

export declare function Tabs(props: { value?: string; onValueChange?: (v: string) => void; children?: ReactNode }): ReactElement;
export declare function TabsList(props: { className?: string; children?: ReactNode }): ReactElement;
export declare function TabsTrigger(props: { value: string; badge?: string; disabled?: boolean; children?: ReactNode }): ReactElement;

export declare function AlertStrip(props: { tone: AlertStripTone; className?: string; children?: ReactNode }): ReactElement;
export declare function Alert(props: { tone?: AlertTone; variant?: string; glyph?: string | ReactNode; children?: ReactNode }): ReactElement;
export declare function AlertTitle(props: { children?: ReactNode }): ReactElement;
export declare function AlertDescription(props: { children?: ReactNode }): ReactElement;

export declare function Label(props: LabelHTMLAttributes<HTMLLabelElement> & { required?: boolean }): ReactElement;
export declare function Input(props: InputHTMLAttributes<HTMLInputElement>): ReactElement;

export declare function Dialog(props: { open: boolean; onClose?: () => void; children?: ReactNode }): ReactElement;
export declare function DialogContent(props: { widthClass?: string; className?: string; ariaLabel?: string; fullScreenOnPhone?: boolean; children?: ReactNode }): ReactElement;
export declare function DialogHeader(props: { hideClose?: boolean; closeLabel?: string; children?: ReactNode }): ReactElement;
export declare function DialogTitle(props: { info?: ReactNode; infoLabel?: string; children?: ReactNode }): ReactElement;
export declare function DialogDescription(props: { children?: ReactNode }): ReactElement;
export declare function DialogBody(props: { className?: string; children?: ReactNode }): ReactElement;
export declare function DialogFooter(props: { children?: ReactNode }): ReactElement;

export declare function AlertDialog(props: { open: boolean; onClose?: () => void; children?: ReactNode }): ReactElement;
export declare function AlertDialogContent(props: { title: string; tone?: "danger" | "primary"; glyph?: string; widthClass?: string; children?: ReactNode }): ReactElement;
export declare function AlertDialogBody(props: { children?: ReactNode }): ReactElement;
export declare function AlertDialogFooter(props: { children?: ReactNode }): ReactElement;
export declare function AlertDialogCancel(props: { disabled?: boolean; onClick?: () => void; children?: ReactNode }): ReactElement;
export declare function AlertDialogAction(props: { variant?: ButtonVariantInput; loading?: boolean; disabled?: boolean; onClick?: () => void; children?: ReactNode }): ReactElement;

export declare function DropdownMenu(props: { open?: boolean; onOpenChange?: (open: boolean) => void; children?: ReactNode }): ReactElement;
export declare function DropdownMenuTrigger(props: { children?: ReactNode }): ReactElement;
export declare function DropdownMenuContent(props: { label?: string; density?: "sm" | "md"; bare?: boolean; menuClass?: string; children?: ReactNode }): ReactElement;
export declare function DropdownMenuList(props: { label?: string; density?: "sm" | "md"; children?: ReactNode }): ReactElement;
export declare function DropdownMenuItem(props: { icon?: string | ReactNode; glyph?: string | ReactNode; variant?: "default" | "destructive"; danger?: boolean; onSelect: () => void; children?: ReactNode }): ReactElement;
export declare function DropdownMenuRadioItem(props: { checked: boolean; onSelect: () => void; children?: ReactNode }): ReactElement;
export declare function DropdownMenuSeparator(): ReactElement;
export declare function DropdownMenuLabel(props: { children?: ReactNode }): ReactElement;
`;

const ICONS_DTS = `import type { ReactElement } from "react";
export interface NamedIconProps {
  size?: number;
  className?: string;
  filled?: boolean;
}
export declare function IconGlyph(props: NamedIconProps & { d: string }): ReactElement;
export declare function MoreHorizontalIcon(props: NamedIconProps): ReactElement;
export declare function PenLineIcon(props: NamedIconProps): ReactElement;
export declare function Trash2Icon(props: NamedIconProps): ReactElement;
export declare function PlusGlyphIcon(props: NamedIconProps): ReactElement;
`;

async function webDistWithPostCleanupRuntime(root: string): Promise<string> {
  const web = await webDistWithUiRuntime(root);
  const runtimeDir = path.join(web, "workbench-runtime");
  await fs.writeFile(
    path.join(runtimeDir, "manifest.json"),
    JSON.stringify(
      {
        version: "0.2.20-fixture",
        imports: {
          "@prismshadow/penguin-ui": "penguin-ui.js",
          "@prismshadow/penguin-ui/primitives": "penguin-ui-primitives.js",
          "@prismshadow/penguin-ui/icons": "penguin-ui-icons.js",
          react: "react.js",
          "react/jsx-runtime": "react-jsx-runtime.js",
          "react-dom": "react-dom.js",
          "react-dom/client": "react-dom-client.js",
        },
        stylesheet: "penguin-ui.css",
        types: "types",
      },
      null,
      2,
    ),
  );
  await fs.writeFile(path.join(runtimeDir, "penguin-ui-primitives.js"), "export {};\n");
  await fs.writeFile(path.join(runtimeDir, "penguin-ui-icons.js"), "export {};\n");

  const uiPkgDir = path.join(runtimeDir, "types", "node_modules", "@prismshadow", "penguin-ui");
  await fs.writeFile(
    path.join(uiPkgDir, "package.json"),
    JSON.stringify(
      {
        name: "@prismshadow/penguin-ui",
        version: "0.2.20",
        type: "module",
        types: "./index.d.ts",
        exports: {
          ".": { types: "./index.d.ts" },
          "./primitives": { types: "./primitives.d.ts" },
          "./icons": { types: "./icons.d.ts" },
        },
      },
      null,
      2,
    ),
  );
  // Note: legacy Modal, ConfirmModal, Dropdown, Menu*, Notice*, FieldLabel, GlyphIcon, and ICONS
  // are intentionally ABSENT from index.d.ts here to simulate the post-cleanup runtime!
  await fs.writeFile(path.join(uiPkgDir, "index.d.ts"), POST_CLEANUP_ROOT_DTS);
  await fs.writeFile(path.join(uiPkgDir, "primitives.d.ts"), PRIMITIVES_DTS);
  await fs.writeFile(path.join(uiPkgDir, "icons.d.ts"), ICONS_DTS);
  return web;
}

async function writeWorkbench(root: string, id: string, files: Record<string, string>) {
  const dir = path.join(agentStateDir(root, PROJECT, AGENT), "workbenches", id);
  const all = {
    "package.json": JSON.stringify({ name: id, type: "module", penguin: { modules: [MANIFEST] } }),
    "index.ts": INDEX,
    ...files,
  };
  for (const [rel, text] of Object.entries(all)) {
    await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await fs.writeFile(path.join(dir, rel), text);
  }
  return dir;
}

describe("Automatic migration of legacy user Workbench TSX pages", { timeout: 30_000 }, () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;

  beforeAll(async () => {
    const web = await webDistWithPostCleanupRuntime(await makeTempRoot());
    t = await createTestApp({ config: { webDist: web } });
    const a = await provisionUser(t.app, "owner_mig");
    owner = apiClient(t.app, a.cookie);
    const created = await owner.post("/api/projects", { projectId: PROJECT, name: "mig" });
    expect(created.status, await created.text()).toBe(201);
  }, 30_000);

  afterAll(async () => {
    await t.cleanup();
  });

  async function reload(id: string): Promise<WorkbenchInfo> {
    const res = await owner.post(`${BASE}/${id}/reload`);
    expect(res.status).toBe(200);
    return ((await res.json()) as { workbench: WorkbenchInfo }).workbench;
  }

  async function versionsOf(id: string): Promise<WorkbenchVersion[]> {
    const res = await owner.get(`${BASE}/${id}/history`);
    expect(res.status).toBe(200);
    return ((await res.json()) as { versions: WorkbenchVersion[] }).versions;
  }

  it("upgrades an existing legacy TSX workbench on load, serves its compiled JS, and records both versions in history", async () => {
    const dir = await writeWorkbench(t.root, "legacy-board", {
      "ui/index.html": HTML,
      "ui/app.tsx": LEGACY_APP_TSX,
    });

    const loaded = await reload("legacy-board");
    expect(loaded.error).toBeNull();

    const rewritten = await fs.readFile(path.join(dir, "ui", "app.tsx"), "utf8");
    expect(rewritten).toContain('from "@prismshadow/penguin-ui/primitives"');
    expect(rewritten).toContain('from "@prismshadow/penguin-ui/icons"');
    // Protected root exports (`PlusIcon`, `Prose`) remain on `@prismshadow/penguin-ui`
    expect(rewritten).toContain('import { PlusIcon, Prose } from "@prismshadow/penguin-ui";');
    expect(rewritten).not.toContain("<Modal");
    expect(rewritten).not.toContain("<ConfirmModal");
    expect(rewritten).not.toContain("<Dropdown ");
    expect(rewritten).not.toContain("<Notice ");
    expect(rewritten).not.toContain("<NoticeStrip");
    expect(rewritten).not.toContain("<FieldLabel");
    expect(rewritten).not.toContain("<GlyphIcon");
    expect(rewritten).toContain("<Dialog ");
    expect(rewritten).toContain("<AlertDialog ");
    expect(rewritten).toContain("<DropdownMenu ");
    expect(rewritten).toContain("<Alert ");
    expect(rewritten).toContain("<AlertStrip ");
    expect(rewritten).toContain("<Label ");
    expect(rewritten).toContain("<IconGlyph ");
    expect(rewritten).toContain("<MoreHorizontalIcon ");
    expect(rewritten).toContain("<Trash2Icon ");

    const jsRes = await owner.get(`${BASE}/legacy-board/ui/app.js`);
    expect(jsRes.status).toBe(200);
    const emittedJs = await jsRes.text();
    expect(emittedJs).toContain('from "@prismshadow/penguin-ui/primitives"');
    expect(emittedJs).toContain('from "@prismshadow/penguin-ui/icons"');

    // Both the migrated version and the pre-migration snapshot are recorded in agent_state.git
    const versions = await versionsOf("legacy-board");
    expect(versions).toHaveLength(2);
    expect(versions[0]!.revision).toBe(loaded.revision);
    expect(versions[1]!.revision).not.toBe(loaded.revision);

    // Idempotence: a second reload touches nothing and creates no extra version
    const mtimeBefore = (await fs.stat(path.join(dir, "ui", "app.tsx"))).mtimeMs;
    const again = await reload("legacy-board");
    expect(again.error).toBeNull();
    expect(again.revision).toBe(loaded.revision);
    expect((await fs.stat(path.join(dir, "ui", "app.tsx"))).mtimeMs).toBe(mtimeBefore);
    expect(await versionsOf("legacy-board")).toHaveLength(2);
  });

  it("upgrades a legacy workbench uploaded as a zip archive on import and preserves its original version", async () => {
    const zipBytes = zipSync({
      "zip-board/package.json": strToU8(
        JSON.stringify({
          name: "zip-board",
          version: "1.0.0",
          type: "module",
          penguin: { modules: [MANIFEST] },
        }),
      ),
      "zip-board/index.ts": strToU8(INDEX),
      "zip-board/ui/index.html": strToU8(HTML),
      "zip-board/ui/app.tsx": strToU8(LEGACY_APP_TSX),
    });

    const res = await owner.post(`${BASE}/archive`, {
      dataBase64: Buffer.from(zipBytes).toString("base64"),
      overwrite: true,
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const { workbench } = (await res.json()) as WorkbenchArchiveInstallResponse;
    expect(workbench.error).toBeNull();

    const versions = await versionsOf("zip-board");
    expect(versions).toHaveLength(2);
    expect(versions[0]!.revision).toBe(workbench.revision);
  });

  it("leaves ui/app.tsx byte-for-byte untouched when dynamic spread props fail pre-flight compilation", async () => {
    const dynamicSpreadSource = `import { createRoot } from "react-dom/client";
import { Modal } from "@prismshadow/penguin-ui";

const bag: Record<string, unknown> = { open: true, title: "Opaque" };
createRoot(document.getElementById("root")!).render(<Modal {...bag}>Body</Modal>);
`;
    const dir = await writeWorkbench(t.root, "spread-board", {
      "ui/index.html": HTML,
      "ui/app.tsx": dynamicSpreadSource,
    });

    const failed = await reload("spread-board");
    expect(failed.error).toContain("TS2305");
    expect(await fs.readFile(path.join(dir, "ui", "app.tsx"), "utf8")).toBe(dynamicSpreadSource);
  });
});
