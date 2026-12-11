/**
 * Which picked files a model that hears audio receives as audio clips (PRFC-0041): WAV and MP3
 * up to the 20 MB per-clip ceiling, typed by the browser or, when the browser could not type a
 * file, by its extension. Everything else stays an ordinary file attachment, in pick order.
 */
import { describe, expect, it } from "vitest";
import {
  audioClipMime,
  isAudioFileName,
  recordingFileName,
  splitAudioClips,
  withAudioMime,
} from "@prismshadow/penguin-library-session/web/chat/audio-clips";

const MB = 1024 * 1024;
const file = (name: string, type: string, size = 1000) => ({ name, type, size });

describe("audio clips from picked files", () => {
  it("takes WAV and MP3 under their browser spellings, and by extension when untyped", () => {
    expect(audioClipMime(file("a.wav", "audio/x-wav"))).toBe("audio/wav");
    expect(audioClipMime(file("a.wav", "audio/wave"))).toBe("audio/wav");
    expect(audioClipMime(file("a.mp3", "audio/mp3"))).toBe("audio/mpeg");
    expect(audioClipMime(file("a.mp3", ""))).toBe("audio/mpeg");
    expect(audioClipMime(file("A.WAV", ""))).toBe("audio/wav");
  });

  it("leaves other audio formats, and a file typed otherwise, as files", () => {
    expect(audioClipMime(file("a.m4a", "audio/mp4"))).toBeNull();
    expect(audioClipMime(file("a.ogg", "audio/ogg"))).toBeNull();
    // The browser's type wins over a misleading name.
    expect(audioClipMime(file("notes.mp3", "text/plain"))).toBeNull();
  });

  it("splits a batch in pick order, a clip over 20 MB staying a file", () => {
    const batch = [
      file("one.wav", "audio/wav"),
      file("report.pdf", "application/pdf"),
      file("long.wav", "audio/wav", 20 * MB + 1),
      file("two.mp3", "audio/mpeg", 20 * MB),
    ];
    const { clips, rest } = splitAudioClips(batch);
    expect(clips.map((f) => f.name)).toEqual(["one.wav", "two.mp3"]);
    expect(rest.map((f) => f.name)).toEqual(["report.pdf", "long.wav"]);
  });

  it("relabels a clip's data URL with the type the server accepts", () => {
    expect(withAudioMime("data:audio/mp3;base64,SUQz", "audio/mpeg")).toBe(
      "data:audio/mpeg;base64,SUQz",
    );
    expect(withAudioMime("data:application/octet-stream;base64,UklG", "audio/wav")).toBe(
      "data:audio/wav;base64,UklG",
    );
  });

  it("names a recording by the time it started, and plays audio file names in the transcript", () => {
    expect(recordingFileName(new Date(2026, 11, 11, 9, 5, 7))).toBe("recording-090507.wav");
    expect(isAudioFileName("upload-1a2b3c4d.wav")).toBe(true);
    expect(isAudioFileName("memo.m4a")).toBe(true);
    expect(isAudioFileName("report.pdf")).toBe(false);
  });
});
