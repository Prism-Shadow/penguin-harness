/** Where an element lies on its sheet, whatever the scale of the canvas that holds the sheet. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** The middle. */
  x: number;
  y: number;
}

export function boxOf(element: HTMLElement, sheet: HTMLElement): Box {
  const { left, top, width, height } = element.getBoundingClientRect();
  const origin = sheet.getBoundingClientRect();
  const { a: scale } = new DOMMatrix(getComputedStyle(sheet.parentElement!).transform);
  const box = {
    left: (left - origin.left) / scale,
    top: (top - origin.top) / scale,
    right: (left + width - origin.left) / scale,
    bottom: (top + height - origin.top) / scale,
  };
  return { ...box, x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
}

/** A line ends this short of what it leads to. */
export const CLEAR = 7;
