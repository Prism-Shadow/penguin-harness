/**
 * The composer's attachment tray: what happens to a batch of picked images and files.
 *
 * Given a recorded or picked clip, it can be played before sending and leaves the tray on removal.
 * Given a recalled clip, a restored message places it before newer clips, including in a goal draft.
 * Given a discarded draft, its audio URLs are released and nothing remains to be sent.
 * Given a batch of photos, when they are picked, then every one is a tile at once — before any of
 *   them is decoded — and no more than two are ever being decoded at the same time, so the page
 *   never holds a batch's worth of full-size bitmaps or blocks typing on them.
 * Given more images than one message may carry, when they are picked, then the excess is refused
 *   with one refusal naming the cap, and the rest are taken.
 * Given an original past the source ceiling, when it is picked, then it is refused by name and
 *   never opened.
 * Given "Upload original images" on when a batch is picked, then its images are prepared at
 *   original quality; a batch picked with it off is normalized, whatever is picked after it.
 * Given images that upload, when the message is built for the server they were uploaded to, then
 *   it names them by upload id; for another server (a hand-off, a moved draft), it carries them
 *   inline.
 * Given an upload that waited until the server is about to drop it, when it is renewed, then it is
 *   uploaded again and the message names the new copy; before that, the first one is kept.
 * Given an upload that waited until the server is about to drop it, when it is renewed, then it is
 *   uploaded again and the message names the new copy; before that, the first one is kept.
 * Given an upload the server refuses as too large, then the tile stops on that reason at once.
 * Given an upload that loses its connection, then it is tried again by itself — the tile still
 *   uploading meanwhile — and lands when the link comes back; only after every automatic try
 *   failed does the tile stop on the error, where a retry uploads it again.
 * Given a tile removed while its upload waits to be retried, then nothing is uploaded again.
 * Given a server without staging (an older machine), or one already holding the user's whole
 *   staging allowance, then the image is ready and goes inline.
 * Given an image the browser cannot decode, then its tile says so and nothing is uploaded; a HEIC
 *   photo says it is one, so the tile can say how to get a JPEG instead.
 * Given a tile removed after its upload, then its staged copy is dropped on the server.
 * Given a message on its way, when more is staged before it is accepted, then only what the message
 *   carried leaves the tray, and a copy it sent inline is dropped on the server.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { AttachmentTray, StageError } from "../src/lib/attachment-tray";
import { UnreadableImage } from "../src/lib/attachment-tray/image-process";
import type {
  ImageQuality,
  IntakeContext,
  IntakeRefusal,
  TrayPorts,
} from "../src/lib/attachment-tray";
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
  const prepares: {
    name: string;
    quality: ImageQuality;
    done: ReturnType<typeof deferred<void>>;
  }[] = [];
  const stages: {
    name: string;
    server: string | null;
    done: ReturnType<typeof deferred<{ uploadId: string }>>;
  }[] = [];
  const unstaged: string[] = [];
  /** Retry pauses asked for, by attempt; each waits until the test lets it go. */
  const waits: { attempt: number; done: ReturnType<typeof deferred<void>> }[] = [];
  let preparing = 0;
  let maxPreparing = 0;
  let waiting: (() => void)[] = [];
  const ports: TrayPorts = {
    async prepare(source, quality) {
      // The same two-slot rule the browser module applies.
      while (preparing >= 2) await new Promise<void>((r) => waiting.push(r));
      preparing++;
      maxPreparing = Math.max(maxPreparing, preparing);
      const done = deferred<void>();
      prepares.push({ name: (source as File).name, quality, done });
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
    objectUrl: (blob) => URL.createObjectURL(blob),
    revoke() {},
    async readDataUrl() {
      return "data:image/jpeg;base64,bm9ybWFsaXplZA==";
    },
    waitToRetry(attempt, signal) {
      const done = deferred<void>();
      signal.addEventListener("abort", () => done.reject(new Error("aborted")));
      waits.push({ attempt, done });
      return done.promise;
    },
  };
  return {
    ports,
    prepares,
    stages,
    unstaged,
    waits,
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

afterEach(() => vi.restoreAllMocks());

afterEach(() => vi.restoreAllMocks());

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

  it("prepares a batch picked with Upload original images on at original quality, and only that batch", async () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    const { ctx } = context();

    tray.addImages([photo("before.jpg")], ctx);
    tray.addImages([photo("on.jpg")], { ...ctx, quality: "original" });
    tray.addImages([photo("after.jpg")], { ...ctx, quality: "normalized" });
    await decodeAll(fake);
    expect(fake.prepares.map((p) => [p.name, p.quality])).toEqual([
      ["before.jpg", "normalized"],
      ["on.jpg", "original"],
      ["after.jpg", "normalized"],
    ]);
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

  it("uploads again what waited until the server is about to drop it", async () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    tray.addFiles([new File(["notes"], "notes.txt")], context().ctx);
    fake.stages[0]!.done.resolve({ uploadId: "up-old" });
    await flush();
    const uploaded = Date.now();

    const clock = vi.spyOn(Date, "now").mockReturnValue(uploaded + 22 * 60 * 60 * 1000);
    tray.renew();
    expect(tray.busy).toBe(0);
    expect(await tray.fileParts(null)).toEqual([{ fileName: "notes.txt", uploadId: "up-old" }]);

    clock.mockReturnValue(uploaded + 25 * 60 * 60 * 1000);
    tray.renew();
    tray.renew();
    expect(tray.busy).toBe(1);
    expect(fake.stages).toHaveLength(2);
    expect(fake.unstaged).toEqual(["up-old"]);
    fake.stages[1]!.done.resolve({ uploadId: "up-new" });
    await flush();
    expect(await tray.fileParts(null)).toEqual([{ fileName: "notes.txt", uploadId: "up-new" }]);
  });

  it("uploads again what waited until the server is about to drop it", async () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    tray.addFiles([new File(["notes"], "notes.txt")], context().ctx);
    fake.stages[0]!.done.resolve({ uploadId: "up-old" });
    await flush();
    const uploaded = Date.now();

    const clock = vi.spyOn(Date, "now").mockReturnValue(uploaded + 22 * 60 * 60 * 1000);
    tray.renew();
    expect(tray.busy).toBe(0);
    expect(await tray.fileParts(null)).toEqual([{ fileName: "notes.txt", uploadId: "up-old" }]);

    clock.mockReturnValue(uploaded + 25 * 60 * 60 * 1000);
    tray.renew();
    tray.renew();
    expect(tray.busy).toBe(1);
    expect(fake.stages).toHaveLength(2);
    expect(fake.unstaged).toEqual(["up-old"]);
    fake.stages[1]!.done.resolve({ uploadId: "up-new" });
    await flush();
    expect(await tray.fileParts(null)).toEqual([{ fileName: "notes.txt", uploadId: "up-new" }]);
  });

  it("stops a refused upload on its reason at once", async () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    tray.addImages([photo("big.jpg")], context().ctx);
    await decodeAll(fake);
    await flush();
    fake.stages[0]!.done.reject(
      new StageError("refused", "The image exceeds the 20MB image limit.", "image_too_large"),
    );
    await flush();

    const [big] = tray.getSnapshot().images;
    expect(big!.state).toBe("error");
    expect(big!.error?.reason).toBe("too_large");
    expect(fake.waits).toEqual([]);
  });

  it("tries an upload that lost its connection again by itself, until the link is back", async () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    tray.addImages([photo("tunnel.jpg")], context().ctx);
    await decodeAll(fake);
    await flush();

    fake.stages[0]!.done.reject(new StageError("network", "network error"));
    await flush();
    // Still uploading as far as anyone can see, waiting out its first pause.
    expect(tray.getSnapshot().images[0]!.state).toBe("uploading");
    expect(tray.failed).toBe(0);
    expect(fake.waits.map((w) => w.attempt)).toEqual([1]);

    fake.waits[0]!.done.resolve();
    await flush();
    expect(fake.stages).toHaveLength(2);
    fake.stages[1]!.done.resolve({ uploadId: "up-after-tunnel" });
    await flush();
    expect(tray.getSnapshot().images[0]!.state).toBe("ready");
    expect(await tray.imageParts(null)).toEqual([{ uploadId: "up-after-tunnel" }]);
  });

  it("stops on the error once every automatic try failed, and a retry uploads it again", async () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    tray.addImages([photo("offline.jpg")], context().ctx);
    await decodeAll(fake);
    await flush();

    for (let i = 0; ; i++) {
      fake.stages[i]!.done.reject(new StageError("network", "network error"));
      await flush();
      const wait = fake.waits[i];
      if (!wait) break;
      wait.done.resolve();
      await flush();
    }
    const [offline] = tray.getSnapshot().images;
    expect(offline!.state).toBe("error");
    expect(offline!.error?.reason).toBe("network");
    expect(fake.stages).toHaveLength(5);

    tray.retry(offline!.id);
    await flush();
    expect(fake.stages).toHaveLength(6);
    fake.stages[5]!.done.resolve({ uploadId: "up-retry" });
    await flush();
    expect(tray.getSnapshot().images[0]!.state).toBe("ready");
    expect(tray.failed).toBe(0);
  });

  it("uploads nothing more for a tile removed while it waited to retry", async () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    tray.addImages([photo("dropped.jpg")], context().ctx);
    await decodeAll(fake);
    await flush();
    fake.stages[0]!.done.reject(new StageError("network", "network error"));
    await flush();

    tray.remove(tray.getSnapshot().images[0]!.id);
    await flush();
    expect(fake.stages).toHaveLength(1);
    expect(tray.isEmpty).toBe(true);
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

  it("says HEIC photos this browser cannot decode are HEIC, on each tile and once for the batch", async () => {
    const fake = fakePorts();
    fake.ports.prepare = () => Promise.reject(new UnreadableImage(true));
    const tray = new AttachmentTray(fake.ports);
    const { ctx, refusals } = context();
    tray.addImages([photo("IMG_0001.HEIC"), photo("IMG_0002.HEIC")], ctx);
    await flush();

    const images = tray.getSnapshot().images;
    expect(images.map((i) => [i.state, i.error?.reason])).toEqual([
      ["error", "heic"],
      ["error", "heic"],
    ]);
    // A touch screen never shows a tile's hint: the reason is said once, out loud.
    expect(refusals).toEqual([{ kind: "unreadable", heic: true }]);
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

  it("gives up only what an accepted message carried", async () => {
    const fake = fakePorts();
    const tray = new AttachmentTray(fake.ports);
    const stage = async (name: string, uploadId: string) => {
      tray.addImages([photo(name)], context().ctx);
      await decodeAll(fake);
      await flush();
      fake.stages.at(-1)!.done.resolve({ uploadId });
      await flush();
    };
    await stage("sent.jpg", "up-sent");
    const sent = tray.ids;
    await stage("next.jpg", "up-next");

    tray.clearSent(sent, null);
    expect(tray.getSnapshot().images.map((i) => i.name)).toEqual(["next.jpg"]);
    expect(fake.unstaged).toEqual([]);

    // Sent to another server than the one that staged it: it went inline, so its copy is dropped.
    tray.clearSent(tray.ids, "elsewhere");
    expect(tray.isEmpty).toBe(true);
    expect(fake.unstaged).toEqual(["up-next"]);
  });
});

describe("audio in the attachment tray", () => {
  function audioTray() {
    const { ports, stages } = fakePorts();
    const released: string[] = [];
    ports.revoke = (url) => {
      released.push(url);
      URL.revokeObjectURL(url);
    };
    ports.readDataUrl = async (blob) =>
      `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString("base64")}`;
    return { tray: new AttachmentTray(ports), released, stages };
  }

  it("previews a picked clip and sends it once with its normalized type", async () => {
    const { tray, released, stages } = audioTray();
    tray.addAudio(new File(["ID3"], "sample.mp3", { type: "audio/mp3" }), "audio/mpeg");
    const clip = tray.getSnapshot().audio[0]!;
    expect(clip.name).toBe("sample.mp3");
    expect(clip.src).toMatch(/^blob:/);
    expect(tray.isEmpty).toBe(false);
    expect(stages).toHaveLength(0);
    expect(await tray.fileParts(null)).toEqual([]);
    expect(await tray.audioParts()).toEqual(["data:audio/mpeg;base64,SUQz"]);
    tray.remove(clip.id);
    expect(released).toEqual([clip.src]);
    expect(tray.isEmpty).toBe(true);
    expect(await tray.audioParts()).toEqual([]);
  });

  it("keeps recalled audio before a recording when a goal drops ordinary files", async () => {
    const { tray, released } = audioTray();
    const earlier = "data:audio/mp3;base64,SUQz";
    tray.addAudio(new File(["RIFF"], "recording.wav"), "audio/wav");
    tray.restore({
      images: [],
      audio: [earlier],
      files: [{ fileName: "test.txt", dataUrl: "data:text/plain;base64,QQ==" }],
    });
    tray.removeFiles();
    expect(tray.getSnapshot().audio.map((clip) => clip.name)).toEqual([
      "audio-1.mp3",
      "recording.wav",
    ]);
    expect(await tray.audioParts()).toEqual([earlier, "data:audio/wav;base64,UklGRg=="]);
    const src = tray.getSnapshot().audio[1]!.src;
    const sent = tray.getSnapshot().audio.map((clip) => clip.id);
    tray.clearSent(sent, null);
    expect(released).toEqual([src]);
    expect(tray.isEmpty).toBe(true);
  });

  it("drops the recording and releases its preview on discard", async () => {
    const { tray, released } = audioTray();
    tray.addAudio(new File(["RIFF"], "clip.wav"), "audio/wav");
    const src = tray.getSnapshot().audio[0]!.src;
    tray.dispose();
    expect(released).toEqual([src]);
    expect(await tray.audioParts()).toEqual([]);
  });
});
