/**
 * The large picture, live: drawn a few rows at a time so that the page keeps running, then read by
 * both versions of the model, here in the browser.
 */
import { HEIGHT, shoot, WIDTH } from "./picture";
import type { Scene } from "./picture";
import { greyOf, Reader } from "./read";

/** What one version makes of a picture. */
export interface Read {
  text: string;
  sure: number[];
  /** x and y of the plate's corners, as parts of the picture. */
  corners: number[];
  /** How long it took here; unknown for the readings that came with the report. */
  ms?: number;
}

/** So much of a frame is for drawing. */
const SLICE_MS = 7;

let readers: Promise<Reader[]> | undefined;
/** Both versions, fetched once, when the first picture is to be read. */
export function fetchReaders(asset: (name: string) => string): Promise<Reader[]> {
  readers ??= Promise.all(
    ["v1.bin", "v2.bin"].map(async (name) => {
      const answer = await fetch(asset(name));
      if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
      return Reader.from(new Uint8Array(await answer.arrayBuffer()));
    }),
  );
  readers.catch(() => {
    readers = undefined;
  });
  return readers;
}

/** Draws the scene on the canvas, then hands over what both versions read; returns a way to stop. */
export function look(
  canvas: HTMLCanvasElement,
  scene: Scene,
  asset: (name: string) => string,
  done: (reads: Read[] | null) => void,
): () => void {
  const paper = canvas.getContext("2d")!;
  const shot = shoot(scene);
  const image = paper.createImageData(WIDTH, HEIGHT);
  let stopped = false;
  let from = 0;
  const show = (to: number) => {
    for (let i = from * WIDTH; i < to * WIDTH; i++) {
      for (let c = 0; c < 3; c++)
        image.data[i * 4 + c] = 255 * Math.min(1, shot.rgb[i * 3 + c]!) ** (1 / 1.6);
      image.data[i * 4 + 3] = 255;
    }
    paper.putImageData(image, 0, 0, 0, from, WIDTH, to - from);
    from = to;
  };
  const read = async () => {
    try {
      const both = await fetchReaders(asset);
      if (stopped) return;
      const grey = greyOf(shot.rgb);
      done(
        both.map((reader) => {
          const began = performance.now();
          const { text, sure, corners } = reader.read(grey);
          return { text, sure, corners, ms: Math.max(1, Math.round(performance.now() - began)) };
        }),
      );
    } catch {
      if (!stopped) done(null);
    }
  };
  const step = () => {
    if (stopped) return;
    const began = performance.now();
    let row = from;
    while (performance.now() - began < SLICE_MS && row < HEIGHT) {
      row = Math.min(HEIGHT, row + 4);
      shot.draw(4);
    }
    if (row < HEIGHT) {
      show(row);
      requestAnimationFrame(step);
      return;
    }
    // The last stroke, blur and noise, went over the whole picture.
    from = 0;
    show(HEIGHT);
    void read();
  };
  requestAnimationFrame(step);
  return () => {
    stopped = true;
  };
}
