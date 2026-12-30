/**
 * The types a workbench is written against come from the harness that is running it.
 *
 * One machine can run several harnesses — a release, a checkout, a platform someone pushed
 * with interfaces of their own — and none of them is a version on npm. So a workbench does
 * not install its types: the first load writes them into `<workbench>/.harness/`, rendered
 * from THIS platform's interface table —
 *
 *   plugin.d.ts   what `@prismshadow/penguin-server/plugin` resolves to for this workbench
 *                 (./compile.ts): `WorkbenchHost`, `WorkbenchMain` and what they reach, plus
 *                 the shape of the default export
 *   ifaces.json   the slice of the table those declarations were rendered from — the
 *                 workbench's side of the interface comparison (the library iface-check module)
 *   harness.json  which table wrote them, and when
 *
 * and then leaves them alone. (`README.md` beside them is not part of that record: it is this
 * harness describing its own contract, rewritten whenever it differs — see {@link README}. Nor
 * is `ui/`, the page runtime's declarations, which follow the server: ./ui-runtime.ts.) They
 * are the record of what the workbench was written against:
 * a later generation of the platform, or another harness on the same machine, is compared
 * WITH them rather than overwriting them, which is what lets a removed host method be named
 * before the first call instead of failing at it. Deleting the directory is how a workbench
 * is moved onto the harness that runs it now. A dot-directory: no part of the revision or
 * the recorded versions, nothing the watcher reacts to, nothing `npm install` prunes.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { IfaceDecl, IfaceTable, Json, TypeTable } from "@prismshadow/penguin-core/kernel";
import {
  checkIfaces,
  IfaceRenderError,
  renderDts,
  type IfaceCheckResult,
  type IfaceQuestion,
} from "@prismshadow/penguin-library-http/iface-check";
import type { TypeScript } from "@prismshadow/penguin-library-http/typescript";
import type { WorkbenchPlatformTable } from "./ports.js";
import { digest } from "./source-host.js";
import { IDLE_RELEASE_MS } from "./subscribe.js";

export const HARNESS_DIR = ".harness";
const TYPES_FILE = "plugin.d.ts";
const TABLE_FILE = "ifaces.json";
const META_FILE = "harness.json";
const MAX_VERIFIED_CACHE = 256;
const SLOT_CODE_ROOT = "\0slot";

export type HashedIfaceTable = IfaceTable & { readonly hash: string };

/**
 * SHA-256 digests of `(ts.version, sliceHash, renderedDts, questions)` tuples verified by
 * `checkIfaces` in this process. Populated only after TypeScript accepts the rendered pair.
 */
const verifiedIfaceChecks = new Set<string>();

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const sortKeys = <T>(record: Readonly<Record<string, T>>): Record<string, T> =>
  Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key) => [key, record[key]!]),
  );

/** Collects single-key `{ "$ref": "<key>" }` types (matching kernel `inlineRefs`). */
function collectSlotTypes(
  value: Json,
  allTypes: TypeTable,
  outTypes: TypeTable,
  seen: Set<string>,
): void {
  if (Array.isArray(value)) {
    for (const item of value) collectSlotTypes(item, allTypes, outTypes, seen);
    return;
  }
  if (!isRecord(value)) return;
  const keys = Object.keys(value);
  if (keys.length === 1 && keys[0] === "$ref" && typeof value.$ref === "string") {
    const ref = value.$ref;
    if (!seen.has(ref)) {
      seen.add(ref);
      if (!Object.hasOwn(allTypes, ref)) {
        throw new IfaceRenderError(`type '${ref}' is referenced by a slot but not in the table`);
      }
      const def = allTypes[ref]!;
      outTypes[ref] = def;
      collectSlotTypes(def, allTypes, outTypes, seen);
    }
    return;
  }
  for (const child of Object.values(value)) {
    collectSlotTypes(child as Json, allTypes, outTypes, seen);
  }
}

/**
 * Extracts the closed `iface` and `$ref` slice reachable from `ifaces` and `slots` by reusing
 * `renderDts` (plus slot `$ref` and `slot.code` dependencies on every retained full interface),
 * tagged with a slice-scoped SHA-256 `hash` so unrelated platform edits do not invalidate
 * workbench `.harness/` caches.
 */
