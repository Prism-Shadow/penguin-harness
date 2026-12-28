/**
 * The audio of a framed page, as the Web App shows and mutes it per app the way a browser shows
 * and mutes a tab: a script the server writes first into every HTML document it serves for a page
 * (a workbench's `ui/` files, a code plugin's page), so it runs before the page's own scripts —
 * and in every frame inside the page that the same server serves, opaque-origin sandboxed frames
 * included, which nothing outside them can reach into.
 *
 * What it does in each document:
 *
 * - Web Audio: `AudioNode.prototype.connect` and `disconnect` are wrapped, so a connection to a
 *   realtime context's `destination` goes to that context's input gain instead, which reaches the
 *   destination through a mute gain (1, or 0 while muted) and also feeds an `AnalyserNode`. The
 *   context is never suspended, so a game's clock keeps running while it is muted; `connect`
 *   still returns the destination it was given.
 * - Media elements: `play` and the `muted` property are wrapped. While muted, every element the
 *   document plays is muted; the page still reads and writes its own `muted`, and gets it back
 *   when the app is unmuted.
 * - Sound: Web Audio counts by measured output (a sample above about -72 dBFS, Chrome's silence
 *   threshold, in the analyser's last 16384 samples); a media element counts while it plays,
 *   unmuted by the page, at a volume above zero. Read every 250 ms while anything could sound,
 *   and held for 2 s after the last sound, so a mark that follows it does not blink between
 *   notes.
 *
 * Between frames, two `postMessage` records:
 *
 * - `{ type: "penguin:audio", audible }`, child to parent: whether the document or any frame
 *   below it is sounding. Sent once when the script starts, then on every change.
 * - `{ type: "penguin:audio-mute", muted }`, parent to child: answered to every report, and sent
 *   again whenever it changes. A document takes it only from its own parent, and passes it on to
 *   every frame of its own.
 *
 * Neither record reaches the page's own `message` listeners. A same-origin frame the page builds
 * without a response of its own (`srcdoc`, `about:blank`) gets the script from its parent when it
 * loads.
 *
 * Plain JavaScript, ASCII, no template literals: it is written into the page as it is here.
 */

/** A frame's report of its sound, child to parent. */
export const PAGE_AUDIO_REPORT = "penguin:audio";

/** The mute a parent asks of its frame. */
export const PAGE_AUDIO_MUTE = "penguin:audio-mute";

/** Marks the `<script>` written into a page. */
export const PAGE_AUDIO_ATTR = "data-penguin-audio";

