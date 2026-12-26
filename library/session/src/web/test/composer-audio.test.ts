// @vitest-environment jsdom
/**
 * Sound in the message box (chat-input.tsx, voice/clip-recording.tsx, audio-tile.tsx), for a model
 * that hears audio:
 * - Given a recording that was finished, it stands in the box as a clip that plays, and the message
 *   carries it after its text, with a WAV that was picked.
 * - Given a recording under way, when the conversation is left or the page is hidden, then what was
 *   said so far is in that conversation's box; given Esc, nothing is.
 * - Given the browser still asks for the microphone, leaving withdraws the question.
 * - Given goal mode, which carries no files, a WAV is taken and a table is refused.
 * - Given a model without audio, the menu says why it does not record, and a WAV is a file, with a
 *   line that says so.
 * - Given two clips, starting one stops the other; one that cannot be played says so.
 */
import { act, createElement as h, type ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { Toaster } from "@prismshadow/penguin-kit";
import { AuthProvider, LocaleProvider, S } from "@prismshadow/penguin-web/internal";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import {
  SessionUiStateProvider,
  resetAllSessionUiSnapshots,
} from "@prismshadow/penguin-library-session/web/chat/session-ui-state";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  button,
  click,
  menuItem,
  mount,
  pressEscape,
  run,
  settle,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  apiError,
  json,
  routeXhrToFetch,
  stubFetch,
} from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const WAV = "data:audio/wav;base64,UklGRg==";
const wav = (name: string) => new File(["RIFF"], name, { type: "audio/wav" });

/** The microphone: open once `allowed`, and what `finish` ends it with. */
const mic = vi.hoisted(() => ({
  allowed: true,
  signal: undefined as AbortSignal | undefined,
}));
vi.mock("../chat/voice/recording", async (importActual) => ({
  ...(await importActual<typeof import("../chat/voice/recording")>()),
  canRecordSpeech: () => true,
  recordsPcm: () => true,
  captureSpeech: (signal: AbortSignal, started: (finish: () => void, stream: object) => void) => {
    mic.signal = signal;
    return new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
      const heard = new Blob(["RIFF"], { type: "audio/wav" });
      const stream = { getAudioTracks: () => [], getTracks: () => [] };
      if (mic.allowed) started(() => void setTimeout(() => resolve(heard), 5), stream);
    });
  },
}));

