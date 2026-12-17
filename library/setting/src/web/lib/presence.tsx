/**
 * Presence for a part of a settings page that comes and goes in place (DESIGN.md §Motion): a
 * batch bar while rows are chosen, a warning while a machine is unreachable. It fades in on
 * effects.default and opens on its height on spatial.default, so what is under it glides down
 * instead of jumping; leaving, it fades out on effects.fast and closes on spatial.fast, and stays
 * drawn (with what it last showed) until it has. Under reduced motion only the fades stay. The
 * first render never animates. Built on the same token timing as `swap-fade.ts`.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { fadeIn, fadeOut, heightTween } from "./swap-fade";

export function Presence({
  show,
  className,
  children,
}: {
  show: boolean;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(show);
  if (show && !mounted) setMounted(true);
  // What it showed last while shown: a leaving bar keeps its words until it has gone.
  const last = useRef(children);
  if (show) last.current = children;
  const first = useRef(true);
  const running = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    const isFirst = first.current;
    first.current = false;
    for (const a of running.current) a.cancel();
    running.current = [];
    const el = ref.current;
    if (show) {
      if (isFirst || !el) return;
      running.current = [fadeIn(el), heightTween(el, false)].filter((a) => a !== undefined);
      return;
    }
    if (!mounted) return;
    const anims = el ? [fadeOut(el), heightTween(el, true)].filter((a) => a !== undefined) : [];
    running.current = anims;
    if (anims.length === 0) {
      setMounted(false);
      return;
    }
    let current = true;
    void Promise.all(anims.map((a) => a.finished)).then(
      () => {
        if (current) setMounted(false);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [show, mounted]);
  if (!mounted) return null;
  return (
    <div ref={ref} className={className}>
      {show ? children : last.current}
    </div>
  );
}
