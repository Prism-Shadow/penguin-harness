// @vitest-environment jsdom
/**
 * The attachments of an unsent message, kept across a reload (attachment-tray/kept-files.ts). A
 * reload is a new tray for the same draft over the same store.
 *
 * - Given a picture and a file attached to a draft, when the page is reloaded, then both are back
 *   in the draft, under the uploads the server still holds, and in no other draft.
 * - Given an audio clip, which is never uploaded, then it is back as well and goes inline.
 * - Given the uploads are too old for the server to hold them, then the files upload again.
 * - Given a clip as the released app stores it, or as a preview build stored it, then it is back as
 *   a clip, and is written again only in the first form.
 * - Given a message that took one of them, whose answer was lost, then that one stays away.
 * - Given files that are still being written, then whoever waits for them goes on once they are
 *   down, or once it is known that there is no room.
 * - Given a file removed from the draft, or sent with it, or a draft that is discarded, then it
 *   does not come back; given a composer that only leaves the page, it does, and its upload is
 *   not taken from the server.
 * - Given a new conversation's draft that is parked, or becomes a conversation, then its files go
 *   along, also when no composer had it open, and none stay for the one opened in its place.
 * - Given a file whose bytes were not kept (no room, too old, crowded out by newer ones, a page
 *   closed before they were read), then the draft says its name, and nothing of it can be sent.
 * - Given a draft of another data root behind the same address, then its files stay away.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KEPT_MAX_AGE_MS,
  KEPT_MAX_BYTES,
  KeptFiles,
  type KeptFile,
  type KeptStore,
} from "../src/lib/attachment-tray/kept-files";
import { AttachmentTray, type IntakeContext, type TrayPorts } from "../src/lib/attachment-tray";
import { UPLOAD_KEPT_MS } from "../src/lib/attachment-tray/tray";
import { INSTALL_ID_KEY } from "../src/lib/install-scope";
import { settle } from "./helpers/dom";
import { stubLocalStorage } from "./helpers/storage";

const CTX: IntakeContext = {
  server: null,
  limits: {
    attachmentMaxMb: 100,
    attachmentTotalMb: 120,
    attachmentMaxCount: 20,
    imageMaxMb: 20,
    imageMaxCount: 20,
    attachmentLimitMinMb: 1,
    attachmentLimitMaxMb: 200,
  },
  refuse: () => {},
};
const DRAFT = "conversation 1";

let rows: Map<string, KeptFile>;
let room: number;
/** What the server holds of the uploads. */
let staged: Set<string>;
let uploads: string[];
let imagesReadable: boolean;

const store: KeptStore = {
  all: async () => [...rows.values()],
  ofDraft: async (draft) => [...rows.values()].filter((row) => row.draft === draft),
  put: async (row) => {
    if ((row.blob?.size ?? 0) > room) throw new DOMException("full", "QuotaExceededError");
    rows.set(row.id, row);
  },
  change: async (ids, patch) => {
    for (const id of ids) {
      const row = rows.get(id);
      if (row) rows.set(id, { ...row, ...patch });
    }
  },
  remove: async (ids) => ids.forEach((id) => rows.delete(id)),
};
const ports: TrayPorts = {
  prepare: async (blob) => {
    if (!imagesReadable) await new Promise(() => {});
    return { blob: new Blob([blob]), thumbUrl: "blob:thumb", fullUrl: "blob:full" };
  },
  objectUrl: () => "blob:clip",
  stage: async (_blob, meta) => {
    uploads.push(meta.name);
    const uploadId = `up-${uploads.length}`;
    staged.add(uploadId);
    return { uploadId };
  },
  unstage: (uploadId) => void staged.delete(uploadId),
  revoke: () => {},
  readDataUrl: async () => "data:,",
  waitToRetry: async () => {},
};

/** The page as it stands after a load: one draft open, on what the browser kept. */
async function open(draft = DRAFT) {
  const kept = new KeptFiles(store);
  const tray = new AttachmentTray(ports);
  kept.attach(tray, draft);
  await settle();
  return { kept, tray };
}
const file = (name: string, size = 3) => {
  const made = new File(["abc"], name, { type: "text/csv" });
  Object.defineProperty(made, "size", { value: size });
  return made;
};
const picture = () => new File(["png"], "chart.png", { type: "image/png" });
const shown = (tray: AttachmentTray) => {
  const { images, files } = tray.getSnapshot();
  return [...images, ...files].map((i) => `${i.name}: ${i.error?.reason ?? i.state}`);
};

beforeEach(() => {
  stubLocalStorage();
  localStorage.setItem(INSTALL_ID_KEY, "root-a");
  rows = new Map();
  room = Infinity;
  vi.useFakeTimers({ toFake: ["Date"], now: 1_700_000_000_000 });
  staged = new Set();
  uploads = [];
  imagesReadable = true;
  // jsdom has none; an audio clip plays from one.
  Object.assign(URL, { createObjectURL: () => "blob:clip" });
});

afterEach(() => vi.useRealTimers());
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

