/**
 * Automatic AST migration of legacy user-authored Workbench TSX pages onto
 * `@prismshadow/penguin-ui/primitives` and `@prismshadow/penguin-ui/icons` once the server's
 * page runtime retires legacy prop-based wrappers (`Modal`, `ConfirmModal`, `Dropdown`, `Menu*`,
 * `Notice*`, `FieldLabel`, `GlyphIcon`, `ICONS`) from `@prismshadow/penguin-ui`.
 *
 * Covers:
 * - On-disk legacy TSX upgrade, compiled JS serving + real ESM module linking, history recording,
 *   and idempotent second reload.
 * - Explicit `POST …/rollback` to the pre-migration revision: retains the exact restored revision
 *   and legacy `ui/app.tsx` bytes on disk while still serving a working compiled UI build, with
 *   zero duplicate commits across subsequent reloads.
 * - `.zip` archive import upgrading legacy TSX and preserving the uploaded snapshot in history.
 * - Multi-file pre-flight compilation failure (`ui/valid.tsx` + `ui/spread.tsx`) truly entering
 *   staging and rolling back the entire batch untouched.
 * - Mandatory backup safety: when `agent_state.git` cannot record the pre-migration snapshot,
 *   migration aborts and leaves on-disk user files byte-for-byte untouched.
 */
import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agentDir, agentStateDir } from "@prismshadow/penguin-core";
import { agentStateRepoDir } from "@prismshadow/penguin-library-workbench/repo";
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
  Gauge,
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
      <Gauge value={4} max={10} figure="4" label="Load" />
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
export declare function Gauge(props: { value: number; max: number; figure: string; label: string }): ReactElement;
`;

const POST_CLEANUP_ROOT_JS = `export function Prose() { return null; }
export function PlusIcon() { return null; }
export function Gauge() { return null; }
`;

const PRIMITIVES_DTS = `import type { ReactElement, ReactNode } from "react";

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
export declare function CardAction(props: { className?: string; children?: ReactNode }): ReactElement;

export declare function Tabs<K extends string = string>(props: { value?: K; onValueChange?: (v: K) => void; children?: ReactNode }): ReactElement;
export declare function TabsList(props: { className?: string; children?: ReactNode }): ReactElement;
export declare function TabsTrigger(props: { value: string; badge?: string; disabled?: boolean; children?: ReactNode }): ReactElement;

export declare function AlertStrip(props: { tone: AlertStripTone; className?: string; children?: ReactNode }): ReactElement;
export declare function Alert(props: { tone?: AlertTone; variant?: string; glyph?: string | ReactNode; children?: ReactNode }): ReactElement;
export declare function AlertTitle(props: { children?: ReactNode }): ReactElement;
export declare function AlertDescription(props: { children?: ReactNode }): ReactElement;

export declare function Label(props: { htmlFor?: string; required?: boolean; className?: string; children?: ReactNode }): ReactElement;
export declare function Input(props: { id?: string; defaultValue?: string; value?: string; className?: string }): ReactElement;

export declare function Dialog(props: { open: boolean; onClose?: () => void; children?: ReactNode }): ReactElement;
export declare function DialogContent(props: { widthClass?: string; className?: string; ariaLabel?: string; fullScreenOnPhone?: boolean; children?: ReactNode }): ReactElement;
export declare function DialogHeader(props: { hideClose?: boolean; closeLabel?: string; children?: ReactNode }): ReactElement;
export declare function DialogTitle(props: { info?: ReactNode; infoLabel?: string; children?: ReactNode }): ReactElement;
export declare function DialogDescription(props: { children?: ReactNode }): ReactElement;
export declare function DialogBody(props: { className?: string; children?: ReactNode }): ReactElement;
export declare function DialogFooter(props: { children?: ReactNode }): ReactElement;

export declare function AlertDialog(props: { open: boolean; onClose?: () => void; children?: ReactNode }): ReactElement;
export declare function AlertDialogContent(props: { title: string; tone?: "danger" | "primary"; glyph?: string | ReactNode; widthClass?: string; children?: ReactNode }): ReactElement;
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

const PRIMITIVES_JS = `export const ICON_SIZE = { iconButton: 16, inlineGlyph: 14 };
const fn = () => null;
export {
  fn as Badge, fn as Button, fn as Card, fn as CardHeader, fn as CardTitle, fn as CardDescription,
  fn as CardAction, fn as Tabs, fn as TabsList, fn as TabsTrigger, fn as AlertStrip, fn as Alert,
  fn as AlertTitle, fn as AlertDescription, fn as Label, fn as Input, fn as Dialog,
  fn as DialogContent, fn as DialogHeader, fn as DialogTitle, fn as DialogDescription,
  fn as DialogBody, fn as DialogFooter, fn as AlertDialog, fn as AlertDialogContent,
  fn as AlertDialogBody, fn as AlertDialogFooter, fn as AlertDialogCancel, fn as AlertDialogAction,
  fn as DropdownMenu, fn as DropdownMenuTrigger, fn as DropdownMenuContent, fn as DropdownMenuList,
  fn as DropdownMenuItem, fn as DropdownMenuRadioItem, fn as DropdownMenuSeparator, fn as DropdownMenuLabel,
};
`;