let playing: Set<HTMLMediaElement>;
beforeEach(() => {
  stubLocalStorage();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  mic.allowed = true;
  playing = new Set();
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${Math.random()}`);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  // jsdom plays nothing.
  const media = (name: "play" | "pause", does: (clip: HTMLMediaElement) => void) =>
    vi.spyOn(HTMLMediaElement.prototype, name).mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      does(this);
      this.dispatchEvent(new Event(name));
      return Promise.resolve();
    } as never);
  media("play", (clip) => playing.add(clip));
  media("pause", (clip) => playing.delete(clip));
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    return !playing.has(this);
  });
  stubFetch(async ({ path, method }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    if (path.startsWith("/api/me/uploads") && method === "POST")
      return json({ uploadId: "up-1" }, 201);
    return apiError(404, "not_found");
  });
  routeXhrToFetch();
});
afterEach(async () => {
  await unmountAll();
  resetAllSessionUiSnapshots();
  vi.restoreAllMocks();
});

const onSend = vi.fn<ComponentProps<typeof ChatInput>["onSend"]>(async () => true);
async function composer(extra: Partial<ComponentProps<typeof ChatInput>> = {}) {
  onSend.mockClear();
  const props = {
    status: "idle",
    sessionId: "s-audio",
    agents: [],
    skills: [],
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    modelRef: { provider: "openai", modelId: "gpt-4o" },
    contextNow: 0,
    audio: true,
    onSend,
    onStop: async () => {},
    ...extra,
  } as ComponentProps<typeof ChatInput>;
  const box = h(
    SessionUiStateProvider,
    { scopeKey: "u", sessionId: "s-audio" },
    h(ChatInput, props),
  );
  const page = h(SignedIn, null, h(LocaleProvider, null, box, h(Toaster)));
  const view = await mount(h(MemoryRouter, null, h(AuthProvider, null, page)));
  await waitFor(() => document.querySelector("textarea") !== null);
  return view;
}
const page = () => document.body.textContent ?? "";
const clips = () => [...document.querySelectorAll("audio")];
const plus = () => click(button(S.chat.plusMenu));
async function record() {
  await plus();
  await click(menuItem(S.chat.recordAudio));
}
async function drop(...files: File[]) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      items: files.map((file) => ({ kind: "file", type: file.type, getAsFile: () => file })),
      files,
      getData: () => "",
    },
  });
  await act(async () => void document.querySelector("textarea")!.dispatchEvent(event));
  await settle();
}

it("records a clip that plays, and sends it with one that was picked", async () => {
  await composer({ initialText: "Compare these" } as object);
  await record();
  expect(button(S.chat.send).disabled).toBe(true);
  await click(button(S.voice.finish));
  await waitFor(() => clips().length === 1);
  expect(page()).toMatch(/recording-\d{6}\.wav/);
  await drop(wav("reference.wav"));
  expect(clips()).toHaveLength(2);

  await click(button(`${S.chat.playAudio} reference.wav`));
  expect([...playing]).toEqual([clips()[1]]);
  const first = document.querySelector<HTMLElement>(
    `[aria-label^="${S.chat.playAudio} recording"]`,
  )!;
  await click(first);
  expect([...playing]).toEqual([clips()[0]]);

  await click(button(S.chat.send));
  await waitFor(() => onSend.mock.calls.length === 1);
  const parts = onSend.mock.calls[0]![0].filter((part) => part.type !== "text");
  expect(parts).toEqual([
    { type: "audio", dataUrl: WAV },
    { type: "audio", dataUrl: WAV },
  ]);
  await waitFor(() => clips().length === 0);
});

it("keeps what was said when the conversation is left, for when it is opened again", async () => {
  const view = await composer();
  await record();
  await view.unmount();
  await run(() => new Promise((resolve) => setTimeout(resolve, 20)));
  await composer();
  expect(clips()).toHaveLength(1);
  expect(page()).toMatch(/recording-\d{6}\.wav/);
});

it("keeps what was said when the page is hidden", async () => {
  await composer();
  await record();
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  await run(() => document.dispatchEvent(new Event("visibilitychange")));
  await run(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(clips()).toHaveLength(1);
});

it("drops the recording on Esc", async () => {
  await composer();
  await record();
  await pressEscape();
  expect(mic.signal!.aborted).toBe(true);
  await run(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(clips()).toHaveLength(0);
});

it("withdraws the question for the microphone when the conversation is left", async () => {
  mic.allowed = false;
  const view = await composer();
  await record();
  expect(page()).toContain(S.voice.permission);
  await view.unmount();
  expect(mic.signal!.aborted).toBe(true);
});

it("takes a clip for a goal, and refuses a table", async () => {
  await composer({ initialGoal: true });
  await drop(wav("brief.wav"));
  expect(clips()).toHaveLength(1);
  expect(page()).not.toContain(S.chat.dropFilesGoalHint);
  await drop(new File(["a,b"], "sales.csv", { type: "text/csv" }));
  expect(page()).toContain(S.chat.dropFilesGoalHint);
  expect(page()).not.toContain("sales.csv");
});

it("sends sound as a file to a model without audio, and says so", async () => {
  await composer({ audio: false });
  await plus();
  expect(menuItem(S.chat.recordAudio).getAttribute("aria-disabled")).toBe("true");
  expect(page()).toContain(S.chat.recordAudioUnsupported);
  await pressEscape();
  await drop(wav("brief.wav"));
  expect(clips()).toHaveLength(0);
  expect(page()).toContain("brief.wav");
  expect(page()).toContain(S.chat.audioAsFileHint);
});

it("says so where a clip cannot be played", async () => {
  await composer();
  await drop(wav("brief.wav"));
  await run(() => clips()[0]!.dispatchEvent(new Event("error")));
  expect(page()).toContain(S.chat.audioUnplayable);
  expect(document.querySelector(`[aria-label^="${S.chat.playAudio}"]`)).toBeNull();
});