describe("the files of an unsent message", () => {
  it("are back after a reload, under the uploads the server holds, in their own draft only", async () => {
    const before = await open();
    before.tray.addImages([picture()], CTX);
    before.tray.addFiles([file("sales.csv"), file("notes.csv")], CTX);
    await settle();

    const { tray } = await open();
    expect(shown(tray)).toEqual(["chart.png: ready", "sales.csv: ready", "notes.csv: ready"]);
    expect(uploads).toHaveLength(3);
    const parts = [...(await tray.imageParts(null)), ...(await tray.fileParts(null))];
    for (const part of parts) expect(staged).toContain("uploadId" in part && part.uploadId);
    expect(shown((await open("conversation 2")).tray)).toEqual([]);
  });

  it("are back with an audio clip, which goes inline as before, until it is removed", async () => {
    (await open()).tray.addAudio(new File(["riff"], "note.wav"), "audio/wav");
    const { tray } = await open();
    expect(tray.getSnapshot().audio.map((clip) => clip.name)).toEqual(["note.wav"]);
    expect(await tray.audioParts()).toHaveLength(1);
    expect(uploads).toEqual([]);
    tray.remove(tray.getSnapshot().audio[0]!.id);
    expect((await open()).tray.getSnapshot().audio).toEqual([]);
  });

  it.each([
    { stored: "by the released app", form: { kind: "audio" as const } },
    { stored: "by a preview build", form: { kind: "file" as const, clip: true } },
  ])("are back with a clip that was stored $stored, as a clip", async ({ form }) => {
    const row: KeptFile = {
      id: "att-clip",
      draft: DRAFT,
      install: "root-a",
      keptAt: Date.now(),
      order: 0,
      name: "note.wav",
      size: 4,
      type: "audio/wav",
      server: null,
      blob: new Blob(["riff"], { type: "audio/wav" }),
      url: null,
      upload: null,
      ...form,
    };
    rows.set(row.id, row);
    const { tray } = await open();
    const { images, audio, files } = tray.getSnapshot();
    expect(audio.map(({ name, size, src }) => [name, size, src])).toEqual([
      ["note.wav", 4, "blob:clip"],
    ]);
    expect([...images, ...files]).toEqual([]);
    expect(await tray.audioParts()).toHaveLength(1);
    expect(uploads).toEqual([]);

    tray.addAudio(new File(["riff"], "next.wav"), "audio/wav");
    await settle();
    const next = [...rows.values()].find((kept) => kept.name === "next.wav")!;
    expect(next.kind).toBe("audio");
    expect("clip" in next).toBe(false);
  });

  it("stay away once a message took them, also while they are still being read back", async () => {
    const before = await open();
    before.tray.addFiles([file("sent.csv"), file("next.csv")], CTX);
    await settle();
    const [sent] = before.tray.ids;

    const kept = new KeptFiles(store);
    const tray = new AttachmentTray(ports);
    kept.attach(tray, DRAFT);
    tray.clearSent([sent!], null);
    await settle();
    expect(shown(tray)).toEqual(["next.csv: ready"]);
    expect(shown((await open()).tray)).toEqual(["next.csv: ready"]);
    // By name, for a message whose composer is gone.
    await kept.forgetSent(tray.ids);
    expect(shown((await open()).tray)).toEqual([]);
  });

  it("are back as recordings when they were, to be played and sent as sound", async () => {
    const before = await open();
    before.tray.restore({ images: [], audio: ["data:audio/mpeg;base64,SUQz"], files: [] });
    before.tray.addAudio(new File(["RIFF"], "recording.wav"), "audio/wav");
    await settle();

    const { tray } = await open();
    const { audio, files } = tray.getSnapshot();
    expect(audio.map(({ name, size, src }) => [name, size, src])).toEqual([
      ["audio-1.mp3", 3, "data:audio/mpeg;base64,SUQz"],
      ["recording.wav", 4, "blob:clip"],
    ]);
    expect(files).toEqual([]);
    expect(await tray.audioParts()).toHaveLength(2);
    tray.clearSent(tray.ids, null);
    await settle();
    expect((await open()).tray.isEmpty).toBe(true);
  });

  it("are waited for until they are written, or can't be", async () => {
    const written: Array<() => void> = [];
    const slow: KeptStore = {
      ...store,
      put: async (row) => {
        await new Promise<void>((resolve) => written.push(resolve));
        await store.put(row);
      },
    };
    const kept = new KeptFiles(slow);
    const tray = new AttachmentTray(ports);
    kept.attach(tray, DRAFT);
    await kept.settled();
    tray.restore({
      images: [],
      files: [{ fileName: "back.txt", dataUrl: "data:text/plain,back" }],
    });
    let down = false;
    const waited = kept.settled().then(() => (down = true));
    await settle();
    expect(down).toBe(false);
    written[0]!();
    await waited;
    expect([...rows.values()].map((row) => row.name)).toEqual(["back.txt"]);

    room = 0;
    const full = await open("conversation 2");
    full.tray.addFiles([file("big.csv")], CTX);
    await full.kept.settled();
    expect([...rows.values()].find((row) => row.name === "big.csv")?.blob ?? null).toBeNull();
  });

  it("upload again once the server no longer holds them", async () => {
    (await open()).tray.addFiles([file("sales.csv")], CTX);
    await settle();
    pass(UPLOAD_KEPT_MS);
    const { tray } = await open();
    expect(shown(tray)).toEqual(["sales.csv: ready"]);
    expect(uploads).toEqual(["sales.csv", "sales.csv"]);
  });

  it("stay away once removed, sent or discarded", async () => {
    const first = await open();
    first.tray.addFiles([file("removed.csv"), file("sent.csv")], CTX);
    await settle();
    first.tray.remove(first.tray.getSnapshot().files[0]!.id);
    expect(shown((await open()).tray)).toEqual(["sent.csv: ready"]);
    first.tray.clearSent(first.tray.ids, null);
    expect(shown((await open()).tray)).toEqual([]);

    first.tray.addFiles([file("discarded.csv")], CTX);
    await settle();
    await first.kept.forget(DRAFT);
    expect(shown((await open()).tray)).toEqual([]);
  });

  it("are back when the composer only left the page, with their upload still there", async () => {
    const first = await open();
    first.tray.addFiles([file("sales.csv")], CTX);
    await settle();
    first.tray.dispose();
    expect(staged.size).toBe(1);
    expect(shown((await open()).tray)).toEqual(["sales.csv: ready"]);
  });

  it("go along when the draft is parked or becomes a conversation", async () => {
    const { kept, tray } = await open("new");
    tray.addFiles([file("sales.csv")], CTX);
    await settle();
    kept.attach(tray, "parked");
    await settle();
    expect(shown((await open("new")).tray)).toEqual([]);
    // After a reload nobody has the parked draft open.
    await new KeptFiles(store).move("parked", DRAFT);
    expect(shown((await open()).tray)).toEqual(["sales.csv: ready"]);
  });

  it("stay with the parked draft when a new conversation is opened in the same moment", async () => {
    (await open("new")).tray.addFiles([file("waiting.csv")], CTX);
    await settle();
    // The page is loaded again, on another conversation; then New chat is pressed.
    const { kept } = await open();
    const next = new AttachmentTray(ports);
    void kept.move("new", "parked");
    kept.attach(next, "new");
    await settle();
    expect(shown(next)).toEqual([]);
    expect(shown((await open("parked")).tray)).toEqual(["waiting.csv: ready"]);
  });

  it("stay with the parked draft when another takes its place in the same moment", async () => {
    (await open("new")).tray.addFiles([file("waiting.csv")], CTX);
    await settle();
    // The page is loaded again, on a conversation whose box is handed to a new one.
    const { kept, tray } = await open();
    tray.addFiles([file("note.csv")], CTX);
    await settle();
    expect(await kept.holds("new")).toBe(true);
    expect(await kept.holds("parked")).toBe(false);
    void kept.move("new", "parked");
    void kept.forget("new");
    kept.attach(tray, "new");
    await settle();
    expect(shown((await open("parked")).tray)).toEqual(["waiting.csv: ready"]);
    expect(shown((await open("new")).tray)).toEqual(["note.csv: ready"]);
    expect(shown((await open()).tray)).toEqual([]);
  });
});