function sliceWorkbenchTable(
  raw: IfaceTable,
  ifaces: readonly string[],
  slots: Readonly<Record<string, readonly string[]>> = {},
): HashedIfaceTable {
  const { slice } = renderDts(raw, ifaces);
  const outIfaces: Record<string, IfaceDecl> = { ...slice.ifaces };
  const outTypes: TypeTable = { ...slice.types };
  const seenSlotTypes = new Set<string>();

  const collectCode = (code: IfaceDecl["methods"][string]["params"][number]): void => {
    let root = SLOT_CODE_ROOT;
    while (Object.hasOwn(raw.ifaces, root)) root += "\0";
    const codeSlice = renderDts(
      {
        ifaces: {
          ...raw.ifaces,
          [root]: {
            name: "SlotCode",
            methods: { code: { params: [code], returns: { void: true } } },
            slots: {},
          },
        },
        types: raw.types,
      },
      [root],
    ).slice;
    delete codeSlice.ifaces[root];
    Object.assign(outIfaces, codeSlice.ifaces);
    Object.assign(outTypes, codeSlice.types);
  };

  const collectSlot = (slot: IfaceDecl["slots"][string]) => {
    collectSlotTypes(slot.data, raw.types, outTypes, seenSlotTypes);
    if (slot.code !== undefined) collectCode(slot.code);
  };

  const slotOnly: Array<[string, IfaceDecl]> = [];
  for (const [hostKey, slotNames] of Object.entries(slots)) {
    const decl = Object.hasOwn(raw.ifaces, hostKey) ? raw.ifaces[hostKey] : undefined;
    if (!decl || !isRecord(decl.slots)) {
      throw new Error(`${hostKey} is not in ifaces.json (regenerate it)`);
    }
    const picked: IfaceDecl["slots"] = {};
    for (const name of slotNames) {
      const slot = Object.hasOwn(decl.slots, name) ? decl.slots[name] : undefined;
      if (!slot) {
        throw new Error(`${hostKey} declares no slot '${name}' (regenerate ifaces.json)`);
      }
      collectSlot(slot);
      picked[name] = slot;
    }
    slotOnly.push([hostKey, { name: decl.name, methods: {}, slots: picked }]);
  }

  const scannedFull = new Set<string>();
  for (
    let pending = Object.keys(outIfaces);
    pending.length > 0;
    pending = Object.keys(outIfaces).filter((key) => !scannedFull.has(key))
  ) {
    for (const key of pending) {
      scannedFull.add(key);
      const decl = outIfaces[key]!;
      if (!isRecord(decl.slots)) continue;
      for (const slot of Object.values(decl.slots)) {
        collectSlot(slot);
      }
    }
  }

  for (const [hostKey, projected] of slotOnly) {
    if (!Object.hasOwn(outIfaces, hostKey)) outIfaces[hostKey] = projected;
  }

  const body = { ifaces: sortKeys(outIfaces), types: sortKeys(outTypes) };
  const hash = createHash("sha256").update(JSON.stringify(body)).digest("hex");
  return { hash, ...body };
}

/**
 * Lazily slices `raw` to `roots` and `slots`, expanding on demand for `extraIfaces` and falling
 * back to the unhashed full table when `renderDts` hits an unrenderable expression.
 */
export function createWorkbenchPlatformTable(
  raw: IfaceTable,
  roots: readonly string[],
  slots: Readonly<Record<string, readonly string[]>> = {},
): WorkbenchPlatformTable {
  if (!isRecord(raw) || !isRecord(raw.ifaces) || !isRecord(raw.types)) {
    throw new Error("Server ifaces.json is missing required ifaces or types tables");
  }
  const rootSet = new Set(roots);
  const fallback = (): IfaceTable => ({ ifaces: raw.ifaces, types: raw.types });
  const slice = (ifaces: readonly string[]): HashedIfaceTable | null => {
    try {
      return sliceWorkbenchTable(raw, ifaces, slots);
    } catch (err) {
      if (err instanceof IfaceRenderError) return null;
      throw err;
    }
  };
  let cached: HashedIfaceTable | null = null;
  return {
    table(extraIfaces?: readonly string[]): IfaceTable {
      const base = (cached ??= slice(roots));
      if (base === null) return fallback();
      if (!extraIfaces || extraIfaces.every((key) => rootSet.has(key))) return base;
      const present = [
        ...new Set(
          extraIfaces.filter((key) => !rootSet.has(key) && Object.hasOwn(raw.ifaces, key)),
        ),
      ];
      if (present.length === 0) return base;
      return slice([...roots, ...present]) ?? fallback();
    },
  };
}

