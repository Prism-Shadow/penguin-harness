/**
 * The loop, playing by itself: it starts when it comes into view and pauses out of it. A pointer
 * on a platform, a tap there, or its name as a button hold it at that station.
 */
import { useEffect, useRef, useState } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { useVisibleActivity } from "../../lib/visible-activity";
import { preparePicture, stationAt } from "./picture";
import type { Picture } from "./picture";
import { NAMES } from "./plan";
import type { Name } from "./plan";
import { traceLoopStrings } from "./strings";
import { advance, momentAt, scoresHigher, startClock, STILLS } from "./time";
import type { Clock } from "./time";

export function LoopFigure() {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  const { ref: box, active } = useVisibleActivity<HTMLDivElement>();
  const still = usePrefersReducedMotion();
  const clock = useRef<Clock>(startClock());
  const picture = useRef<Picture | null>(null);
  const show = useRef(() => {});
  const [pinned, setPinned] = useState<Name | null>(null);
  const [pointed, setPointed] = useState<Name | null>(null);
  const hold = pinned ?? pointed;

  // One picture for each size and theme, and the words at their places in it.
  useEffect(() => {
    const host = box.current!;
    const [ground, life] = host.querySelectorAll("canvas");
    const tag = host.querySelector<HTMLElement>(".tl-version")!;
    const names = new Map(
      NAMES.map((name) => [name, host.querySelector<HTMLElement>(`[data-name="${name}"]`)!]),
    );
    show.current = () => {
      const { t, round, version } = clock.current;
      const at = picture.current?.draw(clock.current);
      if (!at) return;
      const { heat, grown } = momentAt(t, scoresHigher(round));
      const text = `v${version + (grown > 0.5 ? 1 : 0)}`;
      if (tag.textContent !== text) tag.textContent = text;
      const side = picture.current!.plan.tag > 0 ? "0" : "-100%";
      tag.style.transform = `translate(${at[0]}px, ${at[1]}px) translate(${side}, -50%)`;
      for (const [name, words] of names) {
        const button = words.querySelector("button")!;
        if (heat[name] > 0.5) button.setAttribute("aria-current", "step");
        else button.removeAttribute("aria-current");
      }
    };
    const prepare = () => {
      const dark = document.documentElement.classList.contains("dark");
      picture.current = preparePicture(ground!, life!, dark);
      if (!picture.current) return;
      const { view, words } = picture.current.plan;
      tag.style.fontSize = `${Math.max(14, Math.round(view.u * 0.34))}px`;
      for (const [name, element] of names) {
        const { x, y, align } = words[name];
        const shift = { left: "0", center: "-50%", right: "-100%" }[align];
        element.style.transform = `translate(${x}px, ${y}px) translateX(${shift})`;
        element.style.textAlign = align;
      }
      show.current();
    };
    const sized = new ResizeObserver(prepare);
    sized.observe(host);
    const themed = new MutationObserver(prepare);
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      sized.disconnect();
      themed.disconnect();
    };
  }, [box]);

  // Without motion: one finished picture, or the one of the station that is held.
  useEffect(() => {
    if (!still) return;
    const before = clock.current;
    clock.current = { ...startClock(), t: STILLS[hold ?? "evolve"], time: 1 };
    show.current();
    return () => {
      clock.current = before;
    };
  }, [still, hold]);

  useEffect(() => {
    if (still || !active) return;
    let frame = 0;
    let last: number | undefined;
    const run = (now: number) => {
      // After a pause or a busy moment it goes on from where it was.
      const seconds = Math.min(0.05, (now - (last ?? now)) / 1000);
      last = now;
      clock.current = advance(clock.current, seconds, hold);
      show.current();
      frame = requestAnimationFrame(run);
    };
    frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, [still, active, hold]);

  // A page that scrolls under a resting pointer holds nothing: only a pointer that moves does.
  const pointer = useRef<[number, number] | null>(null);
  const under = (event: React.MouseEvent) => {
    const edge = box.current!.getBoundingClientRect();
    const plan = picture.current?.plan;
    return plan ? stationAt(plan, event.clientX - edge.left, event.clientY - edge.top) : null;
  };
  return (
    <div
      ref={box}
      className="tl-figure"
      onPointerMove={(event) => {
        if (event.pointerType !== "mouse") return;
        const [x, y] = pointer.current ?? [event.clientX, event.clientY];
        pointer.current = [event.clientX, event.clientY];
        if (x !== event.clientX || y !== event.clientY) setPointed(under(event));
      }}
      onPointerLeave={() => {
        pointer.current = null;
        setPointed(null);
      }}
      onClick={(event) => {
        if ((event.target as Element).closest("button")) return;
        const name = under(event);
        setPinned((now) => (now === name ? null : name));
      }}
    >
      <canvas aria-hidden="true" />
      <canvas role="img" aria-label={T.figure} />
      <span className="tl-version" aria-hidden="true" />
      {NAMES.map((name) => (
        <div key={name} className="tl-name" data-name={name}>
          <h3>
            <button
              type="button"
              aria-pressed={hold === name}
              onClick={() => setPinned((now) => (now === name ? null : name))}
            >
              {T.steps[name].name}
            </button>
          </h3>
          <p className="tl-note">{T.steps[name].note}</p>
          <p className="tl-short">{T.steps[name].short}</p>
        </div>
      ))}
    </div>
  );
}
