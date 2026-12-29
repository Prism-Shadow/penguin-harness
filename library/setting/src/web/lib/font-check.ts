/**
 * What a font would do to the app's text, measured before it is used: which letters it lacks, how
 * high and how wide they stand beside the theme's, whether its columns line up. The font is loaded
 * under a name of its own, measured on a canvas, and let go again.
 */
import type { OwnFontKind } from "@prismshadow/penguin-kit/boot";

/** Characters any Chinese text uses. A font that has them all is taken to have the rest. */
export const COMMON_HAN =
  "的一是不了人我在有他这中大来上国个到说们为子和你地出道也时年得就那要下以生会自着去之过家学对可她里后小么心多天而能好都然没日于起还发成事只作当想看文无开手";

export interface FontCheck {
  /** 88–114: per cent of its drawn size at which its small letters stand as high as the theme's. */
  scale: number;
  /** How many of {@link COMMON_HAN} it has no drawing for. */
  hanMissing: number;
  /** It lacks a letter or a digit of the Latin alphabet. */
  latinMissing: boolean;
  /** How much wider than the theme's a line of text is, scaled: 0.06 is 6 % wider. */
  wider: number;
  /** Every letter is one width. */
  monospaced: boolean;
}

/** The size its letters are drawn at: near the theme's own is left as it is. */
export function scaleFor(own: number, theme: number): number {
  if (!(own > 0) || !(theme > 0)) return 100;
  const scale = Math.round(Math.min(1.14, Math.max(0.88, theme / own)) * 100);
  return Math.abs(scale - 100) < 3 ? 100 : scale;
}

let loads = 0;

/** Loads a font for as long as `use` runs; null when the device or the browser refuses it. */
async function withFont<T>(
  source: string | ArrayBuffer,
  use: (family: string) => T | Promise<T>,
): Promise<T | null> {
  const family = `Penguin Check ${++loads}`;
  const face = new FontFace(family, source);
  try {
    await face.load();
  } catch {
    return null;
  }
  document.fonts.add(face);
  try {
    return await use(`"${family}"`);
  } finally {
    document.fonts.delete(face);
  }
}

/** An installed font's source in a style sheet: its own name, and its regular cut's. */
export const localSource = (name: string): string => `local("${name}"), local("${name} Regular")`;

/** Whether this device has the font a name says. */
export const isInstalled = async (name: string): Promise<boolean> =>
  (await withFont(localSource(name), () => true)) === true;

export async function checkFont(
  kind: OwnFontKind,
  source: string | ArrayBuffer,
  /** The family the theme writes this text in. */
  theme: string,
): Promise<FontCheck | null> {
  const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (pen === null) return null;
  await document.fonts.load(`100px "${theme}"`, "x").catch(() => []);
  const none = await blankFamily();
  return await withFont(source, (family) => {
    const width = (font: string, text: string) => {
      pen.font = `100px ${font}`;
      return pen.measureText(text).width;
    };
    const height = (font: string) => {
      pen.font = `100px ${font}`;
      return pen.measureText("x").actualBoundingBoxAscent;
    };
    const missing = missingFrom(pen, family, none);
    const latinMissing = missing("AZaz09") > 0;
    const scale =
      kind === "cjk" || latinMissing ? 100 : scaleFor(height(family), height(`"${theme}"`));
    const line = "The quick brown fox 0123";
    const letters = [..."iWm0."].map((letter) => width(family, letter));
    return {
      scale,
      hanMissing: missing(COMMON_HAN),
      latinMissing,
      wider: (width(family, line) * scale) / 100 / width(`"${theme}"`, line) - 1,
      monospaced: Math.max(...letters) - Math.min(...letters) < 1,
    };
  });
}

/** WOFF2 of one empty glyph that stands for every character up to U+2FFFF. */
const BLANK_FONT =
  "d09GMgABAAAAAAD4AAoAAAAAAlgAAACxAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAABmAAUAoUNAE2AiQDBgsGAAQgBTwHIBu/AfgfB7k59DZh40BYvonnP/e2c/Oyu7QmWxCeWUsZX4VVGNUUfzzoNM8XJKjC+feAa1V+fIgPsTZEBNiAw5JovFHVkqx0MsB9DMZcA2r4AAAM0JTgQtnDnW6g64IxN2n+CDgEl4BgaDMCGugICh3QQajsx94eEITt8z8e879TtcDv298tB+zZQ2kg1Jiohfq0JwCA1AKCpgQ0AAB0WwERBDQRJX1XNO1o1p/ePZlYAAA=";
let blank: Promise<string> | undefined;
/** A family that draws nothing for any character. */
const blankFamily = () =>
  (blank ??= (async () => {
    const bytes = Uint8Array.from(atob(BLANK_FONT), (letter) => letter.charCodeAt(0));
    const face = new FontFace("Penguin Check Blank", bytes);
    document.fonts.add(await face.load());
    return '"Penguin Check Blank"';
  })());

const CELL = 24;

/**
 * Counts the characters a font does not draw: with the blank font next in line, those leave their
 * place empty. What the system would draw them with can't be told from the font: it takes a
 * stand-in after the first family, and the font may itself be the stand-in.
 */
function missingFrom(
  pen: CanvasRenderingContext2D,
  family: string,
  none: string,
): (text: string) => number {
  return (text) => {
    const all = [...text];
    pen.canvas.width = CELL * all.length;
    pen.canvas.height = CELL;
    pen.font = `18px ${family}, ${none}`;
    all.forEach((letter, i) => pen.fillText(letter, i * CELL + 2, 18));
    const { data, width } = pen.getImageData(0, 0, pen.canvas.width, CELL);
    const drawn = new Set<number>();
    for (let at = 3; at < data.length; at += 4)
      if (data[at] !== 0) drawn.add(Math.floor((((at - 3) / 4) % width) / CELL));
    return all.length - drawn.size;
  };
}
