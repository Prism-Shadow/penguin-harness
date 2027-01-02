import { useEffect, useRef } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { NIGHT, PAPER } from "./palette";
import { paintGround, paintLife } from "./paint";
import { NAMES, tallPlan, widePlan } from "./plan";
import type { Plan } from "./plan";
import { traceLoopStrings } from "./strings";
import { momentAt, STILLS } from "./time";

/** Below this the loop stands upright. */
const WIDE = 720;

export function LoopFigure() {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = box.current!;
    const canvas = host.querySelector("canvas")!;
    const paint = () => {
      const [w, h] = [host.clientWidth, host.clientHeight];
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      const ctx = canvas.getContext("2d")!;
      const plan: Plan = w < WIDE ? tallPlan(w, h) : widePlan(w, h);
      const colours = document.documentElement.classList.contains("dark") ? NIGHT : PAPER;
      // Keyframes only, until the picture moves: `loopAt` is the moment to show.
      const at = (window as unknown as { loopAt?: [number, number] }).loopAt ?? [STILLS.review, 1];
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      paintGround(ctx, plan, colours);
      paintLife(ctx, plan, colours, {
        moment: momentAt(at[0]),
        time: at[0],
        version: at[1],
        font: getComputedStyle(host).fontFamily,
      });
      for (const name of NAMES) {
        const words = host.querySelector<HTMLElement>(`[data-name="${name}"]`)!;
        const { x, y, align } = plan.words[name];
        const shift = { left: "0", center: "-50%", right: "-100%" }[align];
        words.style.transform = `translate(${x}px, ${y}px) translateX(${shift})`;
        words.style.textAlign = align;
      }
    };
    const sized = new ResizeObserver(paint);
    sized.observe(host);
    const themed = new MutationObserver(paint);
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("loop-at", paint);
    return () => {
      sized.disconnect();
      themed.disconnect();
      window.removeEventListener("loop-at", paint);
    };
  }, [locale]);
  return (
    <div ref={box} className="tl-figure">
      <canvas role="img" aria-label={T.figure} />
      {NAMES.map((name) => (
        <div key={name} className="tl-name" data-name={name}>
          <h3>{T.steps[name].name}</h3>
          <p>{T.steps[name].note}</p>
        </div>
      ))}
    </div>
  );
}
