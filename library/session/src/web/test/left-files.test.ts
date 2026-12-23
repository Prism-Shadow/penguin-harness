// @vitest-environment jsdom
/**
 * The files of a conversation that has gone while it was open (left-files.ts). In a browser, with
 * the page around it: packages/web/e2e/deleted-chat.spec.mjs.
 *
 * - The composer's tray is taken over when its own conversation has gone, not when it is left for
 *   another one, and not when another one has gone.
 * - Passed on, the files are the new chat's, beside those that waited there already.
 * - Left without that, the tray is dropped.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h, useState } from "react";
import { useLeftFiles } from "@prismshadow/penguin-library-session/web/chat/left-files";
import { AttachmentTray, draftUploads } from "@prismshadow/penguin-web/internal";
import { run, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import {
  PROJECT_ID,
  draftWorld,
  mountInWorld,
} from "@prismshadow/penguin-web/test-helpers/draft-world";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";

const USER = ADMIN_ME.user.userId;
const names = (tray: AttachmentTray) => {
  const { files, audio } = tray.getSnapshot();
  return [...files, ...audio.map((clip) => ({ name: `heard: ${clip.name}` }))].map((f) => f.name);
};
const made: AttachmentTray[] = [];
const trayWith = (name: string) => {
  const tray = new AttachmentTray();
  made.push(tray);
  tray.addFiles([new File(["a,b"], name)], {
    server: null,
    limits: {
      attachmentMaxMb: 1,
      attachmentTotalMb: 1,
      attachmentMaxCount: 9,
      imageMaxMb: 1,
      imageMaxCount: 1,
      attachmentLimitMinMb: 1,
      attachmentLimitMaxMb: 1,
    },
    refuse: () => {},
  });
  return tray;
};

let left: ReturnType<typeof useLeftFiles>;
let goes: (sessionId: string | null) => void;
function Page() {
  const [gone, setGone] = useState<string | null>(null);
  goes = setGone;
  left = useLeftFiles(gone);
  return null;
}

beforeEach(async () => {
  draftWorld();
  await mountInWorld(h(Page));
  await waitFor(() => left !== undefined);
});
afterEach(async () => {
  await unmountAll();
  // Ends their uploads, which would try again after the test.
  for (const tray of made.splice(0)) tray.dispose();
});

describe("the files of a conversation that has gone", () => {
  it("are taken over from its own composer alone", async () => {
    expect(left.take("session-1", trayWith("lamps.csv"))).toBe(false);
    await run(() => goes("session-1"));
    expect(left.take("session-2", trayWith("lamps.csv"))).toBe(false);
    expect(names(left.tray!)).toEqual([]);
  });

  it("go into the new chat, beside those waiting there", async () => {
    draftUploads(USER, PROJECT_ID).tray.bringBack([
      {
        id: "t",
        kind: "file",
        name: "tides.csv",
        size: 3,
        type: "",
        server: null,
        blob: null,
        url: "data:,a",
        upload: null,
      },
    ]);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:bells");
    draftUploads(USER, PROJECT_ID).tray.addAudio(new File(["RIFF"], "bells.wav"), "audio/wav");
    const tray = trayWith("lamps.csv");
    await run(() => {
      goes("session-1");
    });
    expect(left.take("session-1", tray)).toBe(true);
    left.passOn(PROJECT_ID);
    expect(names(draftUploads(USER, PROJECT_ID).tray).sort()).toEqual([
      "heard: bells.wav",
      "lamps.csv",
      "tides.csv",
    ]);
    await run(() => goes(null));
    expect(names(tray)).toHaveLength(3);
    expect(left.tray).toBeNull();
  });

  it("are dropped with the page when nobody takes them", async () => {
    await run(() => goes("session-1"));
    const tray = left.tray!;
    tray.bringBack([
      {
        id: "l",
        kind: "file",
        name: "lamps.csv",
        size: 3,
        type: "",
        server: null,
        blob: null,
        url: "data:,a",
        upload: null,
      },
    ]);
    await run(() => goes("session-2"));
    expect(names(tray)).toEqual([]);
    expect(left.tray).not.toBe(tray);
  });
});
