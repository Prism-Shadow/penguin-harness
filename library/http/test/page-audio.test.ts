/**
 * The audio script every served page runs first (src/page-audio.ts), in the small browser of
 * helpers/audio-world.ts: a host framing the app's page, frames inside it, Web Audio that carries
 * a level to the speakers and media elements that play.
 *
 * - Given a page, it tells its parent it is silent when it starts; given a Web Audio tone, it
 *   reports sounding while the tone plays and stays sounding for two seconds after it stops.
 * - Given the app's mute, a tone no longer reaches the speakers while its context keeps running,
 *   and a context made after the mute starts muted; given the unmute, the tone is heard again.
 * - Given the page disconnects its node from the speakers, its sound stops; given an offline
 *   render, nothing of the script's applies to it.
 * - Given a media element, it counts as sound while it plays unmuted by the page at a volume; a
 *   video with no sound track does not.
 * - Given the app's mute, a playing media element is muted for real while the page reads back
 *   its own value; the page's own mute survives the unmute; an element that starts by itself
 *   while the app is muted plays muted.
 * - Given a frame inside the page, its sound counts as the page's, the app's mute reaches it
 *   (and a frame that joins later), and when it goes away it counts no more.
 * - Given a mute from anyone but the parent, it is ignored; the two records never reach the
 *   page's own listeners, its other messages do.
 * - Given the script a second time in one document, it installs once; given a same-origin frame
 *   with no response of its own, the parent installs the script into it when it loads.
 * - Given a page with nothing left that can sound, it polls nothing.
 * - Given a page's HTML, the script goes first in its head (else after `<html>`, else after the
 *   doctype, else first), and the page is otherwise unchanged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAGE_AUDIO_MUTE, PAGE_AUDIO_REPORT, withPageAudio } from "../src/page-audio.js";
import { audioWorld, mediaIn, type AudioWorld, type FakeWindow } from "./helpers/audio-world.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** What the host was told last: whether the app sounds. */
const sounding = (world: AudioWorld) =>
  (world.reports.at(-1) as { type: string; audible: boolean }).audible;
const mute = (world: AudioWorld, muted: boolean) => world.toPage({ type: PAGE_AUDIO_MUTE, muted });

/** A tone in `win`'s new realtime context, connected to the speakers and playing. */
function toneIn(win: FakeWindow) {
  const ctx = new win.AudioContext();
  const tone = ctx.createTone();
  tone.connect(ctx.destination);
  tone.start();
  return { ctx, tone };
}

