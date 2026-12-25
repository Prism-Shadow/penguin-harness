/**
 * The browser the page-audio script (src/page-audio.ts) runs in, as small as the script needs:
 * documents in frames, each with its own Web Audio and media element classes — the script patches
 * their prototypes, as a real document's are its own — and `postMessage` between a frame and its
 * parent with the sender as the event's `source`, the way a browser fills it.
 *
 * The Web Audio fake carries sound through the graph: a tone's level reaches whatever its node is
 * connected to, a gain multiplies what passes it, and what arrives at a context's `destination`
 * is what the speakers play ({@link FakeContext.output}); an analyser reads what arrives at it. A
 * media element plays at its volume unless it is really muted ({@link FakeMedia.output}), whatever
 * the page reads back from its `muted`.
 *
 * Messages are delivered at once, in the order they are posted. The host above the top page is a
 * recorder ({@link AudioWorld.reports}); a test plays its part through {@link AudioWorld.toPage}.
 */
import { PAGE_AUDIO_SCRIPT } from "../../src/page-audio.js";

type Listener = (event: Event) => void;

/**
 * `EventTarget` as the fakes extend it, under a shape of this file's own: Node's declaration of it
 * names types from a module the fakes' exported types cannot name.
 */
interface Target {
  addEventListener(type: string, listener: Listener): void;
  removeEventListener(type: string, listener: Listener): void;
  dispatchEvent(event: Event): boolean;
}
const Target: new () => Target = EventTarget;

/** One frame's Web Audio and media classes: a document's own, patched by its own script. */
function classesFor(doc: FakeDocument) {
  class AudioParam {
    value = 1;
  }
  class AudioNode {
    readonly outputs: AudioNode[] = [];
    constructor(readonly context: BaseContext) {
      context.nodes.push(this);
    }
    connect(target: AudioNode): AudioNode {
      this.outputs.push(target);
      return target;
    }
    disconnect(target?: AudioNode): void {
      const keep = target === undefined ? [] : this.outputs.filter((node) => node !== target);
      this.outputs.splice(0, this.outputs.length, ...keep);
    }
  }
  class AudioDestinationNode extends AudioNode {}
  class GainNode extends AudioNode {
    readonly gain = new AudioParam();
  }
  /** A tone at a level, sounding once started until stopped. */
  class Tone extends AudioNode {
    level = 0.5;
    sounding = false;
    start() {
      this.sounding = true;
    }
    stop() {
      this.sounding = false;
    }
  }
  class AnalyserNode extends AudioNode {
    fftSize = 2048;
    getFloatTimeDomainData(out: Float32Array) {
      out.fill(0);
      // One loud sample is enough: a single click is sound.
      out[out.length - 1] = levelInto(this.context, this);
    }
  }
  class BaseContext extends Target {
    readonly nodes: AudioNode[] = [];
    readonly destination: AudioDestinationNode;
    state: "suspended" | "running" | "closed" = "running";
    constructor() {
      super();
      this.destination = new AudioDestinationNode(this);
    }
    createGain() {
      return new GainNode(this);
    }
    createAnalyser() {
      return new AnalyserNode(this);
    }
    createTone() {
      return new Tone(this);
    }
    /** What the speakers play: the level arriving at the destination. */
    output() {
      return levelInto(this, this.destination);
    }
    setState(state: BaseContext["state"]) {
      this.state = state;
      this.dispatchEvent(new Event("statechange"));
    }
  }
  class AudioContext extends BaseContext {}
  /** Renders to a buffer, never to the speakers: nothing of the script's applies to it. */
  class OfflineAudioContext extends BaseContext {}

  /** The level `node` sends on: a tone's own while it sounds, a gain's input times its gain. */
  function levelOut(ctx: BaseContext, node: AudioNode, path: Set<AudioNode>): number {
    if (path.has(node)) return 0;
    if (node instanceof Tone) return node.sounding ? node.level : 0;
    if (node instanceof GainNode)
      return levelInto(ctx, node, new Set([...path, node])) * node.gain.value;
    return 0;
  }
  function levelInto(ctx: BaseContext, node: AudioNode, path = new Set<AudioNode>()): number {
    let level = 0;
    for (const from of ctx.nodes) {
      if (from.outputs.includes(node)) level = Math.max(level, levelOut(ctx, from, path));
    }
    return level;
  }

  class HTMLMediaElement extends Target {
    paused = true;
    ended = false;
    volume = 1;
    currentTime = 0;
    #muted = false;
    get muted() {
      return this.#muted;
    }
    set muted(value: boolean) {
      this.#muted = value;
    }
    /** What the element plays: its volume while it plays and is really muted by no one. */
    output() {
      return !this.paused && !this.#muted ? this.volume : 0;
    }
    play(): Promise<void> {
      this.paused = false;
      this.dispatchEvent(new Event("play"));
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
      this.dispatchEvent(new Event("pause"));
    }
    /** Starts by itself (an `autoplay` attribute): no `play()` call, only the event. */
    autoplay() {
      this.paused = false;
      doc.fire("play", this);
      this.dispatchEvent(new Event("play"));
    }
  }

  return {
    AudioNode,
    AudioDestinationNode,
    AudioContext,
    OfflineAudioContext,
    HTMLMediaElement,
  };
}

export type AudioClasses = ReturnType<typeof classesFor>;
export type FakeContext = InstanceType<AudioClasses["AudioContext"]>;
export type FakeMedia = InstanceType<AudioClasses["HTMLMediaElement"]>;

