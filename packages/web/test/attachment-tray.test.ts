/**
 * The composer's attachment tray: what happens to a batch of picked images and files.
 *
 * Given a batch of photos, when they are picked, then every one is a tile at once — before any of
 *   them is decoded — and no more than two are ever being decoded at the same time, so the page
 *   never holds a batch's worth of full-size bitmaps or blocks typing on them.
 * Given more images than one message may carry, when they are picked, then the excess is refused
 *   with one refusal naming the cap, and the rest are taken.
 * Given an original past the source ceiling, when it is picked, then it is refused by name and
 *   never opened.
 * Given images that upload, when the message is built for the server they were uploaded to, then
 *   it names them by upload id; for another server (a hand-off, a moved draft), it carries them
 *   inline.
 * Given an upload the server refuses as too large, then the tile stops on that reason; given a
 *   lost connection, the tile stops on it and a retry uploads it again.
 * Given a server without staging (an older machine), or one already holding the user's whole
 *   staging allowance, then the image is ready and goes inline.
 * Given an image the browser cannot decode, then its tile says so and nothing is uploaded.
 * Given a tile removed after its upload, then its staged copy is dropped on the server.
 */
import { describe, expect, it } from "vitest";
import { AttachmentTray, StageError } from "../src/lib/attachment-tray";
import type { IntakeContext, IntakeRefusal, TrayPorts } from "../src/lib/attachment-tray";
import type { UploadLimits } from "@prismshadow/penguin-server/api";

const LIMITS: UploadLimits = {
  attachmentMaxMb: 100,
  attachmentTotalMb: 120,
  attachmentMaxCount: 20,
  imageMaxMb: 20,
  imageMaxCount: 20,
  attachmentLimitMinMb: 1,
  attachmentLimitMaxMb: 200,
};

