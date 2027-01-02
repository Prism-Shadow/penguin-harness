/**
 * The film of the app behind the game, in parts: each part sends one sentence and ends with the
 * next one written in the composer. The same moments as in the scene it was shot from
 * (packages/ui-gallery/scripts/films/scenes/racer.mjs); seconds of the film.
 */
export type Layout = "desktop" | "phone";

/** The first version is there before the film of the phone begins. */
const PHONE_START = 4.8;
const ENDS = [5.6, 8.8, 12, 14.6];
const CHANGES = [4.3, 6.7, 9.9, 13.1];

export const PARTS = ENDS.length;

const shift = (layout: Layout) => (layout === "phone" ? PHONE_START : 0);

/** Where a part ends: the film stands here until the next sentence is sent. */
export const endOf = (part: number, layout: Layout) => ENDS[part]! - shift(layout);

/** The version of the game that runs at a moment of the film; 0 before there is one. */
export const versionAt = (seconds: number, layout: Layout) =>
  CHANGES.filter((at) => at <= seconds + shift(layout) + 0.001).length;

/** What each version of the game has. */
export const featuresOf = (version: number) => ({
  rain: version >= 2,
  rival: version >= 3,
  turbo: version >= 4,
});

/** Places in the film's picture, in shares of its width and height. */
export interface Place {
  left: number;
  top: number;
  width: number;
  height: number;
}
const share =
  (width: number, height: number) =>
  (x: number, y: number, w: number, h: number): Place => ({
    left: x / width,
    top: y / height,
    width: w / width,
    height: h / height,
  });
const desktop = share(1200, 750);
const phone = share(350, 706);

export const FRAME = {
  desktop: {
    width: 1200,
    height: 750,
    game: desktop(600, 45.8, 600, 704.2),
    composer: desktop(66, 615, 513, 122),
    send: desktop(532.5, 690.8, 35.8, 35.8),
  },
  phone: {
    width: 350,
    height: 706,
    game: phone(0, 364.3, 350, 341.7),
    composer: phone(12, 179, 326, 123),
    send: phone(288.5, 255.2, 35.8, 35.8),
  },
} as const;
