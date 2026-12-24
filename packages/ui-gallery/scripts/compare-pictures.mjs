/**
 * How far two pictures of one page are apart: what the picture check fails on
 * (check-pictures.mjs), and what its deliberate faults are measured with
 * (e2e/kit-snapshots.spec.mjs).
 *
 * Six numbers come out. Two say how far the colours are apart, 0 to 255, once averaged over cells
 * of 8 CSS px, so that a line of text a pixel lower hardly counts. A cell counts as changed by how
 * far it lies outside the colours of its counterpart and that one's neighbours to the left and
 * right: text may run a few pixels ahead or behind.
 *
 * - `region`: the mean of the worst stretch of 48 × 24 px, about a word of text or a small button.
 * - `mean`: that of the whole picture, for a plane that took another colour, too faint to stand out
 *   anywhere.
 *
 * An icon is too small for the first and too little for the second, and neither sees a column moved
 * by 8 px. So two more ask whether what one picture shows is in the other at all, 0 to 255 again:
 *
 * - `start`: something begins there after a blank stretch along the line (the first letter of a
 *   text, an icon, the edge of a box), and the other picture is blank in that place.
 * - `line`: a straight line of 64 px or more, however faint, and the other has none there.
 *
 * And what is still there may look different: an icon in another colour, a heading no longer bold.
 *
 * - `pixels`: how many, in CSS px, have a colour that the other picture has neither in that place
 *   nor a pixel beside it.
 *
 * The last asks for no eye, since a page that nothing has changed is drawn alike to the last level:
 *
 * - `faint`: how many, in CSS px, have another colour in that place at all, by more than 2 levels: the
 *   cards' hairlines gone on a dark page, or one card a shade lighter.
 */

/** The WebP quality of the pictures for people to look at. */
const QUALITY = 0.74;

const CELL = 8;
const REGION = { cols: 6, rows: 3 };

/** In CSS px, and colours from 0 to 255. */
const START = {
  // Rows are read in bands of 8, a line of text being two or three.
  band: 8,
  // Blank before it: more than a letter's space.
  gap: 4,
  // How far off it may begin in the other picture, sideways and up or down.
  aside: 4,
  above: 2,
  // A ground that changes a little along the line is still blank.
  blank: 12,
  // What is left in the other picture counts this many times: a letter drawn thinner is no loss.
  left: 2,
};
const LINE = { length: 64, even: 12, left: 3 };
const PIXELS = { colour: 16, aside: 1 };
const FAINT = 2;

/**
 * From one runner of Kit Checks to another an unchanged page comes out at 0. The faintest faults of
 * picture-breaks.mjs, in `pixels`: two words of quiet text at half their contrast 22, a small icon in
 * another colour 40. (24 December 2026)
 *
 * What stays below: a change of 2 levels or less, but for one of a large part of the page, and one
 * of a few pixels.
 */
const LIMITS = { region: 6, mean: 0.5, start: 12, line: 4, pixels: 12, faint: 64 };

/** The limits for a page: `view` is a name of still-picture.mjs's `VIEWS`, `id` a surface's. */
export function limitsFor(view, id) {
  // On Linux the browser draws this page in one of two ways, by chance (4 loads of 40), with every
  // element in the same place: `pixels` up to 17 between them, and an unknown number of `faint`.
  if (view === "phone" && id === "chat-approval") return { ...LIMITS, pixels: 18, faint: Infinity };
  return LIMITS;
}

/** The numbers over their limits, by name; none when the two may be the same page. */
export function overLimits(drift, limits) {
  return Object.keys(limits).filter((name) => drift[name] > limits[name]);
}

/** The numbers in words, with where they are. */
export function tellDrift(drift) {
  const tell = (name) => {
    const value = drift[name].toFixed(name === "mean" ? 2 : 1);
    return drift.at[name] ? `${name} ${value} at ${drift.at[name].join(",")}` : `${name} ${value}`;
  };
  return Object.keys(LIMITS).map(tell).join(", ");
}

/**
 * A picture as a WebP a fifth of its size, encoded in `page`, any page: to look at, never to compare.
 * One icon changed there changes thousands of pixels round it, by up to 43 levels.
 */
export async function toWebp(page, picture) {
  const url = await page.evaluate(
    async ({ source, quality }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [image.width, image.height];
      canvas.getContext("2d").drawImage(image, 0, 0);
      return canvas.toDataURL("image/webp", quality);
    },
    { source: `data:image/png;base64,${picture.toString("base64")}`, quality: QUALITY },
  );
  return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
}

/**
 * Compares two screenshots in `page`, any page: they are decoded and read there. `scale` is
 * device pixels to a CSS pixel. Beside the six numbers, `box` is the part that differs, in CSS px
 * from the left and the top: `[x, y, width, height]`. Null when the sizes differ.
 */
