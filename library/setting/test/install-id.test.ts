/**
 * Install identity of a data root (`<root>/install-id`) and the public route that serves it —
 * the file and the route group this package owns, standalone over a temp root.
 *
 * What the web app depends on and this pins: the id survives a restart on the same root
 * (nothing gets swept on an ordinary restart), differs on a fresh root, and comes back new
 * after the root is deleted — which is the reported bug's trigger. Plus the failure modes
 * that must NOT read as "new root": a read error that is not ENOENT, and a root the id
 * cannot be written to.
 *
 * The route's placement in the platform (mounted beside the pushed web bundle, above the auth
 * gate) is the assembled server's; that case stays with the server suite
 * (packages/server/test/install-id.test.ts).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import { ensureInstallId, installIdPath, readInstallId } from "../src/install-id.js";
import { installRoutes } from "../src/install-routes.js";
import { makeTempRoot, removeTempRoot } from "./helpers.js";

/** The public route over a root, as the platform mounts it (no session gate above it here). */
function mount(root: string) {
  const app = new Hono();
  app.onError(handleError);
  app.route("/api/install", installRoutes({ config: { root } }));
  return app;
}

const installIdOf = async (app: ReturnType<typeof mount>): Promise<string | null> =>
  ((await (await app.request("/api/install")).json()) as { installId: string | null }).installId;

describe("install id (file)", () => {
  const roots: string[] = [];
  const tempRoot = async (): Promise<string> => {
    const root = await makeTempRoot();
    roots.push(root);
    return root;
  };
  afterEach(async () => {
    for (const root of roots.splice(0)) await removeTempRoot(root);
  });

  it("mints once and returns the same id on every later call (a restart sweeps nothing)", async () => {
    const root = await tempRoot();
    const first = ensureInstallId(root);
    expect(first).not.toBeNull();
    expect(ensureInstallId(root)).toBe(first);
    expect(readInstallId(root)).toBe(first);
  });

  it("two roots never share an id", async () => {
    expect(ensureInstallId(await tempRoot())).not.toBe(ensureInstallId(await tempRoot()));
  });

  it("deleting the root mints a new id — the wipe the browser has to notice", async () => {
    const root = await tempRoot();
    const before = ensureInstallId(root);
    fs.rmSync(root, { recursive: true, force: true });

    const after = ensureInstallId(root);
    expect(after).not.toBeNull();
    expect(after).not.toBe(before);
  });

  it("creates the root directory when it does not exist yet", async () => {
    const parent = await tempRoot();
    const root = path.join(parent, "not", "created", "yet");
    expect(ensureInstallId(root)).not.toBeNull();
    expect(fs.existsSync(installIdPath(root))).toBe(true);
  });

  it("a junk id file is replaced rather than left unusable", async () => {
    const root = await tempRoot();
    const original = ensureInstallId(root);
    fs.writeFileSync(installIdPath(root), "  \n");

    const replaced = ensureInstallId(root);
    expect(replaced).not.toBeNull();
    expect(replaced).not.toBe(original);
    expect(readInstallId(root)).toBe(replaced);
  });

  it("reads only the first line, trimmed (a hand-written id is honoured as-is)", async () => {
    const root = await tempRoot();
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(installIdPath(root), "hand-written-id\ntrailing junk\n");
    expect(ensureInstallId(root)).toBe("hand-written-id");
  });

  it("a read failure that is not ENOENT is unknown, never a new root", async () => {
    const root = await tempRoot();
    // A directory where the file should be: readFileSync fails with EISDIR/EPERM, which is
    // not ENOENT. Minting here would report a new identity for a root nobody touched.
    fs.mkdirSync(installIdPath(root), { recursive: true });
    expect(ensureInstallId(root)).toBeNull();
  });

  it("a root that cannot be written is unknown, not a new id on every boot", async () => {
    const parent = await tempRoot();
    const file = path.join(parent, "a-file");
    fs.writeFileSync(file, "not a directory");
    // mkdir under a regular file fails (ENOTDIR), so the mint cannot be persisted.
    expect(ensureInstallId(path.join(file, "root"))).toBeNull();
  });

  it("readInstallId never mints", async () => {
    const root = path.join(os.tmpdir(), `penguin-install-id-absent-${process.pid}`);
    expect(readInstallId(root)).toBeNull();
    expect(fs.existsSync(installIdPath(root))).toBe(false);
  });
});

describe("GET /api/install", () => {
  const roots: string[] = [];
  afterEach(async () => {
    for (const root of roots.splice(0)) await removeTempRoot(root);
  });

  it("reads the id at <root>/install-id per request and reports it", async () => {
    const root = await makeTempRoot();
    roots.push(root);
    const app = mount(root);

    // The first request mints and reports the id the file now carries.
    const minted = await app.request("/api/install");
    expect(minted.status).toBe(200);
    const first = ((await minted.json()) as { installId: string | null }).installId;
    expect(first).not.toBeNull();
    expect(readInstallId(root)).toBe(first);

    // Every request reads the file again, so a hand-written id is honoured as-is.
    fs.writeFileSync(installIdPath(root), "hand-written-id\n");
    const res = await app.request("/api/install");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { installId: string | null }).installId).toBe("hand-written-id");
  });

  it("hands overlapping callers on a fresh root the same id", async () => {
    const root = await makeTempRoot();
    roots.push(root);
    const app = mount(root);
    // Both requests are in flight before either resolves. A second, different id here would
    // sweep the browser's UI state on a page load that changed nothing. Two SERVER PROCESSES
    // cannot reach this: the root is locked (lock.ts) before either would mint.
    fs.rmSync(installIdPath(root), { force: true });

    const [first, second] = await Promise.all([
      app.request("/api/install"),
      app.request("/api/install"),
    ]);
    const idA = ((await first.json()) as { installId: string | null }).installId;
    const idB = ((await second.json()) as { installId: string | null }).installId;

    expect(idA).not.toBeNull();
    expect(idB).toBe(idA);
    expect(readInstallId(root)).toBe(idA);
  });

  it("follows the file: a root deleted under a running server reports a new id", async () => {
    const root = await makeTempRoot();
    roots.push(root);
    const app = mount(root);
    const before = readInstallId(root);
    fs.rmSync(installIdPath(root), { force: true });

    expect(await installIdOf(app)).not.toBe(before);
  });
});