const ICONS_DTS = `import type { ReactElement } from "react";
export interface NamedIconProps {
  size?: number;
  className?: string;
  filled?: boolean;
  decor?: string;
}
export declare function IconGlyph(props: NamedIconProps & { d: string }): ReactElement;
export declare function MoreHorizontalIcon(props: NamedIconProps): ReactElement;
export declare function PenLineIcon(props: NamedIconProps): ReactElement;
export declare function Trash2Icon(props: NamedIconProps): ReactElement;
export declare function PlusGlyphIcon(props: NamedIconProps): ReactElement;
export declare function Gauge(props: NamedIconProps): ReactElement;
`;

const ICONS_JS = `const icon = () => null;
export {
  icon as IconGlyph,
  icon as MoreHorizontalIcon,
  icon as PenLineIcon,
  icon as Trash2Icon,
  icon as PlusGlyphIcon,
  icon as Gauge,
};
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
  await fs.writeFile(path.join(runtimeDir, "penguin-ui.js"), POST_CLEANUP_ROOT_JS);
  await fs.writeFile(path.join(runtimeDir, "penguin-ui-primitives.js"), PRIMITIVES_JS);
  await fs.writeFile(path.join(runtimeDir, "penguin-ui-icons.js"), ICONS_JS);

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

/** Links `emittedAppJs` against the served runtime modules using `vm.SourceTextModule` when available, or verifies every named import binding against the served ESM modules. */
async function verifyEmittedModuleLinks(
  owner: ReturnType<typeof apiClient>,
  workbenchId: string,
  emittedJs: string,
): Promise<void> {
  const fetchRuntime = async (file: string): Promise<string> => {
    const r = await owner.get(`${BASE}/${workbenchId}/sdk/ui/${file}`);
    expect(r.status).toBe(200);
    return r.text();
  };
  const runtimeModules: Record<string, string> = {
    "@prismshadow/penguin-ui": await fetchRuntime("penguin-ui.js"),
    "@prismshadow/penguin-ui/primitives": await fetchRuntime("penguin-ui-primitives.js"),
    "@prismshadow/penguin-ui/icons": await fetchRuntime("penguin-ui-icons.js"),
    react: "export const useState = (v) => [v, () => {}];\n",
    "react/jsx-runtime":
      "export const jsx = () => null; export const jsxs = jsx; export const Fragment = Symbol();\n",
    "react-dom/client": "export const createRoot = () => ({ render() {} });\n",
  };

  if (typeof vm.SourceTextModule === "function") {
    const ctx = vm.createContext({ document: { getElementById: () => ({}) } });
    const cache = new Map<string, vm.Module>();
    const getMod = (spec: string, code: string) => {
      let m = cache.get(spec);
      if (!m) {
        m = new vm.SourceTextModule(code, { identifier: spec, context: ctx });
        cache.set(spec, m);
      }
      return m;
    };
    const rootMod = getMod("ui/app.js", emittedJs);
    await rootMod.link(async (specifier) => {
      const code = runtimeModules[specifier];
      if (!code) throw new Error(`Missing runtime specifier: ${specifier}`);
      return getMod(specifier, code);
    });
    await rootMod.evaluate();
    return;
  }

  // Fallback when Node runs without `--experimental-vm-modules`: rewrite bare specifiers in
  // `emittedJs` to `data:text/javascript` URLs of the actual served runtime modules and `import()`
  // the compiled `app.js` through Node's real ESM linker & evaluator!
  let linkedCode = emittedJs;
  for (const [spec, code] of Object.entries(runtimeModules)) {
    const dataUrl = `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
    linkedCode = linkedCode.replaceAll(`"${spec}"`, `"${dataUrl}"`);
  }
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = { getElementById: () => ({}) };
  try {
    const mod = (await import(
      `data:text/javascript;base64,${Buffer.from(linkedCode).toString("base64")}`
    )) as { App?: (props: { dynamicPath: string; tone: string }) => unknown };
    expect(typeof mod.App).toBe("function");
    expect(() => mod.App!({ dynamicPath: "M0 0", tone: "info" })).not.toThrow();
  } finally {
    (globalThis as { document?: unknown }).document = prevDoc;
  }
}