/** A picked image: only its name, type and size matter to the tray (the fakes never read it). */
function photo(name: string, size = 4 * 1024 * 1024): File {
  const file = new File([new Uint8Array(8)], name, { type: "image/jpeg" });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

/** A promise with its resolve/reject handed out, for a fake that answers when the test says. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

/**
 * Fakes for the two edges. `prepare` and `stage` park until the test settles them, and record
 * how many run at once; the decode concurrency is the browser module's own Limiter, so the fake
 * wraps one exactly as prepare-image.ts does.
 */
function fakePorts() {
  const prepares: { name: string; done: ReturnType<typeof deferred<void>> }[] = [];
  const stages: {
    name: string;
    server: string | null;
    done: ReturnType<typeof deferred<{ uploadId: string }>>;
  }[] = [];
  const unstaged: string[] = [];
  let preparing = 0;
  let maxPreparing = 0;
  let waiting: (() => void)[] = [];
  const ports: TrayPorts = {
    async prepare(source) {
      // The same two-slot rule the browser module applies.
      while (preparing >= 2) await new Promise<void>((r) => waiting.push(r));
      preparing++;
      maxPreparing = Math.max(maxPreparing, preparing);
      const done = deferred<void>();
      prepares.push({ name: (source as File).name, done });
      try {
        await done.promise;
      } finally {
        preparing--;
        const next = waiting;
        waiting = [];
        next.forEach((r) => r());
      }
      return {
        blob: new Blob(["normalized"], { type: "image/jpeg" }),
        thumbUrl: `thumb:${(source as File).name}`,
        fullUrl: `full:${(source as File).name}`,
      };
    },
    stage(_blob, meta, server) {
      const done = deferred<{ uploadId: string }>();
      stages.push({ name: meta.name, server, done });
      return done.promise;
    },
    unstage(uploadId) {
      unstaged.push(uploadId);
    },
    revoke() {},
    async readDataUrl() {
      return "data:image/jpeg;base64,bm9ybWFsaXplZA==";
    },
  };
  return {
    ports,
    prepares,
    stages,
    unstaged,
    get maxPreparing() {
      return maxPreparing;
    },
  };
}

function context(server: string | null = null) {
  const refusals: IntakeRefusal[] = [];
  const ctx: IntakeContext = { server, limits: LIMITS, refuse: (r) => refusals.push(r) };
  return { ctx, refusals };
}

/** Settles every pending decode, one round at a time, until none is waiting. */
async function decodeAll(fake: ReturnType<typeof fakePorts>): Promise<void> {
  for (let round = 0; round < 50; round++) {
    await flush();
    const open = fake.prepares.filter((p) => !(p as { settled?: boolean }).settled);
    if (open.length === 0) return;
    for (const p of open) {
      (p as { settled?: boolean }).settled = true;
      p.done.resolve();
    }
  }
}

describe("attachment tray", () => {
  it("tiles a whole batch at once and decodes at most two images at a time", async () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    const { ctx } = context();

    tray.addImages(
      Array.from({ length: 12 }, (_, i) => photo(`p${i}.jpg`)),
      ctx,
    );
    await flush();
    // Every tile is on screen, all still processing, before a single decode finished.
    expect(tray.getSnapshot().images.map((i) => i.state)).toEqual(Array(12).fill("processing"));
    expect(fake.prepares).toHaveLength(2);

    await decodeAll(fake);
    expect(fake.maxPreparing).toBe(2);
    expect(fake.prepares).toHaveLength(12);
    expect(tray.getSnapshot().images.every((i) => i.state === "uploading")).toBe(true);
    // The tile shows the small thumbnail, not the picked original.
    expect(tray.getSnapshot().images[0]!.thumbUrl).toBe("thumb:p0.jpg");
  });

  it("refuses the images past the per-message count with one refusal and keeps the rest", () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    const { ctx, refusals } = context();

    tray.addImages(
      Array.from({ length: 25 }, (_, i) => photo(`p${i}.jpg`)),
      ctx,
    );
    expect(tray.getSnapshot().images).toHaveLength(20);
    expect(refusals).toEqual([{ kind: "too_many_images", max: 20, dropped: 5 }]);

    // A later batch finds no room left at all.
    tray.addImages([photo("late.jpg")], ctx);
    expect(tray.getSnapshot().images).toHaveLength(20);
    expect(refusals.at(-1)).toEqual({ kind: "too_many_images", max: 20, dropped: 1 });
  });

  it("refuses an original past the source ceiling by name, without opening it", async () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    const { ctx, refusals } = context();

    tray.addImages([photo("huge.png", 60 * 1024 * 1024), photo("ok.jpg")], ctx);
    await flush();
    expect(refusals).toEqual([{ kind: "too_large", name: "huge.png", limitMb: 50 }]);
    expect(fake.prepares.map((p) => p.name)).toEqual(["ok.jpg"]);
  });

  it("names uploaded images by id for their own server and inlines them for another", async () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    const { ctx } = context("machine-a");

    tray.addImages([photo("a.jpg"), photo("b.jpg")], ctx);
    await decodeAll(fake);
    await flush();
    fake.stages.forEach((s, i) => s.done.resolve({ uploadId: `up-${i}` }));
    await flush();
    expect(tray.busy).toBe(0);
    expect(fake.stages.map((s) => s.server)).toEqual(["machine-a", "machine-a"]);

    expect(await tray.imageParts("machine-a")).toEqual([
      { uploadId: "up-0" },
      { uploadId: "up-1" },
    ]);
    expect(await tray.imageParts(null)).toEqual([
      { imageUrl: "data:image/jpeg;base64,bm9ybWFsaXplZA==" },
      { imageUrl: "data:image/jpeg;base64,bm9ybWFsaXplZA==" },
    ]);
  });

  it("stops a refused upload on its reason, and retries one that lost its connection", async () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    const { ctx } = context();

    tray.addImages([photo("big.jpg"), photo("flaky.jpg")], ctx);
    await decodeAll(fake);
    await flush();
    fake.stages[0]!.done.reject(
      new StageError("refused", "The image exceeds the 20MB image limit.", "image_too_large"),
    );
    fake.stages[1]!.done.reject(new StageError("network", "network error"));
    await flush();
    const [big, flaky] = tray.getSnapshot().images;
    expect(big!.state).toBe("error");
    expect(big!.error?.reason).toBe("too_large");
    expect(flaky!.error?.reason).toBe("network");
    expect(tray.failed).toBe(2);

    tray.retry(flaky!.id);
    await flush();
    expect(fake.stages).toHaveLength(3);
    fake.stages[2]!.done.resolve({ uploadId: "up-retry" });
    await flush();
    expect(tray.getSnapshot().images[1]!.state).toBe("ready");
    expect(tray.failed).toBe(1);
  });

  it("sends inline when the server has no staging", async () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    tray.addImages([photo("old.jpg")], context("old-machine").ctx);
    await decodeAll(fake);
    await flush();
    fake.stages[0]!.done.reject(new StageError("unsupported", "no staging route"));
    await flush();

    expect(tray.getSnapshot().images[0]!.state).toBe("ready");
    expect(await tray.imageParts("old-machine")).toEqual([
      { imageUrl: "data:image/jpeg;base64,bm9ybWFsaXplZA==" },
    ]);
  });

  it("sends inline when the server already holds the user's whole staging allowance", async () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    tray.addImages([photo("one-too-many.jpg")], context().ctx);
    await decodeAll(fake);
    await flush();
    fake.stages[0]!.done.reject(
      new StageError("refused", "At most 100 attachments can wait", "too_many_uploads"),
    );
    await flush();

    expect(tray.getSnapshot().images[0]!.state).toBe("ready");
    expect(tray.failed).toBe(0);
    expect(await tray.imageParts(null)).toEqual([
      { imageUrl: "data:image/jpeg;base64,bm9ybWFsaXplZA==" },
    ]);
  });

  it("says an undecodable image cannot be read and uploads nothing", async () => {
    const fake = fakePorts();
    fake.ports.prepare = () => Promise.reject(new Error("decode failed"));
    const tray = new AttachmentTray(fake.ports);
    tray.addImages([photo("broken.heic")], context().ctx);
    await flush();

    const [broken] = tray.getSnapshot().images;
    expect(broken!.state).toBe("error");
    expect(broken!.error?.reason).toBe("unreadable");
    expect(fake.stages).toEqual([]);
  });

  it("drops the staged copy of a tile removed after its upload", async () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    tray.addImages([photo("gone.jpg")], context().ctx);
    await decodeAll(fake);
    await flush();
    fake.stages[0]!.done.resolve({ uploadId: "up-gone" });
    await flush();

    tray.remove(tray.getSnapshot().images[0]!.id);
    expect(fake.unstaged).toEqual(["up-gone"]);
    expect(tray.isEmpty).toBe(true);
  });
});