/**
 * The default export's shape, in terms of the two rendered interfaces. The root module's
 * manifest requires the host under the alias `host` and provides the handler under `main`.
 */
const PACKAGE_TYPES = `
export type WorkbenchRequest = Parameters<WorkbenchMain["handle"]>[0];
export type WorkbenchResponse = Awaited<ReturnType<WorkbenchMain["handle"]>>;
export interface WorkbenchModuleCtx<Use> {
  use: Use;
  /** This workbench's page id (\`page-YYYY-MM-DD-<14-char Base58>\`), which its Sessions record as their \`source\`. */
  readonly pageId: string;
  /** Runs when the tree is disposed (a reload, a removal, the platform going away). */
  effect(dispose: () => void): void;
}
export interface WorkbenchRootModule {
  create(ctx: WorkbenchModuleCtx<{ host: WorkbenchHost }>): {
    api: { main: WorkbenchMain } & Record<string, unknown>;
  };
}
/** Any other module of the package: what it uses is whatever its own manifest requires. */
export interface WorkbenchModule {
  create(ctx: WorkbenchModuleCtx<Record<string, unknown>>): { api?: Record<string, unknown> };
}
/** The default export of index.ts: \`export default { … } satisfies WorkbenchPackage\`. */
export interface WorkbenchPackage {
  modules: { Workbench: WorkbenchRootModule; [name: string]: WorkbenchRootModule | WorkbenchModule };
}
`;

/**
 * The contract in the words of the harness that enforces it. The Agent writing a workbench may
 * carry an old copy of the SDK skill, or none — installed skills are copies, and a platform
 * can be pushed without them — but it always has this folder. What it most often gets wrong
 * without being told is the last step: a page under `ui/` is only a file until the manifest
 * contributes a tab for it, and a workbench with no tab loads clean and shows nothing.
 */
