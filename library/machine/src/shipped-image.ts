/**
 * A release's install image: the harness its build shipped beside its program, laid down as
 * an hmr store under this server's data root.
 *
 * Every command this side runs on a machine goes through the CLI in that machine's hmr store
 * (commands.ts's remotePenguin), so an install has to leave one there. A server that was
 * hot-pushed replicates its own pushed state; a source checkout builds an image with the hot
 * push's packer (checkout-image.ts). A release nothing was pushed to has no state of its
 * own, so its build ships one: the body that packer writes (`scripts/deploy.mjs --out`),
 * compiled from the release's sources, as `dist/install-image.gz` beside the program's entry —
 * in a tarball's `lib/`, and in the desktop app's `app/` (install-server.ts's shippedImage).
 *
 * It ships as that body, not as a store: one opaque file, which nothing that inspects an
 * app bundle (signing, notarization) reads as code, and which is the shape a checkout's
 * image is laid down from too. It is laid down with the same writer (hmr/pushed-build.ts's
 * writePushedBuild), so the store a machine receives is the store a push would have left.
 *
 * Laid down when the first machine needs it, and not at a start: it takes about 110 MB, and most
 * people use one computer. What it is called is known before that (install-server.ts's
 * shippedVersion). Laid down once per body, under `<root>/machines/release-image/<id>/hmr`, the
 * id naming the body's own bytes. Nothing on disk points at an image: the directory is found from the body
 * the running program ships, so after an upgrade the new body names a new directory and the
 * old one is never read again — it is removed when the new one is laid down, and at a start that
 * lays none ({@link ShippedImage.dropOlder}).
 */
import { systemClock, type Clock } from "@prismshadow/penguin-library-sys";
import { layCarriedStore } from "./carried-store.js";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import type { MachineBuildWriter, MachinePushedBuild } from "./ports.js";
import { planOver, shippedVersion } from "./install-server.js";
import type { PushPlan } from "./install-server.js";

/** An image directory's name: 16 hex digits of the shipped body. */
const IMAGE_ID = /^[0-9a-f]{16}$/;

export class ShippedImage {
  /** The shipped body's id, read once: the program on disk does not change under a process. */
  #id: string | null | undefined;
  /** The version the body names, read once at the first ask: what runs, also when an update has
   * put another program in its place since. */
  #named: string | null | undefined;
  #laying: Promise<{ ok: true; plan: PushPlan } | { ok: false; detail: string }> | null = null;

  constructor(
    /** `<root>/machines/release-image`. */
    private readonly dir: string,
    /** The release the image stands on: the program's own version. */
    private readonly baseVersion: string,
    /** The shipped body: `<program>/dist/install-image.gz`. */
    private readonly body: string,
    private readonly clock: Clock = systemClock,
    /** The server's own store writer (hmr/pushed-build.ts); null where none runs, and a body then fails to lay. */
    private readonly writeBuild: MachineBuildWriter | null = null,
  ) {}

  /** The image an install uses, once laid down; null before that, and when the body is unreadable. */
  plan(): PushPlan | null {
    const id = this.#bodyId();
    if (id === null) return null;
    const plan = planOver(this.baseVersion, path.join(this.dir, id, "hmr"));
    return plan.harness === null ? null : plan;
  }

  /** The version an install would leave, laid down or not; null when the body doesn't say it unread. */
  version(): string | null {
    if (this.#named === undefined) this.#named = shippedVersion(this.baseVersion, this.body);
    return this.#named ?? this.plan()?.version ?? null;
  }

  /**
   * Removes the images of older releases, and what a lay-down left that died with its process.
   * Nothing reads either: an image is found by the running program's own body. Never throws.
   */
  async dropOlder(): Promise<void> {
    const names = await fsp.readdir(this.dir).catch(() => [] as string[]);
    const found = names.filter((name) => IMAGE_ID.test(name) || name.startsWith(".staging-"));
    // The body is read for its id only when there is something to compare it with.
    if (found.length === 0) return;
    const id = this.#bodyId();
    if (id === null) return;
    for (const name of found) {
      // Its own, and the one it may be laying down now.
      if (name === id || name === `.staging-${process.pid}-${id}`) continue;
      await fsp.rm(path.join(this.dir, name), { recursive: true, force: true }).catch(() => {});
    }
  }

  /** Lays the image down unless it is already, or joins the lay-down in flight. Never throws. */
  ready(): Promise<{ ok: true; plan: PushPlan } | { ok: false; detail: string }> {
    const plan = this.plan();
    if (plan !== null) return Promise.resolve({ ok: true, plan });
    this.#laying ??= this.#layDown().finally(() => {
      this.#laying = null;
    });
    return this.#laying;
  }

  #bodyId(): string | null {
    if (this.#id === undefined) {
      try {
        const hash = crypto
          .createHash("sha256")
          .update(
            fs.readFileSync(
              fs.statSync(this.body).isDirectory()
                ? path.join(this.body, "harness.json")
                : this.body,
            ),
          );
        this.#id = hash.digest("hex").slice(0, 16);
      } catch {
        this.#id = null;
      }
    }
    return this.#id;
  }

  async #layDown(): Promise<{ ok: true; plan: PushPlan } | { ok: false; detail: string }> {
    const id = this.#bodyId();
    if (id === null) {
      return { ok: false, detail: `cannot read this release's image (${this.body}).` };
    }
    const staging = path.join(this.dir, `.staging-${process.pid}-${id}`);
    try {
      await fsp.mkdir(this.dir, { recursive: true });
      if (fs.statSync(this.body).isDirectory()) {
        await layCarriedStore(this.body, path.join(this.dir, id, "hmr"));
        await this.dropOlder();
        const plan = this.plan();
        return plan === null
          ? { ok: false, detail: "the image was written but cannot be read back." }
          : { ok: true, plan };
      }
      let build: MachinePushedBuild;
      try {
        build = JSON.parse(zlib.gunzipSync(await fsp.readFile(this.body)).toString("utf8"));
      } catch (err) {
        return { ok: false, detail: `this release's image is not readable: ${message(err)}` };
      }
      await fsp.rm(staging, { recursive: true, force: true });
      if (this.writeBuild === null) {
        return { ok: false, detail: "this server cannot lay a build's store down (no push seam)." };
      }
      await this.writeBuild(path.join(staging, "hmr"), build, this.clock.now());
      await fsp.rm(path.join(this.dir, id), { recursive: true, force: true });
      await fsp.rename(staging, path.join(this.dir, id));
      await this.dropOlder();
      const plan = this.plan();
      return plan === null
        ? { ok: false, detail: "the image was written but cannot be read back." }
        : { ok: true, plan };
    } catch (err) {
      return { ok: false, detail: message(err) };
    } finally {
      await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
    }
  }
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