/** The script, as a page runs it: one function applied to the document's `window`. */
export const PAGE_AUDIO_SCRIPT = `(function penguinPageAudio(win) {
  "use strict";
  var MARK = "__penguinPageAudio";
  if (win[MARK]) return;
  try {
    Object.defineProperty(win, MARK, { value: true });
  } catch (e) {
    return;
  }
  var REPORT = "${PAGE_AUDIO_REPORT}";
  var MUTE = "${PAGE_AUDIO_MUTE}";
  var HOLD_MS = 2000;
  var POLL_MS = 250;
  var FLOOR = 1 / 4096;
  var doc = win.document;
  var up = win.parent && win.parent !== win ? win.parent : null;
  var muted = false;
  var heardAt = -Infinity;
  var reported = null;
  var timer = 0;
  var buses = [];
  var playing = [];
  var children = [];

  function post(target, message) {
    if (!target) return;
    try {
      target.postMessage(message, "*");
    } catch (e) {}
  }

  var Media = win.HTMLMediaElement;
  var mutedProp = Media ? Object.getOwnPropertyDescriptor(Media.prototype, "muted") : null;
  if (!mutedProp || !mutedProp.get || !mutedProp.set) mutedProp = null;
  var pageMuted = new WeakMap();
  var watched = new WeakSet();

  function ownMuted(el) {
    return pageMuted.has(el) ? pageMuted.get(el) : mutedProp.get.call(el);
  }
  function applyMedia(el) {
    if (!pageMuted.has(el)) pageMuted.set(el, mutedProp.get.call(el));
    var want = pageMuted.get(el) || muted;
    if (mutedProp.get.call(el) !== want) mutedProp.set.call(el, want);
  }
  function track(el) {
    if (!el.paused && !el.ended && playing.indexOf(el) < 0) playing.push(el);
    tick();
  }
  function onMediaEvent(event) {
    track(event.target);
  }
  function watch(el) {
    if (!mutedProp || !(el instanceof Media)) return;
    applyMedia(el);
    if (!watched.has(el)) {
      watched.add(el);
      ["play", "playing", "pause", "ended", "emptied", "volumechange"].forEach(function (type) {
        el.addEventListener(type, onMediaEvent);
      });
    }
    track(el);
  }
  function mediaSounds(el) {
    if (el.paused || el.ended || ownMuted(el) || !(el.volume > 0)) return false;
    var decoded = el.webkitAudioDecodedByteCount;
    return !(typeof decoded === "number" && decoded === 0 && el.currentTime > 1);
  }
  if (mutedProp) {
    Object.defineProperty(Media.prototype, "muted", {
      configurable: true,
      enumerable: mutedProp.enumerable,
      get: function () {
        return ownMuted(this);
      },
      set: function (value) {
        pageMuted.set(this, !!value);
        applyMedia(this);
        tick();
      }
    });
    var play = Media.prototype.play;
    Media.prototype.play = function () {
      watch(this);
      return play.apply(this, arguments);
    };
    doc.addEventListener("play", function (event) {
      watch(event.target);
    }, true);
  }

  var Audio = win.AudioNode;
  var Destination = win.AudioDestinationNode;
  var Realtime = [win.AudioContext, win.webkitAudioContext].filter(function (C) {
    return typeof C === "function";
  });
  var connect = Audio ? Audio.prototype.connect : null;
  var disconnect = Audio ? Audio.prototype.disconnect : null;

  function busOf(ctx, create) {
    for (var i = 0; i < buses.length; i++) if (buses[i].ctx === ctx) return buses[i];
    var realtime = Realtime.some(function (C) {
      return ctx instanceof C;
    });
    if (!create || !realtime) return null;
    try {
      var input = ctx.createGain();
      var gate = ctx.createGain();
      var meter = ctx.createAnalyser();
      try {
        meter.fftSize = 16384;
      } catch (e) {}
      connect.call(input, gate);
      connect.call(gate, ctx.destination);
      connect.call(input, meter);
      gate.gain.value = muted ? 0 : 1;
      var bus = {
        ctx: ctx,
        input: input,
        gate: gate,
        meter: meter,
        samples: new Float32Array(meter.fftSize)
      };
      buses.push(bus);
      ctx.addEventListener("statechange", tick);
      return bus;
    } catch (e) {
      return null;
    }
  }
  function rerouted(node, args, method, create) {
    var target = args[0];
    if (!(target instanceof Destination)) return null;
    var bus = busOf(target.context, create);
    if (!bus) return null;
    var copy = Array.prototype.slice.call(args);
    copy[0] = bus.input;
    method.apply(node, copy);
    return target;
  }
  if (Audio && Destination && Realtime.length > 0) {
    Audio.prototype.connect = function () {
      var target = rerouted(this, arguments, connect, true);
      if (target === null) return connect.apply(this, arguments);
      wake();
      return target;
    };
    Audio.prototype.disconnect = function () {
      if (rerouted(this, arguments, disconnect, false) === null)
        return disconnect.apply(this, arguments);
    };
  }

  function running(bus) {
    return bus.ctx.state === "running";
  }
  function heard() {
    buses = buses.filter(function (bus) {
      return bus.ctx.state !== "closed";
    });
    for (var i = 0; i < buses.length; i++) {
      var bus = buses[i];
      if (!running(bus)) continue;
      bus.meter.getFloatTimeDomainData(bus.samples);
      for (var j = 0; j < bus.samples.length; j++) {
        if (bus.samples[j] > FLOOR || bus.samples[j] < -FLOOR) return true;
      }
    }
    playing = playing.filter(function (el) {
      return !el.paused && !el.ended;
    });
    return playing.some(mediaSounds);
  }

  function childOf(source) {
    var frames = win.frames;
    for (var i = 0; i < frames.length; i++) if (frames[i] === source) return true;
    return false;
  }
  function heardBelow() {
    children = children.filter(function (child) {
      try {
        return !child.source.closed && childOf(child.source);
      } catch (e) {
        return false;
      }
    });
    return children.some(function (child) {
      return child.audible;
    });
  }

  // A game may connect hundreds of nodes a second: a connection only makes sure the poll runs.
  function wake() {
    if (!timer) timer = win.setInterval(tick, POLL_MS);
  }
  function tick() {
    var now = Date.now();
    if (heard()) heardAt = now;
    var audible = now - heardAt < HOLD_MS || heardBelow();
    if (audible !== reported) {
      reported = audible;
      post(up, { type: REPORT, audible: audible });
    }
    var busy = audible || playing.length > 0 || buses.some(running);
    if (busy) wake();
    else if (timer) {
      win.clearInterval(timer);
      timer = 0;
    }
  }

  function setMuted(value) {
    muted = value;
    for (var i = 0; i < buses.length; i++) {
      try {
        buses[i].gate.gain.value = value ? 0 : 1;
      } catch (e) {}
    }
    if (mutedProp) {
      var els = playing.slice();
      try {
        var found = doc.querySelectorAll("audio, video");
        for (var k = 0; k < found.length; k++) els.push(found[k]);
      } catch (e) {}
      els.forEach(applyMedia);
    }
    var frames = win.frames;
    for (var j = 0; j < frames.length; j++) post(frames[j], { type: MUTE, muted: value });
  }

  win.addEventListener("message", function (event) {
    var data = event.data;
    if (!data || typeof data !== "object") return;
    if (data.type === MUTE) {
      event.stopImmediatePropagation();
      if (up && event.source === up) setMuted(data.muted === true);
    } else if (data.type === REPORT) {
      event.stopImmediatePropagation();
      var source = event.source;
      if (!source || !childOf(source)) return;
      var entry = null;
      for (var i = 0; i < children.length; i++) if (children[i].source === source) entry = children[i];
      if (!entry) children.push((entry = { source: source, audible: false }));
      entry.audible = data.audible === true;
      post(source, { type: MUTE, muted: muted });
      tick();
    }
  }, true);

  doc.addEventListener("load", function (event) {
    var frame = event.target;
    if (!frame || frame.tagName !== "IFRAME") return;
    try {
      var child = frame.contentWindow;
      if (child && !child[MARK]) child.Function("(" + penguinPageAudio + ")(window)")();
    } catch (e) {}
  }, true);

  reported = false;
  post(up, { type: REPORT, audible: false });
})(window);`;

/** Where the script goes: after the `<head>` tag, else after `<html>`, else after the doctype, else first. */
const OPENINGS = [/<head(?=[\s>])[^>]*>/i, /<html(?=[\s>])[^>]*>/i, /<!doctype[^>]*>/i];

/** `html` with the audio script first in its `<head>`, ahead of every script of the page's own. */
export function withPageAudio(html: string): string {
  const tag = `<script ${PAGE_AUDIO_ATTR}>${PAGE_AUDIO_SCRIPT}</script>`;
  for (const opening of OPENINGS) {
    const found = opening.exec(html);
    if (found === null) continue;
    const at = found.index + found[0].length;
    return html.slice(0, at) + tag + html.slice(at);
  }
  return tag + html;
}

/** Whether a served file is an HTML document, by its name. */
export function isHtmlFile(file: string): boolean {
  return /\.html?$/i.test(file);
}
