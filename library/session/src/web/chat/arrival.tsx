/**
 * A part of the conversation page that comes on screen as a whole: with the page, or once its
 * history is read. For its first two frames it carries `data-arriving`, under which a part that
 * fades in when a narrow row makes room for it (`motion-fit`) stands there at once instead.
 */
import { useLayoutEffect, useRef, type ComponentProps, type RefObject } from "react";

/** The mark on a part that has a root of its own; that root starts with `data-arriving=""`. */
export function useArrival(root: RefObject<HTMLElement | null>): void {
  // Runs again each time an `<Activity>` around it is shown. The mark is on the node, not in
  // state: it has to stand before the first style pass, and nothing here renders for it.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => el.removeAttribute("data-arriving"));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
      el.setAttribute("data-arriving", "");
    };
  }, [root]);
}

export function Arrival(props: Omit<ComponentProps<"div">, "ref">) {
  const root = useRef<HTMLDivElement>(null);
  useArrival(root);
  return <div ref={root} data-arriving="" {...props} />;
}
