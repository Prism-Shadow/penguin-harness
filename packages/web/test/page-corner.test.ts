/**
 * Where a panel in the page's corner stands (lib/page-corner.ts), on boxes in window coordinates.
 *
 * - Given a free corner, the panel stands in it, an edge away from the page's sides.
 * - Given a composer across the foot of the page, it stands above it; with a downloads window over
 *   the composer too, it stands above both.
 * - Given something in the way only further left or higher, the corner itself is kept.
 * - Given no space that holds the panel whole, it is told it does not fit and gets the tallest one.
 * - Given a page narrower than the panel, its width is the page's.
 * - Given docks beside the page, the corner is the page's, not the window's.
 */
import { describe, expect, it } from "vitest";
import { placeInPageCorner, type Box } from "../src/lib/page-corner";

const VIEW = { width: 1440, height: 900, edge: 16 };
const PAGE: Box = { left: 280, right: 1440, top: 48, bottom: 900 };
const PANEL = { width: 320, height: 300 };
const COMPOSER: Box = { left: 460, right: 1260, top: 780, bottom: 880 };

/** Where the panel ends up, as a box. */
function stand(area: Box, obstacles: Box[], size = PANEL, view = VIEW) {
  const corner = placeInPageCorner(area, obstacles, size, view);
  const right = view.width - corner.right;
  const bottom = view.height - corner.bottom;
  const width = Math.min(size.width, corner.maxWidth);
  const height = Math.min(size.height, corner.maxHeight);
  return { ...corner, box: { left: right - width, right, top: bottom - height, bottom } };
}
const covers = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const inside = (a: Box, b: Box) =>
  a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;

describe("the page's corner", () => {
  it("is the corner itself when nothing is there", () => {
    const { box, fits } = stand(PAGE, []);
    expect(fits).toBe(true);
    expect(box).toMatchObject({ right: 1424, bottom: 884 });
  });

  it("is above what the reader is working with", () => {
    const above = stand(PAGE, [COMPOSER]);
    expect(above.fits).toBe(true);
    expect(covers(above.box, COMPOSER)).toBe(false);
    const downloads: Box = { left: 1104, right: 1424, top: 560, bottom: 770 };
    const higher = stand(PAGE, [COMPOSER, downloads]);
    expect(higher.fits).toBe(true);
    expect(covers(higher.box, COMPOSER) || covers(higher.box, downloads)).toBe(false);
  });

  it("ignores what is beside it or well above it", () => {
    const beside: Box = { left: 300, right: 1000, top: 780, bottom: 880 };
    const high: Box = { left: 1104, right: 1424, top: 60, bottom: 200 };
    expect(stand(PAGE, [beside, high]).box).toEqual(stand(PAGE, []).box);
  });

  it("says when the panel does not fit, and gives it the tallest space", () => {
    const middle: Box = { left: 1000, right: 1424, top: 300, bottom: 700 };
    const placed = stand(PAGE, [middle, COMPOSER]);
    expect(placed.fits).toBe(false);
    expect(inside(placed.box, PAGE)).toBe(true);
    expect(covers(placed.box, middle)).toBe(false);
    expect(placed.box.bottom - placed.box.top).toBeGreaterThan(200);
  });

  it("takes a narrow page's width", () => {
    const phone: Box = { left: 0, right: 320, top: 48, bottom: 700 };
    const placed = stand(phone, [], PANEL, { width: 320, height: 700, edge: 16 });
    expect(inside(placed.box, phone)).toBe(true);
  });

  it("is the page's corner beside open docks", () => {
    const beside: Box = { ...PAGE, right: 900 };
    expect(stand(beside, []).box.right).toBeLessThan(900);
  });
});