describe("a file that can't be brought back", () => {
  const onlyNamed = async (name: string) => {
    const { tray } = await open();
    expect(shown(tray)).toContain(`${name}: lost`);
    // The composer holds the message back while an item has failed (tray.failed).
    expect(tray.failed).toBe(1);
    expect(await tray.fileParts(null)).not.toContainEqual(
      expect.objectContaining({ fileName: name }),
    );
  };

  it("is named when there was no room for it", async () => {
    room = 100;
    (await open()).tray.addFiles([file("huge.csv", 200)], CTX);
    await settle();
    await onlyNamed("huge.csv");
  });

  it("is named when it is too old", async () => {
    (await open()).tray.addFiles([file("old.csv")], CTX);
    await settle();
    pass(KEPT_MAX_AGE_MS + 1);
    await new KeptFiles(store).sweep();
    await onlyNamed("old.csv");
  });

  it("is named when newer files took its place", async () => {
    const roomy = { ...CTX, limits: { ...CTX.limits, attachmentMaxMb: 10_000 } };
    const { tray } = await open();
    tray.addFiles([file("first.csv", KEPT_MAX_BYTES / 2)], roomy);
    await settle();
    pass(1000);
    tray.addFiles([file("second.csv", KEPT_MAX_BYTES / 2 + 1)], roomy);
    await settle();
    await onlyNamed("first.csv");
    expect(shown((await open()).tray)).toContain("second.csv: ready");
  });

  it("is named when the page closed before its picture was read", async () => {
    imagesReadable = false;
    (await open()).tray.addImages([picture()], CTX);
    await settle();
    await onlyNamed("chart.png");
  });
});

it("leaves the files of another data root behind the same address alone", async () => {
  (await open()).tray.addFiles([file("sales.csv")], CTX);
  await settle();
  localStorage.setItem(INSTALL_ID_KEY, "root-b");
  expect(shown((await open()).tray)).toEqual([]);
  await new KeptFiles(store).sweep();
  expect(rows.size).toBe(0);
});
