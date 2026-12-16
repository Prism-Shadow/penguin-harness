/**
 * The price line on a model card (card-price.ts): three per-million figures in the display
 * currency, read the way MMSP's model page reads them — the modality's full name before a price
 * that stands in for a text price of 0, and no more decimals than the price carries.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cardPriceLine } from "@prismshadow/penguin-library-model/web/models/card-price";
import { en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";

/** A speech-recognition model billed ¥0.78 an hour by the second, its seconds counted as audio prompt Tokens (USD per million, stored at 7 CNY/USD). */
const ASR = {
  cacheRead: 0,
  cacheWrite: 0,
  output: 0,
  audio: { cacheRead: 30.952381, cacheWrite: 30.952381 },
};
/** An image model billed ¥0.22 an image, each image counted as 1,000 image output Tokens. */
const IMAGE = { cacheRead: 0, cacheWrite: 0, output: 0, image: { output: 31.428571 } };
/** A web-search tool billed ¥0.005 a call. */
const SEARCH = { cacheRead: 0, cacheWrite: 0, output: 0, tool: { output: 0.000714286 } };

afterEach(() => setActiveStrings(zh));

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