/** A document: its media elements, and its capture listeners fired by hand (`play`, `load`). */
export class FakeDocument {
  readonly media: FakeMedia[] = [];
  readonly #listeners = new Map<string, ((event: { target: unknown }) => void)[]>();
  addEventListener(type: string, listener: (event: { target: unknown }) => void) {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
  }
  querySelectorAll(selector: string) {
    return selector === "audio, video" ? [...this.media] : [];
  }
  fire(type: string, target: unknown) {
    for (const listener of this.#listeners.get(type) ?? []) listener({ target });
  }
}

/** One window as its own script and a test see it. */
export interface FakeWindow {
  readonly document: FakeDocument;
  readonly AudioNode: AudioClasses["AudioNode"];
  readonly AudioDestinationNode: AudioClasses["AudioDestinationNode"];
  readonly AudioContext: AudioClasses["AudioContext"];
  readonly OfflineAudioContext: AudioClasses["OfflineAudioContext"];
  readonly HTMLMediaElement: AudioClasses["HTMLMediaElement"];
  /** Its frames, each as this window sees it. */
  readonly frames: WindowView[];
  /** Its parent as it sees it (the host, above the top page). */
  parent: WindowView;
  setInterval(run: () => void, ms: number): number;
  clearInterval(id: number): void;
  addEventListener(type: string, listener: Listener, capture?: boolean): void;
  /** What the page's own `message` listeners heard. */
  readonly pageHeard: unknown[];
  /** A same-origin frame's own `Function`: what its parent installs the script through. */
  Function?: (source: string) => () => void;
}

/** A window as another one holds it: its `postMessage`, and whether it is gone. */
export interface WindowView {
  postMessage(message: unknown, origin: string): void;
  closed: boolean;
}

function windowOf(): FakeWindow & { deliver(data: unknown, source: unknown): void } {
  const doc = new FakeDocument();
  const events = new EventTarget();
  const pageHeard: unknown[] = [];
  const win = {
    document: doc,
    ...classesFor(doc),
    frames: [] as WindowView[],
    // Every window is framed (audioWorld's `link`), which sets its parent.
    parent: { postMessage: () => undefined, closed: false } as WindowView,
    setInterval: (run: () => void, ms: number) => setInterval(run, ms) as unknown as number,
    clearInterval: (id: number) => clearInterval(id),
    addEventListener: (type: string, listener: Listener) => events.addEventListener(type, listener),
    pageHeard,
    deliver(data: unknown, source: unknown) {
      const event = new Event("message");
      Object.defineProperties(event, { data: { value: data }, source: { value: source } });
      events.dispatchEvent(event);
    },
  };
  return win;
}

export interface AudioWorld {
  /** The top page: the app's document, framed by the host. */
  page: FakeWindow;
  /** What the host heard from the page, oldest first. */
  reports: unknown[];
  /** The host posting to the page, as the page's parent. */
  toPage(message: unknown): void;
  /** A frame in `parent`, served with the script unless `served` is false (a `srcdoc` frame). */
  frameIn(parent: FakeWindow, options?: { served?: boolean }): FakeWindow;
  /** Takes the frame away, as removing its iframe does. */
  remove(parent: FakeWindow, frame: FakeWindow): void;
  /** Runs the script in a window, as a served document's first script does. */
  run(win: FakeWindow): void;
}

/** A host with the app's page in its frame, the script already run there. */
export function audioWorld(): AudioWorld {
  const reports: unknown[] = [];
  const views = new Map<FakeWindow, WindowView>();
  const run = (win: FakeWindow) => {
    new Function("window", PAGE_AUDIO_SCRIPT)(win);
    win.addEventListener("message", (event) => {
      win.pageHeard.push((event as Event & { data: unknown }).data);
    });
  };
  /** `child` framed in `parent`: each holds a view of the other whose messages carry the sender. */
  const link = (
    parent: ReturnType<typeof windowOf> | null,
    child: ReturnType<typeof windowOf>,
  ): void => {
    const childView: WindowView = {
      postMessage: (message) => child.deliver(message, parentView),
      closed: false,
    };
    const parentView: WindowView = {
      postMessage: (message) =>
        parent === null ? reports.push(message) : parent.deliver(message, childView),
      closed: false,
    };
    child.parent = parentView;
    views.set(child, childView);
    parent?.frames.push(childView);
  };
  const page = windowOf();
  link(null, page);
  const pageView = views.get(page)!;
  run(page);
  return {
    page,
    reports,
    toPage: (message) => pageView.postMessage(message, "*"),
    frameIn(parent, { served = true } = {}) {
      const frame = windowOf();
      // A same-origin frame's `Function` compiles in that frame, its `window` that frame's.
      frame.Function = (source) => () => new Function("window", source)(frame);
      link(parent as ReturnType<typeof windowOf>, frame);
      if (served) run(frame);
      else {
        const iframe = { tagName: "IFRAME", contentWindow: frame };
        parent.document.fire("load", iframe);
        frame.addEventListener("message", (event) => {
          frame.pageHeard.push((event as Event & { data: unknown }).data);
        });
      }
      return frame;
    },
    remove(parent, frame) {
      const view = views.get(frame)!;
      view.closed = true;
      parent.frames.splice(parent.frames.indexOf(view), 1);
    },
    run,
  };
}

/** A media element of `win`'s document, as the page creates one. */
export function mediaIn(win: FakeWindow): FakeMedia {
  const el = new win.HTMLMediaElement();
  win.document.media.push(el);
  return el;
}