describe("a page's Web Audio", () => {
  it("is silent at start, sounds while a tone plays, and stays sounding for two seconds after", () => {
    const world = audioWorld();
    expect(world.reports).toEqual([{ type: PAGE_AUDIO_REPORT, audible: false }]);
    const ctx = new world.page.AudioContext();
    const tone = ctx.createTone();
    // The page's own chaining still works: connect returns the node it was given.
    expect(tone.connect(ctx.destination)).toBe(ctx.destination);
    tone.start();
    vi.advanceTimersByTime(250);
    expect(sounding(world)).toBe(true);
    expect(ctx.output()).toBe(0.5);
    tone.stop();
    vi.advanceTimersByTime(1750);
    expect(sounding(world)).toBe(true);
    vi.advanceTimersByTime(500);
    expect(sounding(world)).toBe(false);
  });

  it("goes silent at the speakers under the app's mute while its context runs on", () => {
    const world = audioWorld();
    const { ctx } = toneIn(world.page);
    mute(world, true);
    expect(ctx.output()).toBe(0);
    expect(ctx.state).toBe("running");
    const later = toneIn(world.page);
    expect(later.ctx.output()).toBe(0);
    mute(world, false);
    expect(ctx.output()).toBe(0.5);
    expect(later.ctx.output()).toBe(0.5);
  });

  it("stops sounding when the page disconnects from the speakers", () => {
    const world = audioWorld();
    const { ctx, tone } = toneIn(world.page);
    tone.disconnect(ctx.destination);
    expect(ctx.output()).toBe(0);
    const other = ctx.createTone();
    other.connect(ctx.destination);
    other.start();
    other.disconnect();
    expect(ctx.output()).toBe(0);
  });

  it("leaves an offline render alone", () => {
    const world = audioWorld();
    const offline = new world.page.OfflineAudioContext();
    const tone = offline.createTone();
    tone.connect(offline.destination);
    tone.start();
    mute(world, true);
    expect(offline.output()).toBe(0.5);
    vi.advanceTimersByTime(250);
    expect(sounding(world)).toBe(false);
  });

  it("polls nothing once nothing is left that can sound", () => {
    const world = audioWorld();
    const { ctx } = toneIn(world.page);
    vi.advanceTimersByTime(250);
    expect(vi.getTimerCount()).toBe(1);
    ctx.setState("closed");
    vi.advanceTimersByTime(2500);
    expect(sounding(world)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("a page's media elements", () => {
  it("sound while playing unmuted at a volume, and not paused, page-muted or at zero", () => {
    const world = audioWorld();
    const el = mediaIn(world.page);
    void el.play();
    expect(sounding(world)).toBe(true);
    el.pause();
    vi.advanceTimersByTime(2250);
    expect(sounding(world)).toBe(false);
    el.volume = 0;
    void el.play();
    vi.advanceTimersByTime(250);
    expect(sounding(world)).toBe(false);
    el.volume = 1;
    el.muted = true;
    vi.advanceTimersByTime(250);
    expect(sounding(world)).toBe(false);
    el.muted = false;
    expect(sounding(world)).toBe(true);
  });

  it("does not sound for a video with no sound track", () => {
    const world = audioWorld();
    const el = mediaIn(world.page);
    Object.assign(el, { webkitAudioDecodedByteCount: 0, currentTime: 4 });
    void el.play();
    vi.advanceTimersByTime(250);
    expect(sounding(world)).toBe(false);
  });

  it("are muted for real under the app's mute while the page reads back its own value", () => {
    const world = audioWorld();
    const el = mediaIn(world.page);
    void el.play();
    mute(world, true);
    expect(el.output()).toBe(0);
    expect(el.muted).toBe(false);
    // The page mutes it itself meanwhile: the app's unmute gives it back muted.
    el.muted = true;
    mute(world, false);
    expect(el.muted).toBe(true);
    expect(el.output()).toBe(0);
    el.muted = false;
    expect(el.output()).toBe(1);
  });

  it("play muted when they start under the app's mute, by play() or by themselves", () => {
    const world = audioWorld();
    mute(world, true);
    const played = mediaIn(world.page);
    void played.play();
    const auto = mediaIn(world.page);
    auto.autoplay();
    expect(played.output()).toBe(0);
    expect(auto.output()).toBe(0);
    mute(world, false);
    expect(played.output()).toBe(1);
    expect(auto.output()).toBe(1);
  });
});

describe("frames inside a page", () => {
  it("sound as the page, hear the app's mute, and stop counting when they go away", () => {
    const world = audioWorld();
    const inner = world.frameIn(world.page);
    const { ctx } = toneIn(inner);
    vi.advanceTimersByTime(250);
    expect(sounding(world)).toBe(true);
    mute(world, true);
    expect(ctx.output()).toBe(0);
    // A frame that joins after the mute is told it at once.
    const joined = toneIn(world.frameIn(world.page));
    expect(joined.ctx.output()).toBe(0);
    mute(world, false);
    expect(ctx.output()).toBe(0.5);
    world.remove(world.page, inner);
    vi.advanceTimersByTime(250);
    // The joined frame's tone still plays.
    expect(sounding(world)).toBe(true);
    joined.tone.stop();
    vi.advanceTimersByTime(2500);
    expect(sounding(world)).toBe(false);
  });

  it("cannot mute the page: the mute is taken from the parent only", () => {
    const world = audioWorld();
    const inner = world.frameIn(world.page);
    const { ctx } = toneIn(world.page);
    inner.parent.postMessage({ type: PAGE_AUDIO_MUTE, muted: true }, "*");
    expect(ctx.output()).toBe(0.5);
  });

  it("keep the two records from the page's own listeners, and nothing else", () => {
    const world = audioWorld();
    const inner = world.frameIn(world.page);
    toneIn(inner);
    vi.advanceTimersByTime(250);
    mute(world, true);
    inner.parent.postMessage({ type: "game:score", score: 3 }, "*");
    expect(world.page.pageHeard).toEqual([{ type: "game:score", score: 3 }]);
    expect(inner.pageHeard).toEqual([]);
  });

  it("get the script from their parent when they load with no response of their own", () => {
    const world = audioWorld();
    mute(world, true);
    const blank = world.frameIn(world.page, { served: false });
    const { ctx } = toneIn(blank);
    expect(ctx.output()).toBe(0);
    vi.advanceTimersByTime(250);
    expect(sounding(world)).toBe(true);
  });
});

it("installs once in a document that runs it twice", () => {
  const world = audioWorld();
  world.run(world.page);
  expect(world.reports).toHaveLength(1);
  const { ctx } = toneIn(world.page);
  mute(world, true);
  expect(ctx.output()).toBe(0);
  mute(world, false);
  expect(ctx.output()).toBe(0.5);
});

describe("withPageAudio", () => {
  /** The page split around the script written into it. */
  function split(html: string) {
    const found = /<script data-penguin-audio>[\s\S]*?<\/script>/.exec(html);
    if (found === null) throw new Error("no audio script in the page");
    return {
      before: html.slice(0, found.index),
      rest: html.slice(found.index + found[0].length),
    };
  }

  it("writes the script first in the head, ahead of the page's own scripts", () => {
    const page =
      '<!doctype html><html lang="en"><head data-x="1"><script src="game.js"></script></head><body><header>Hi</header></body></html>';
    const { before, rest } = split(withPageAudio(page));
    expect(before).toBe('<!doctype html><html lang="en"><head data-x="1">');
    expect(before + rest).toBe(page);
  });

  it("writes it after <html>, the doctype, or first, when the page has no head", () => {
    const noHead = "<html><body><header>Hi</header><script>run()</script></body></html>";
    expect(split(withPageAudio(noHead)).before).toBe("<html>");
    const doctypeOnly = "<!DOCTYPE html><title>Game</title><script>run()</script>";
    expect(split(withPageAudio(doctypeOnly)).before).toBe("<!DOCTYPE html>");
    const fragment = "<canvas></canvas><script>run()</script>";
    const { before, rest } = split(withPageAudio(fragment));
    expect(before).toBe("");
    expect(rest).toBe(fragment);
  });
});