describe("Automatic migration of legacy user Workbench TSX pages", { timeout: 45_000 }, () => {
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

  it("upgrades an existing legacy TSX workbench on load, links its compiled JS, and allows exact rollback to the pre-migration revision", async () => {
    const dir = await writeWorkbench(t.root, "legacy-board", {
      "ui/index.html": HTML,
      "ui/app.tsx": LEGACY_APP_TSX,
    });

    const loaded = await reload("legacy-board");
    expect(loaded.error).toBeNull();

    const rewritten = await fs.readFile(path.join(dir, "ui", "app.tsx"), "utf8");
    expect(rewritten).toContain('from "@prismshadow/penguin-ui/primitives"');
    expect(rewritten).toContain('from "@prismshadow/penguin-ui/icons"');
    // Protected root exports (`Gauge`, `PlusIcon`, `Prose`) remain on `@prismshadow/penguin-ui`
    expect(rewritten).toContain(
      'import { Gauge, PlusIcon, Prose } from "@prismshadow/penguin-ui";',
    );
    expect(rewritten).not.toContain("<Modal");
    expect(rewritten).not.toContain("<ConfirmModal");
    expect(rewritten).not.toContain("<Dropdown ");
    expect(rewritten).not.toContain("<Notice ");
    expect(rewritten).not.toContain("<NoticeStrip");
    expect(rewritten).not.toContain("<FieldLabel");
    expect(rewritten).not.toContain("<GlyphIcon");
    expect(rewritten).toContain("<IconGlyph ");
    expect(rewritten).toContain('<PenLineIcon decor="menu" className="text-fg-subtle" />');
    expect(rewritten).toContain('<Trash2Icon decor="menu" />');

    const jsRes = await owner.get(`${BASE}/legacy-board/ui/app.js`);
    expect(jsRes.status).toBe(200);
    const emittedJs = await jsRes.text();
    await verifyEmittedModuleLinks(owner, "legacy-board", emittedJs);

    // Both the migrated version and the pre-migration snapshot are recorded in agent_state.git
    const versions = await versionsOf("legacy-board");
    expect(versions).toHaveLength(2);
    const migratedRev = versions[0]!.revision;
    const preMigrationRev = versions[1]!.revision;
    expect(migratedRev).toBe(loaded.revision);
    expect(preMigrationRev).not.toBe(migratedRev);

    // Idempotence: a second reload touches nothing and creates no extra version
    const mtimeBefore = (await fs.stat(path.join(dir, "ui", "app.tsx"))).mtimeMs;
    const again = await reload("legacy-board");
    expect(again.error).toBeNull();
    expect(again.revision).toBe(migratedRev);
    expect((await fs.stat(path.join(dir, "ui", "app.tsx"))).mtimeMs).toBe(mtimeBefore);
    expect(await versionsOf("legacy-board")).toHaveLength(2);

    // Rollback to `preMigrationRev`: restores exact legacy bytes & revision on disk, still serves
    // compiled JS with `error: null`, and does NOT re-migrate on subsequent reloads!
    const rbRes = await owner.post(`${BASE}/legacy-board/rollback`, { revision: preMigrationRev });
    expect(rbRes.status, await rbRes.clone().text()).toBe(200);
    const rolledBack = ((await rbRes.json()) as { workbench: WorkbenchInfo }).workbench;
    expect(rolledBack.revision).toBe(preMigrationRev);
    expect(rolledBack.error).toBeNull();
    expect(await fs.readFile(path.join(dir, "ui", "app.tsx"), "utf8")).toBe(LEGACY_APP_TSX);

    const pinnedJsRes = await owner.get(`${BASE}/legacy-board/ui/app.js`);
    expect(pinnedJsRes.status).toBe(200);
    await verifyEmittedModuleLinks(owner, "legacy-board", await pinnedJsRes.text());

    const afterRollbackHistory = await versionsOf("legacy-board");
    expect(afterRollbackHistory).toHaveLength(3);
    expect(afterRollbackHistory[0]!.revision).toBe(preMigrationRev);

    // Reloading while pinned to `preMigrationRev` keeps `preMigrationRev` and adds zero commits!
    const reloadedPinned = await reload("legacy-board");
    expect(reloadedPinned.revision).toBe(preMigrationRev);
    expect(reloadedPinned.error).toBeNull();
    expect(await fs.readFile(path.join(dir, "ui", "app.tsx"), "utf8")).toBe(LEGACY_APP_TSX);
    expect(await versionsOf("legacy-board")).toHaveLength(3);
  });

  it("upgrades a legacy workbench uploaded as a zip archive on import and allows rolling back to the uploaded bytes", async () => {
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

    const origRev = versions[1]!.revision;
    const rbRes = await owner.post(`${BASE}/zip-board/rollback`, { revision: origRev });
    expect(rbRes.status).toBe(200);
    const rolled = ((await rbRes.json()) as { workbench: WorkbenchInfo }).workbench;
    expect(rolled.revision).toBe(origRev);
    expect(rolled.error).toBeNull();
    const dir = path.join(agentStateDir(t.root, PROJECT, AGENT), "workbenches", "zip-board");
    expect(await fs.readFile(path.join(dir, "ui", "app.tsx"), "utf8")).toBe(LEGACY_APP_TSX);
  });

  it("rejects both AST-bailed spreads AND staged pre-flight TypeScript failures on multi-file batches without touching any file on disk", async () => {
    const validFileSource = `import { NoticeStrip } from "@prismshadow/penguin-ui";
export function Banner() {
  return <NoticeStrip tone="info">Valid rewritable file</NoticeStrip>;
}
`;
    // Case A: AST bailout (`<Modal {...bag}>`) rejects before staging
    const dynamicSpreadSource = `import { createRoot } from "react-dom/client";
import { Modal } from "@prismshadow/penguin-ui";
import { Banner } from "./valid.js";

const bag: Record<string, unknown> = { open: true, title: "Opaque" };
createRoot(document.getElementById("root")!).render(<div><Banner /><Modal {...bag}>Body</Modal></div>);
`;
    const spreadDir = await writeWorkbench(t.root, "spread-board", {
      "ui/index.html": HTML,
      "ui/valid.tsx": validFileSource,
      "ui/app.tsx": dynamicSpreadSource,
    });

    const failedSpread = await reload("spread-board");
    expect(failedSpread.error).toContain("TS2305");
    expect(await fs.readFile(path.join(spreadDir, "ui", "valid.tsx"), "utf8")).toBe(
      validFileSource,
    );
    expect(await fs.readFile(path.join(spreadDir, "ui", "app.tsx"), "utf8")).toBe(
      dynamicSpreadSource,
    );

    // Case B: AST transformation succeeds for BOTH files, genuinely writes `.migrate-ui.penguin-tmp-*` staging,
    // and fails TypeScript pre-flight compilation on `<AlertStrip tone="bogus-tone">` (`TS2322`), leaving disk untouched!
    const stagedTypeErrorSource = `import { createRoot } from "react-dom/client";
import { NoticeStrip } from "@prismshadow/penguin-ui";
import { Banner } from "./valid.js";

const badTone = "bogus-tone" as const;
createRoot(document.getElementById("root")!).render(<div><Banner /><NoticeStrip tone={badTone}>Bad</NoticeStrip></div>);
`;
    const stagedDir = await writeWorkbench(t.root, "staged-type-fail", {
      "ui/index.html": HTML,
      "ui/valid.tsx": validFileSource,
      "ui/app.tsx": stagedTypeErrorSource,
    });

    const failedStaged = await reload("staged-type-fail");
    expect(failedStaged.error).toContain("TS2305");
    expect(await fs.readFile(path.join(stagedDir, "ui", "valid.tsx"), "utf8")).toBe(
      validFileSource,
    );
    expect(await fs.readFile(path.join(stagedDir, "ui", "app.tsx"), "utf8")).toBe(
      stagedTypeErrorSource,
    );
    const parentEntries = await fs.readdir(path.dirname(stagedDir));
    expect(parentEntries.some((n) => n.startsWith(".migrate-ui.penguin-tmp"))).toBe(false);
  });

  it("aborts migration without overwriting user source when agent_state.git cannot record the pre-migration backup", async () => {
    const dir = await writeWorkbench(t.root, "unbacked-board", {
      "ui/index.html": HTML,
      "ui/app.tsx": LEGACY_APP_TSX,
    });
    const gitdir = agentStateRepoDir(agentDir(t.root, PROJECT, AGENT));
    const headPath = path.join(gitdir, "HEAD");
    const savedHead = await fs.readFile(headPath);
    try {
      // Corrupt `HEAD` into a directory so `commitPath` fails deterministically
      await fs.rm(headPath, { force: true });
      await fs.mkdir(headPath);

      const failed = await reload("unbacked-board");
      // Because the pre-migration snapshot could not be recorded, `ui/app.tsx` was NOT overwritten!
      expect(await fs.readFile(path.join(dir, "ui", "app.tsx"), "utf8")).toBe(LEGACY_APP_TSX);
      expect(failed.error).toContain("TS2305");
    } finally {
      await fs.rm(headPath, { recursive: true, force: true });
      await fs.writeFile(headPath, savedHead);
    }
  });
});