const README = `# This workbench, as the harness running it sees it

Written by the harness; edits here are overwritten. \`plugin.d.ts\` and \`ifaces.json\` in this
folder are the types this workbench was written against — delete \`.harness/\` to take the
running harness's types afresh.

## Files

- \`package.json\` — \`"type": "module"\`, and the manifest under \`penguin.modules\`: a module named
  \`Workbench\` that requires \`host\` (\`penguin#WorkbenchHost\`, from \`Host\`),
  provides \`main\` (\`penguin#WorkbenchMain\`) and contributes its tabs.
- \`index.ts\` — TypeScript, never JavaScript. \`export default { modules: { Workbench: { create(ctx) {
  … } } } } satisfies WorkbenchPackage\`, types imported from \`@prismshadow/penguin-server/plugin\`
  (it resolves to \`.harness/plugin.d.ts\`; nothing to install).
- \`ui/\` — pages and their assets. A page calls the workbench's handler at \`../api/<path>\`.

The handler speaks JSON by default. A request body of another content type arrives as
\`req.bytes\`; a response that names a \`content-type\` in \`headers\` is sent as written (\`body\` a
string, or \`bytes\`, or \`stream\` — an \`async function*\` whose chunks go out as they are yielded:
server-sent events, a relayed streaming answer). A page runs in the user's browser, which may be on another machine: to
show a program running on THIS machine, fetch \`http://127.0.0.1:<port>\` from the handler and
return the answer — never from the page. When branches of \`handle\` answer with different
headers, declare its return type (\`Promise<WorkbenchResponse>\`) so they are not inferred apart.

## A page shows only if a tab is contributed for it

\`\`\`json
"contributes": {
  "WebModule.sessionTabs": [
    { "id": "board.main", "key": "main", "title": "Board", "titleZh": "看板",
      "renderer": { "iframe": { "src": "ui/index.html" } } }
  ]
}
// icon (optional): { "kind": "svg", "data": "<svg ..." } or { "kind": "png", "data": "<base64>" } —
// the FIRST tab that names one is this workbench's app icon (what installing carries); the
// tab strip itself draws no icon.
// shortName (optional): the launcher label when the tab installs as its own app
// (/app/…/<key>, its own manifest); absent or blank it means the title.
\`\`\`

One entry per tab, beside the chat of this Agent; \`key\` is unique in the workbench; \`src\` is a
file under \`ui/\`. The renderer is always \`iframe\`: a tab naming any other fails the load.
\`"contributes": {}\` is a server-only workbench with no UI — also how a UI is taken away again.

## Pages in TSX

A page may be TSX: \`ui/app.tsx\`, loaded by the HTML as \`<script type="module" src="app.js">\`.
When \`ui/\` holds a \`.tsx\`, every load type-checks each \`.ts\`/\`.tsx\` under it and serves the
\`.js\` it compiled to. A page imports \`react\`, \`react-dom/client\`,
\`@prismshadow/penguin-kit\` (the components the app itself is made of), \`lucide-react\` (icons),
\`recharts\` (inside the kit's charts) and files under \`ui/\` (\`./x.js\`), nothing else; this server
provides them, nothing to install. The props of every component are in
\`.harness/ui/node_modules/@prismshadow/penguin-kit/index.d.ts\`, once a page imports it.
\`createRoot(element).render(<App />)\` is the whole setup: theme, language (\`<html lang>\`),
tooltips and \`toast()\` are there. Lay your own markup out with Tailwind classes, which are compiled
from your files with the kit's tokens (\`grid gap-4 md:grid-cols-2 text-muted-foreground\`); write
each class out whole. A page that already imports \`@prismshadow/penguin-ui\` keeps working, with
the \`--ui-*\` variables for its own CSS. A stylesheet is linked from the HTML, never
imported from code. Keep no \`ui/x.js\` beside a \`ui/x.tsx\`. The page SDK stays outside the
check: \`const sdk = "../sdk/workbench.js"; await import(sdk)\`.

## Background work

\`host.run\` starts a turn; it does not wait for completion. \`host.sessionResult(id)\` is a
snapshot: \`running\`, \`completed\` with the final \`text\`, or \`failed\` with an \`error\`.
Persist the Session id with \`host.setState\`, then poll from GET requests until terminal. Do not
mark a running snapshot failed because its text is empty. Store small reports in host state;
keep uploaded files in \`dataDir\` (below), never among the source. Never edit state.json by hand.

## Choosing a model

\`host.createSession({ model: { provider, modelId } })\` opens the Session on that model of the
Project's catalog instead of its default. To let the user choose it, a page calls the page SDK's
\`chooseChatModel(current?)\`: the app shows its own model picker and the call resolves
\`{ provider, modelId, label, mark? }\`, or null when the user closes it. \`getChatModel(current?)\`
names a model, the Project default when none is given. Hand \`mark\` to \`ModelSelect\`, which draws
the model as the app does. Both reject with \`WorkbenchHostUnavailable\` when
the page is not shown in the app. From a visible workbench on the local server,
\`openModelSettings()\` opens the host's Models page for the workbench's Project. Users enter keys there.

## Your folders

\`host.dataPaths(level?)\` returns \`{ dataDir, cacheDir, stateDir }\`: three folders outside this
source folder, made by the time it returns. Read and write them with Node's own modules —
\`import { readFile, writeFile, rename } from "node:fs/promises"\`, \`import path from "node:path"\`,
\`import net from "node:net"\` are typed here, nothing to install — and serve what the page needs
from your own routes. A write there reloads nothing and enters no version.

- \`dataDir\`: files kept for good. \`cacheDir\`: files that can be made again, never exported.
  \`stateDir\`: runtime-only files — Unix sockets, pipes, locks — never exported and kept across
  restarts: unlink a stale socket before listening.
- A Unix socket path holds at most 103 bytes, so listen on \`host.socketPath("dev.sock", level?)\`,
  which throws naming the limit when the path would be longer, and on Windows answers a named pipe
  (\`\\\\.\\pipe\\…\`), which is no file on disk.

The level says who shares them:

- \`"agent"\` (the default): this Agent's copy of the app. The Agent edits these files with its own
  file tools, even in a sandbox: name a file's path (\`path.join(dataDir, …)\`) in the run's text.
  The Agent export carries \`dataDir\` with the workbench's data; removing the workbench removes all
  three. Documents the user edits and asks the Agent to change go here, and nothing private ever
  goes anywhere else.
- \`"server"\`: every copy of this app on this server, across its Projects and Agents — a model's
  weights, a tool's binaries. \`"machine"\`: every PenguinHarness on this computer for this OS user —
  a small local server one computer runs once. Never exported, never removed with a workbench.
  Only an app installed from a plugin has them (a workbench made in place throws), and only your
  handler writes them: the Agent's sandboxed commands may read but not write, so download and
  start what lives there from the handler (\`fetch\`, or a child process it spawns). Put nothing
  there that one Project must not see from another.

The Agent may write the agent-level folders too, so never follow a link out of them: \`lstat\` a
path the Agent could have written before reading or writing through it. Write a file whole (a
temporary name beside it, then \`rename\`). Never put code in them. To notice the Agent's writes,
\`stat\` the file on a timer while a page is connected and compare \`mtimeMs\` and \`size\`. A
\`plugin.d.ts\` here without \`socketPath\` predates these members; delete \`.harness/\` to take them.

## A Session that only talks

\`host.createSession()\` opens a Session in which every tool call runs (\`allow-all\`): right for a
workbench that asks its Agent to do work. A workbench whose Session only talks — a character, a
game host, anything that hands the model the person's words or a text the person imported —
opens it with \`host.createSession({ approvalMode: "deny-all" })\`: every tool call in that
Session is denied, the model reads the usual denial line and answers in text, and nobody is
asked. Say in the prompt as well that the Session has no tools, so the model does not try. No
other mode is accepted. A \`plugin.d.ts\` here without \`approvalMode\` predates it; delete
\`.harness/\` to take it.

## Following a Session live

\`host.subscribe(sessionId, listener)\` hands \`listener\` every record the Session publishes from
now on: the AMSP records \`GET /api/sessions/<id>/amsp\` streams, partial deltas and a subagent's
records (\`origin\` set) included. Nothing is replayed, so subscribe before \`host.run\`. A record
(\`WorkbenchRecord\`) is \`{ timestamp, type, payload, origin? }\`, and \`payload.type\` names it:
\`task_begin\`, \`partial_text\`, \`tool_call\`, \`task_end\`, … A \`task_end\` without \`origin\` ends a
task of the Session itself. The Session reads idle only after it, and until then
\`host.sessionResult\` answers \`running\`: once \`host.sessionStatus(id)\` reads \`idle\`, take the
answer and call the function \`subscribe\` returned (a second call does nothing). Listeners run
after the record is published, in order; one that throws is logged and keeps its subscription.

Reloading or removing this workbench ends all of its subscriptions, so \`create()\` subscribes
again to the Sessions its state says are still running. A subscription whose Session stays idle
with nothing published for ${IDLE_RELEASE_MS / 60_000} minutes ends by itself, and a server restart ends them all,
so keep polling from GET requests as above. A \`plugin.d.ts\` here without \`subscribe\` predates
it; delete \`.harness/\` to take it.

## Did it load

Every save reloads the workbench. \`.build/status.json\` says what came of it: \`ok\`, the compiler's
\`error\` when it did not load (the previous version keeps serving), the \`tabs\` now showing, and
\`hints\` — things that loaded but are probably not what you meant, each with the edit that
settles it. Read it after every edit before telling anyone the work is done.
For pages made of \`@prismshadow/penguin-kit\` it also has \`pageHints\`: what they make by hand
although the kit has the part, each line with the part to use instead. They are found a moment
after the load, \`null\` until then, and the page runs whatever they say. Only an empty list says
that nothing was found.
`;

