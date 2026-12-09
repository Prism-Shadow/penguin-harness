/**
 * Path builders for the app icon artwork (`app-art.ts`), on its 48-unit grid. Every drawing is a
 * few plain primitives — rounded rectangles, circles, rings, polygons and open strokes — so a
 * layer is read as a shape, not as a traced outline, and its geometry stays exact: the same
 * corner on every rectangle of one size, true circles, straight edges.
 *
 * Every closed shape winds clockwise, and a ring's hole counter-clockwise, so the nonzero fill
 * rule unions the shapes of one layer and cuts only the holes a ring asks for.
 */

/** A number written with at most two decimals, so a path reads as its geometry. */
function n(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** A rectangle at (x, y), `w` by `h`, with corner radius `r` (clamped to half the short side). */
export function rect(x: number, y: number, w: number, h: number, r = 0): string {
  const k = Math.min(r, w / 2, h / 2);
  if (k <= 0) return `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`;
  const arc = (dx: number, dy: number) => `a${n(k)} ${n(k)} 0 0 1 ${n(dx)} ${n(dy)}`;
  return (
    `M${n(x + k)} ${n(y)}h${n(w - 2 * k)}${arc(k, k)}v${n(h - 2 * k)}${arc(-k, k)}` +
    `h${n(-(w - 2 * k))}${arc(-k, -k)}v${n(-(h - 2 * k))}${arc(k, -k)}Z`
  );
}

/** A circle at (cx, cy) of radius r, clockwise. */
export function circle(cx: number, cy: number, r: number): string {
  return `M${n(cx - r)} ${n(cy)}a${n(r)} ${n(r)} 0 1 1 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 1 ${n(-2 * r)} 0Z`;
}

/** An ellipse at (cx, cy) with radii rx and ry, clockwise. */
export function ellipse(cx: number, cy: number, rx: number, ry: number): string {
  return `M${n(cx - rx)} ${n(cy)}a${n(rx)} ${n(ry)} 0 1 1 ${n(2 * rx)} 0a${n(rx)} ${n(ry)} 0 1 1 ${n(-2 * rx)} 0Z`;
}

/** A ring at (cx, cy): outer radius r, band `w` wide — the hole wound the other way. */
export function ring(cx: number, cy: number, r: number, w: number): string {
  const q = r - w;
  return (
    circle(cx, cy, r) +
    `M${n(cx - q)} ${n(cy)}a${n(q)} ${n(q)} 0 1 0 ${n(2 * q)} 0a${n(q)} ${n(q)} 0 1 0 ${n(-2 * q)} 0Z`
  );
}

/** A closed polygon through the points, given as x, y pairs. */
export function poly(...points: number[]): string {
  let d = "";
  for (let i = 0; i + 1 < points.length; i += 2)
    d += `${i === 0 ? "M" : "L"}${n(points[i]!)} ${n(points[i + 1]!)}`;
  return `${d}Z`;
}

/** An open polyline through the points, for a stroked layer. */
export function polyline(...points: number[]): string {
  let d = "";
  for (let i = 0; i + 1 < points.length; i += 2)
    d += `${i === 0 ? "M" : "L"}${n(points[i]!)} ${n(points[i + 1]!)}`;
  return d;
}

/** A four-pointed spark at (cx, cy), `r` from the centre to a point: the mark of AI work. */
export function spark(cx: number, cy: number, r: number): string {
  const k = r * 0.22;
  return (
    `M${n(cx)} ${n(cy - r)}Q${n(cx + k)} ${n(cy - k)} ${n(cx + r)} ${n(cy)}` +
    `Q${n(cx + k)} ${n(cy + k)} ${n(cx)} ${n(cy + r)}Q${n(cx - k)} ${n(cy + k)} ${n(cx - r)} ${n(cy)}` +
    `Q${n(cx - k)} ${n(cy - k)} ${n(cx)} ${n(cy - r)}Z`
  );
}

/**
 * A rectangle `w` by `h` with corner radius `r`, centred on (cx, cy) and turned `deg` degrees
 * clockwise: a tilted card, a lifted block.
 */
export function turnedRect(
  cx: number,
  cy: number,
  w: number,
  h: number,
  r: number,
  deg: number,
): string {
  const k = Math.min(r, w / 2, h / 2);
  const a = (deg * Math.PI) / 180;
  const at = (x: number, y: number) =>
    `${n(cx + x * Math.cos(a) - y * Math.sin(a))} ${n(cy + x * Math.sin(a) + y * Math.cos(a))}`;
  const x = w / 2;
  const y = h / 2;
  const arc = (px: number, py: number) => `A${n(k)} ${n(k)} 0 0 1 ${at(px, py)}`;
  return (
    `M${at(-x + k, -y)}L${at(x - k, -y)}${arc(x, -y + k)}L${at(x, y - k)}${arc(x - k, y)}` +
    `L${at(-x + k, y)}${arc(-x, y - k)}L${at(-x, -y + k)}${arc(-x + k, -y)}Z`
  );
}

/** A shield, its top edge at `top` and its point at `bottom`, `w` wide, centred on x = 24. */
export function shield(top: number, bottom: number, w: number): string {
  const l = 24 - w / 2;
  const r = 24 + w / 2;
  const shoulder = top + (bottom - top) * 0.15;
  const waist = top + (bottom - top) * 0.47;
  return (
    `M24 ${n(top)}L${n(r)} ${n(shoulder)}V${n(waist)}` +
    `C${n(r)} ${n(waist + (bottom - waist) * 0.62)} ${n(24 + w * 0.2)} ${n(bottom - 2.5)} 24 ${n(bottom)}` +
    `C${n(24 - w * 0.2)} ${n(bottom - 2.5)} ${n(l)} ${n(waist + (bottom - waist) * 0.62)} ${n(l)} ${n(waist)}` +
    `V${n(shoulder)}Z`
  );
}

/** The left half of `shield`: its lit side. */
export function shieldLeft(top: number, bottom: number, w: number): string {
  const l = 24 - w / 2;
  const shoulder = top + (bottom - top) * 0.15;
  const waist = top + (bottom - top) * 0.47;
  return (
    `M24 ${n(top)}V${n(bottom)}` +
    `C${n(24 - w * 0.2)} ${n(bottom - 2.5)} ${n(l)} ${n(waist + (bottom - waist) * 0.62)} ${n(l)} ${n(waist)}` +
    `V${n(shoulder)}Z`
  );
}
