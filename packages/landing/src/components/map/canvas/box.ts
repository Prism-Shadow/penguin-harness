/** Where an element lies on its sheet, whatever the sheet's scale. */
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
  let left = 0;
  let top = 0;
  for (
    let at: HTMLElement | null = element;
    at && at !== sheet;
    at = at.offsetParent as HTMLElement | null
  ) {
    left += at.offsetLeft;
    top += at.offsetTop;
  }
  const { offsetWidth: width, offsetHeight: height } = element;
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    x: left + width / 2,
    y: top + height / 2,
  };
}

/** A line ends this short of what it leads to. */
export const CLEAR = 7;