/** Keeps `.harness/README.md` at this harness's text; best effort, it is documentation. */
function writeReadme(target: string): void {
  try {
    const file = path.join(target, "README.md");
    if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === README) return;
    fs.writeFileSync(`${file}.tmp`, README);
    fs.renameSync(`${file}.tmp`, file);
  } catch {
    // The folder may have just been removed.
  }
}

export function harnessTypesFile(dir: string): string {
  return path.join(dir, HARNESS_DIR, TYPES_FILE);
}

/** The two files of {@link harnessIdentity} as this harness writes them. */
function harnessFiles(
  platform: IfaceTable,
  keys: readonly string[],
): [types: string, table: string] {
  const { text, slice } = renderDts(platform, keys);
  return [`${text}\n${PACKAGE_TYPES}`, `${JSON.stringify(slice, null, 1)}\n`];
}

/** {@link harnessIdentity} of a workbench that takes its types from this harness. */
export function ownHarnessIdentity(platform: IfaceTable, keys: readonly string[]): string {
  return harnessFiles(platform, keys).map(digest).join(":");
}

/** Writes this harness's types into the workbench folder, unless it already holds some. */
export function installHarnessTypes(
  dir: string,
  platform: IfaceTable & { hash?: string },
  keys: readonly string[],
  now: Date,
): void {
  const target = path.join(dir, HARNESS_DIR);
  if (fs.existsSync(target)) {
    writeReadme(target);
    return;
  }
  const [types, table] = harnessFiles(platform, keys);
  // Built aside and moved into place: a half-written directory must never read as installed.
  const staging = `${target}.${process.pid}.tmp`;
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  fs.writeFileSync(path.join(staging, TYPES_FILE), types);
  fs.writeFileSync(path.join(staging, TABLE_FILE), table);
  fs.writeFileSync(
    path.join(staging, META_FILE),
    `${JSON.stringify({ ifaces: platform.hash ?? null, installedAt: now.toISOString() }, null, 1)}\n`,
  );
  fs.renameSync(staging, target);
  writeReadme(target);
}

