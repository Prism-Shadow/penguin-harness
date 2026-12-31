/**
 * The rounded edge a box is cut by where it stands, as a `clip-path` of its own. A box put back
 * over its old place to fade out is fixed, and nothing around it cuts a fixed box: without this
 * its square corners show over the content card's round ones. Read it before the box is removed;
 * "none" where no rounded box around it hides what overflows.
 */
export function leavingClip(el: HTMLElement): string {
  const box = el.getBoundingClientRect();
  for (let around = el.parentElement; around !== null; around = around.parentElement) {
    const style = getComputedStyle(around);
    if (style.overflowX === "visible") continue;
    const corners = [
      style.borderTopLeftRadius,
      style.borderTopRightRadius,
      style.borderBottomRightRadius,
      style.borderBottomLeftRadius,
    ];
    if (corners.every((corner) => !(parseFloat(corner) > 0))) continue;
    const edge = around.getBoundingClientRect();
    const inset = [
      edge.top - box.top,
      box.right - edge.right,
      box.bottom - edge.bottom,
      edge.left - box.left,
    ];
    return `inset(${inset.map((side) => `${side}px`).join(" ")} round ${corners.join(" ")})`;
  }
  return "none";
}
