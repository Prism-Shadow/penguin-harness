/**
 * The price line on a model card (card-price.ts): three per-million figures in the display
 * currency, read the way MMSP's model page reads them — an image model's output at the price of
 * its images, the modality's full name before a price that stands in for a text price, and no more
 * decimals than the price carries — and the hover note that lists the row's modality prices only
 * where it adds to that line.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  cardPriceText,
  cardPriceNote,
} from "@prismshadow/penguin-library-model/web/models/card-price";
import { cardPriceSlot, en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";

/** A speech-recognition model billed ¥0.78 an hour by the second, its seconds counted as audio prompt Tokens (USD per million, stored at 7 CNY/USD). */
const ASR = {
  cacheRead: 0,
  cacheWrite: 0,
  output: 0,
  audio: { cacheRead: 30.952381, cacheWrite: 30.952381 },
};
/** An image model billed ¥0.22 an image, each image counted as 1,000 image output Tokens. */
const IMAGE = { cacheRead: 0, cacheWrite: 0, output: 0, image: { output: 31.428571 } };
/** Nano Banana 3: $30 per million image Tokens, $7.50 for its thoughts and text. */
const BANANA = { cacheRead: 1.5, cacheWrite: 1.5, output: 7.5, image: { output: 30 } };
/** A web-search tool billed ¥0.005 a call. */
const SEARCH = { cacheRead: 0, cacheWrite: 0, output: 0, tool: { output: 0.000714286 } };

afterEach(() => setActiveStrings(zh));

/** What a model costs, bucket by bucket. */
const cardPriceLine = (rates: Parameters<typeof cardPriceSlot>[0], currency: "CNY" | "USD") =>
  (["cacheRead", "cacheWrite", "output"] as const)
    .map((bucket) => cardPriceText(cardPriceSlot(rates, bucket), currency))
    .join(" / ");

describe("a model card's price line", () => {
  it("names an audio model's modality in full and prints its per-million price to the cent", () => {
    expect(cardPriceLine(ASR, "CNY")).toBe("音频 ¥216.67 / 音频 ¥216.67 / ¥0");
    setActiveStrings(en);
    expect(cardPriceLine(ASR, "USD")).toBe("audio $30.95 / audio $30.95 / $0");
  });

  it("names an image model's modality in full on the output it bills", () => {
    expect(cardPriceLine(IMAGE, "CNY")).toBe("¥0 / ¥0 / 图像 ¥220");
    setActiveStrings(en);
    expect(cardPriceLine(IMAGE, "USD")).toBe("$0 / $0 / image $31.43");
  });

  it("prices an image model that also bills text output by its images", () => {
    expect(cardPriceLine(BANANA, "CNY")).toBe("¥10.5 / ¥10.5 / 图像 ¥210");
    setActiveStrings(en);
    expect(cardPriceLine(BANANA, "USD")).toBe("$1.5 / $1.5 / image $30");
  });

  it("prints a text model's prices with two decimals from 1 up and three significant digits below", () => {
    const text = { cacheRead: 0.042, cacheWrite: 0.834, output: 2.501 };
    expect(cardPriceLine(text, "USD")).toBe("$0.042 / $0.834 / $2.5");
    // A CNY list price stored in USD comes back as the vendor's own figure.
    const cny = { cacheRead: 0.005714, cacheWrite: 0.285714, output: 1.142857 };
    expect(cardPriceLine(cny, "CNY")).toBe("¥0.04 / ¥2 / ¥8");
  });

  it("prices a billed call per call", () => {
    expect(cardPriceLine(SEARCH, "CNY")).toBe("¥0 / ¥0 / ¥0.005/次");
    setActiveStrings(en);
    expect(cardPriceLine(SEARCH, "USD")).toBe("$0 / $0 / $0.000714/call");
  });
});

describe("the hover note on a model card's price line", () => {
  it("is left off a search tool whose only price, per call, is already on the line", () => {
    expect(cardPriceNote(SEARCH, "CNY")).toBeUndefined();
    setActiveStrings(en);
    expect(cardPriceNote(SEARCH, "USD")).toBeUndefined();
  });

  it("is left off a speech model and an image model whose modality prices the line already shows", () => {
    expect(cardPriceNote(ASR, "CNY")).toBeUndefined();
    expect(cardPriceNote(IMAGE, "CNY")).toBeUndefined();
    // Image input and output both stand in for text prices of 0, so both are on the line.
    const imageInOut = { ...IMAGE, image: { cacheWrite: 1.428571, output: 31.428571 } };
    expect(cardPriceLine(imageInOut, "CNY")).toBe("¥0 / 图像 ¥10 / 图像 ¥220");
    expect(cardPriceNote(imageInOut, "CNY")).toBeUndefined();
  });

  it("lists the modality prices of a chat model whose line shows only its text prices", () => {
    const voiceChat = {
      cacheRead: 0.1,
      cacheWrite: 1,
      output: 4,
      audio: { cacheRead: 0.3, cacheWrite: 3 },
    };
    expect(cardPriceLine(voiceChat, "CNY")).toBe("¥0.7 / ¥7 / ¥28");
    expect(cardPriceNote(voiceChat, "CNY")).toBe("音频：缓存命中 ¥2.1 · 缓存未命中 ¥21");
    setActiveStrings(en);
    expect(cardPriceNote(voiceChat, "USD")).toBe("Audio: Cache read $0.3 · Cache write $3");
  });

  it("keeps the text output price the line gave up for the image price", () => {
    expect(cardPriceNote(BANANA, "CNY")).toBe("文本：输出 ¥52.5；图像：输出 ¥210");
    setActiveStrings(en);
    expect(cardPriceNote(BANANA, "USD")).toBe("Text: Output $7.5; Image: Output $30");
  });

  it("lists every modality price once one of them is not on the line", () => {
    // The output slot shows the image price; the video price behind it is only in the note.
    const imageAndVideo = { ...IMAGE, video: { output: 100 } };
    expect(cardPriceLine(imageAndVideo, "CNY")).toBe("¥0 / ¥0 / 图像 ¥220");
    expect(cardPriceNote(imageAndVideo, "CNY")).toBe("图像：输出 ¥220；视频：输出 ¥700");
  });
});
