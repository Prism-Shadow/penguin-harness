/**
 * A slider whose value is only shown while it is held can be let go of with nothing changed: Esc
 * does it, and so does a finger whose press turns out to scroll the page. The slider goes on
 * telling its value until the press ends, so its handlers ask `dropped` first.
 */
import { useRef } from "react";

export function useLetGo(rest: () => void) {
  /** The press now on the slider was given up: what it still says is not taken. */
  const dropped = useRef(false);
  const press = () => {
    dropped.current = false;
    const drop = () => {
      dropped.current = true;
      rest();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      drop();
    };
    const end = (event: PointerEvent) => {
      if (event.type === "pointercancel") drop();
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
  };
  return {
    dropped,
    /** For the element around the slider. */
    holding: {
      onPointerDownCapture: press,
      onKeyDownCapture: () => {
        dropped.current = false;
      },
    },
  };
}