export async function comparePictures(page, before, after, scale) {
  // As good as every page that nothing has changed.
  if (before.equals(after))
    return { region: 0, mean: 0, start: 0, line: 0, pixels: 0, faint: 0, at: {}, box: null };
  return page.evaluate(
    async ({ sources, scale, CELL, REGION, START, LINE, PIXELS, FAINT }) => {
      const read = async (source) => {
        const image = new Image();
        image.src = source;
        await image.decode();
        const { width, height } = image;
        const canvas = new OffscreenCanvas(width, height);
        const g = canvas.getContext("2d", { willReadFrequently: true });
        g.drawImage(image, 0, 0);
        return { width, height, data: g.getImageData(0, 0, width, height).data };
      };
      const [a, b] = await Promise.all(sources.map(read));
      if (a.width !== b.width || a.height !== b.height) return null;
      const found = { region: 0, mean: 0, start: 0, line: 0, pixels: 0, faint: 0, at: {} };
      for (const name of ["region", "start", "line", "pixels", "faint"]) found.at[name] = [0, 0];

      // Where they differ to the eye; if nowhere, where they differ at all.
      const differs = (by) => {
        let [left, top, right, bottom] = [Infinity, Infinity, -1, -1];
        for (let i = 0; i < a.data.length; i++) {
          if (Math.abs(a.data[i] - b.data[i]) <= by) continue;
          const pixel = i >> 2;
          const [x, y] = [pixel % a.width, Math.floor(pixel / a.width)];
          if (x < left) left = x;
          if (x > right) right = x;
          if (y < top) top = y;
          if (y > bottom) bottom = y;
        }
        if (right < 0) return null;
        return [left, top, right + 1 - left, bottom + 1 - top].map((v) => Math.round(v / scale));
      };
      found.box = differs(PIXELS.colour) ?? differs(FAINT) ?? differs(0);

      const width = Math.floor(a.width / scale);
      const height = Math.floor(a.height / scale);
      const cols = Math.ceil(width / CELL);
      const rows = Math.ceil(height / CELL);

      const cells = ({ width, height, data }) => {
        const step = CELL * scale;
        const colour = new Float64Array(cols * rows * 3);
        const count = new Float64Array(cols * rows);
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const at = Math.floor(y / step) * cols + Math.floor(x / step);
            const pixel = (y * width + x) * 4;
            for (let c = 0; c < 3; c++) colour[at * 3 + c] += data[pixel + c];
            count[at]++;
          }
        return colour.map((v, i) => v / count[Math.floor(i / 3)]);
      };
      const [ours, theirs] = [cells(a), cells(b)];
      // How far a cell of `one` lies outside what the same cell of `other` and its neighbours span.
      const outside = (one, other, x, y) => {
        let worst = 0;
        for (let c = 0; c < 3; c++) {
          const span = [x - 1, x, x + 1]
            .filter((at) => at >= 0 && at < cols)
            .map((at) => other[(y * cols + at) * 3 + c]);
          const value = one[(y * cols + x) * 3 + c];
          worst = Math.max(worst, Math.min(...span) - value, value - Math.max(...span));
        }
        return worst;
      };
      // Sums over the rectangle from the corner to each cell, so a region's sum is four look-ups.
      const sums = new Float64Array((cols + 1) * (rows + 1));
      const sum = (x, y) => sums[y * (cols + 1) + x];
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          const gap = Math.max(outside(ours, theirs, x, y), outside(theirs, ours, x, y));
          sums[(y + 1) * (cols + 1) + x + 1] = gap + sum(x, y + 1) + sum(x + 1, y) - sum(x, y);
        }
      found.mean = sum(cols, rows) / (cols * rows);
      const keep = (name, value, at) => {
        if (value <= found[name]) return;
        found[name] = value;
        found.at[name] = at;
      };
      for (let y = 0; y + REGION.rows <= rows; y++)
        for (let x = 0; x + REGION.cols <= cols; x++) {
          const [right, below] = [x + REGION.cols, y + REGION.rows];
          const total = sum(right, below) - sum(right, y) - sum(x, below) + sum(x, y);
          keep("region", total / (REGION.cols * REGION.rows), [x * CELL, y * CELL]);
        }

      /** Counts them; `at` is the first one, read line by line. */
      const recoloured = ({ data: one, width, height }, { data: other }) => {
        const far = (p, q) =>
          Math.abs(one[p] - other[q]) > PIXELS.colour ||
          Math.abs(one[p + 1] - other[q + 1]) > PIXELS.colour ||
          Math.abs(one[p + 2] - other[q + 2]) > PIXELS.colour;
        const aside = PIXELS.aside * scale;
        const near = (x, y) => {
          const pixel = (y * width + x) * 4;
          for (let v = Math.max(0, y - aside); v <= Math.min(height - 1, y + aside); v++)
            for (let u = Math.max(0, x - aside); u <= Math.min(width - 1, x + aside); u++)
              if (!far(pixel, (v * width + u) * 4)) return true;
          return false;
        };
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const pixel = (y * width + x) * 4;
            if (!far(pixel, pixel) || near(x, y)) continue;
            if (found.pixels === 0) found.at.pixels = [x, y].map((v) => Math.floor(v / scale));
            found.pixels += 1 / scale ** 2;
          }
      };
      recoloured(a, b);
      recoloured(b, a);
      for (let i = 0; i < a.data.length; i += 4) {
        if (![0, 1, 2].some((c) => Math.abs(a.data[i + c] - b.data[i + c]) > FAINT)) continue;
        const [x, y] = [(i / 4) % a.width, Math.floor(i / 4 / a.width)];
        if (found.faint === 0) found.at.faint = [x, y].map((v) => Math.floor(v / scale));
        found.faint += 1 / scale ** 2;
      }

      // The brightness of each CSS pixel; turned, a column is a row.
      const plane = ({ width: across, data }) => {
        const light = new Float32Array(width * height);
        for (let y = 0; y < height * scale; y++)
          for (let x = 0; x < width * scale; x++) {
            const at = (y * across + x) * 4;
            light[Math.floor(y / scale) * width + Math.floor(x / scale)] +=
              (0.299 * data[at] + 0.587 * data[at + 1] + 0.114 * data[at + 2]) / scale ** 2;
          }
        return { light, width, height };
      };
      const turned = ({ light, width, height }) => ({
        light: light.map((_, i) => light[(i % height) * width + Math.floor(i / height)]),
        width: height,
        height: width,
      });

      /** How far the brightness of a row ranges from `from` up to `to`. */
      const range = ({ light, width }, y, from, to) => {
        let [low, high] = [255, 0];
        for (let x = Math.max(0, from); x < Math.min(width, to); x++) {
          const value = light[y * width + x];
          if (value < low) low = value;
          if (value > high) high = value;
        }
        return Math.max(0, high - low);
      };
      const starts = (one, other) => {
        const { light, width, height } = one;
        for (let top = 0; top < height; top += START.band) {
          const end = Math.min(height, top + START.band);
          for (let x = START.gap; x < width - 2; x++) {
            let step = 0;
            for (let y = top; y < end; y++) {
              const before = light[y * width + x - 1];
              for (let k = 0; k < 3; k++)
                step = Math.max(step, Math.abs(light[y * width + x + k] - before));
            }
            if (step <= found.start) continue;
            let blank = 0;
            for (let y = top; y < end && blank <= START.blank; y++)
              blank = Math.max(blank, range(one, y, x - START.gap, x));
            if (blank > START.blank) continue;
            let left = 0;
            const [from, to] = [x - START.aside - 1, x + START.aside + 2];
            for (
              let y = Math.max(0, top - START.above);
              y < Math.min(height, end + START.above);
              y++
            )
              left = Math.max(left, range(other, y, from, to));
            keep("start", step - START.left * left, [x, top]);
          }
        }
      };

      /** How far each row stands off the rows round it, over `LINE.length` px from every 8th on. */
      const lineAt = ({ light, width }) => {
        const mean = new Map();
        return (x, y) => {
          const over = (y) => {
            const at = y * width + x;
            if (!mean.has(at)) {
              let sum = 0;
              for (let k = 0; k < LINE.length; k++) sum += light[at + k];
              mean.set(at, sum / LINE.length);
            }
            return mean.get(at);
          };
          return Math.abs(over(y) - (over(y - 3) + over(y - 2) + over(y + 2) + over(y + 3)) / 4);
        };
      };
      const lines = (one, other, place) => {
        const { width, height } = one;
        const [here, there] = [lineAt(one), lineAt(other)];
        const spread = new Map();
        const even = (x, y) => {
          const at = y * width + x;
          if (!spread.has(at)) spread.set(at, range(one, y, x, x + LINE.length) <= LINE.even);
          return spread.get(at);
        };
        for (let y = 4; y < height - 4; y++)
          for (let x = 0; x + LINE.length <= width; x += CELL) {
            const off = here(x, y);
            if (off <= found.line) continue;
            if (![-3, -2, -1, 0, 1, 2, 3].every((k) => even(x, y + k))) continue;
            const left = Math.max(there(x, y - 1), there(x, y), there(x, y + 1));
            keep("line", off - LINE.left * left, place(x, y));
          }
      };
      const [one, other] = [plane(a), plane(b)];
      starts(one, other);
      starts(other, one);
      lines(one, other, (x, y) => [x, y]);
      lines(other, one, (x, y) => [x, y]);
      const [upright, others] = [turned(one), turned(other)];
      lines(upright, others, (y, x) => [x, y]);
      lines(others, upright, (y, x) => [x, y]);
      return found;
    },
    {
      sources: [before, after].map(
        (picture) => `data:image/png;base64,${picture.toString("base64")}`,
      ),
      scale,
      CELL,
      REGION,
      START,
      LINE,
      PIXELS,
      FAINT,
    },
  );
}