/** The types and the table a workbench was written against, as a text that differs when they do; null without them. */
export function harnessIdentity(dir: string): string | null {
  try {
    return [TYPES_FILE, TABLE_FILE]
      .map((name) => digest(fs.readFileSync(path.join(dir, HARNESS_DIR, name))))
      .join(":");
  } catch {
    return null;
  }
}

function readHarnessHash(dir: string): string | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, HARNESS_DIR, META_FILE), "utf8")) as {
      ifaces?: unknown;
    };
    return typeof parsed.ifaces === "string" ? parsed.ifaces : null;
  } catch {
    return null;
  }
}

function verifiedCacheKey(
  tsVersion: string,
  dir: string,
  platform: IfaceTable & { hash?: string },
  written: IfaceTable,
  normalizedWritten: IfaceTable,
  allowedKeys: readonly string[],
  questions: readonly IfaceQuestion[],
): string | null {
  if (
    written !== normalizedWritten ||
    questions.length === 0 ||
    typeof platform.hash !== "string" ||
    !isRecord(written.ifaces) ||
    !isRecord(written.types) ||
    readHarnessHash(dir) !== platform.hash
  ) {
    return null;
  }
  const allowed = new Set(allowedKeys);
  if (!questions.every((q) => allowed.has(q.key))) return null;
  const keys = [...new Set(questions.map((q) => q.key))];
  try {
    const ours = renderDts(platform, keys);
    const theirs = renderDts(written, keys);
    if (
      ours.text !== theirs.text ||
      !keys.every((k) => ours.names.get(k) === theirs.names.get(k))
    ) {
      return null;
    }
    const signature = questions.map((q) => [q.direction, q.key]);
    return createHash("sha256")
      .update(JSON.stringify([tsVersion, platform.hash, ours.text, signature]))
      .digest("hex");
  } catch {
    return null;
  }
}

/**
 * Runs `checkIfaces`, short-circuiting `ts.createProgram` once the exact rendered declaration
 * pair and question signature have been verified clean by `ts` in this process.
 */
export function checkWorkbenchIfaces(
  ts: TypeScript,
  dir: string,
  platform: IfaceTable & { hash?: string },
  written: IfaceTable,
  normalizedWritten: IfaceTable,
  allowedKeys: readonly string[],
  questions: readonly IfaceQuestion[],
): IfaceCheckResult {
  const key = verifiedCacheKey(
    ts.version,
    dir,
    platform,
    written,
    normalizedWritten,
    allowedKeys,
    questions,
  );
  if (key !== null && verifiedIfaceChecks.has(key)) {
    return { problems: [], uncompared: [] };
  }
  const fit = checkIfaces(ts, platform, normalizedWritten, questions);
  if (key !== null && fit.problems.length === 0 && fit.uncompared.length === 0) {
    if (verifiedIfaceChecks.size >= MAX_VERIFIED_CACHE) verifiedIfaceChecks.clear();
    verifiedIfaceChecks.add(key);
  }
  return fit;
}

/** The table the workbench was written against, or why it cannot be read. */
export function readHarnessTable(dir: string): IfaceTable | string {
  const file = path.join(dir, HARNESS_DIR, TABLE_FILE);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<IfaceTable>;
    if (!isRecord(parsed.ifaces)) throw new Error("no ifaces");
    if (parsed.types !== undefined && !isRecord(parsed.types)) throw new Error("bad types");
    return { ifaces: parsed.ifaces, types: parsed.types ?? {} };
  } catch (err) {
    return `${HARNESS_DIR}/${TABLE_FILE} cannot be read (${err instanceof Error ? err.message : String(err)}) — delete ${HARNESS_DIR}/ to take this harness's types afresh`;
  }
}
