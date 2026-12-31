/**
 * One conversation from end to end: in the chat app a person uses, in PenguinHarness, and on the
 * model that answers it. The middle is a film of the app; the chat, the light on the wires and
 * the models follow its seconds (run.ts).
 *
 * It is finished in the first paint, and stays so under reduced motion and in print. Only a figure
 * still below the screen starts from the beginning, plays once when it comes into view, and stays
 * as it ends.
 */
import { useCallback, useEffect, useState } from "react";
import { useOptionalSiteTheme } from "@prismshadow/penguin-ui/site";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { useWidth } from "../../lib/use-width";
import { useVisibleActivity } from "../../lib/visible-activity";
import { ChatWindow } from "./chat-window";
import { ConversationFilm } from "./conversation-film";
import { ModelWire, ChatWire } from "./wires";
import { Specs, VendorList } from "./model-panel";
import { MODELS_IN_USE } from "./models";
import { LAST, lightAt, modelInUse, momentAt } from "./run";
import { adaptersStrings } from "./strings";
import "./adapters.css";

/** Below this the figure stands on its end: chat, app, models. */
const ACROSS_FROM = 940;

export function AdaptersCanvas({ locale, held }: { locale: SiteLocale; held: boolean }) {
  const s = adaptersStrings(locale);
  const dark = useOptionalSiteTheme()?.dark ?? false;
  const reduced = usePrefersReducedMotion();
  const { ref: box, width } = useWidth<HTMLDivElement>(
    typeof window === "undefined" ? 1136 : Math.min(1136, window.innerWidth - 40),
  );
  const down = width < ACROSS_FROM;
  // The film's own middle decides: it starts once the conversation can be read.
  const { ref: middle, active } = useVisibleActivity<HTMLDivElement>();
  const [state, setState] = useState<"waiting" | "playing" | "finished">("finished");
  const [moment, setMoment] = useState(LAST);

  useEffect(() => {
    const top = middle.current?.getBoundingClientRect().top ?? 0;
    if (reduced || top < window.innerHeight) return;
    setState("waiting");
    setMoment(-1);
    return () => {
      setState("finished");
      setMoment(LAST);
    };
  }, [reduced, middle]);
  useEffect(() => {
    if (state === "waiting" && active) setState("playing");
  }, [state, active]);

  const onTime = useCallback((seconds: number) => setMoment(momentAt(seconds)), []);
  const onEnd = useCallback(() => {
    setState("finished");
    setMoment(LAST);
  }, []);

  const light = state === "playing" ? lightAt(moment) : null;
  const inUse = MODELS_IN_USE[modelInUse(moment)];
  return (
    <div ref={box}>
      <div className="adapt" data-down={down} role="group" aria-label={s.picture}>
        <h3 className="look-subtitle">{s.chatLine}</h3>
        {!down && <h3 className="look-subtitle">{s.modelLine}</h3>}
        <ChatWindow s={s} first={locale === "zh" ? "feishu" : "telegram"} moment={moment} />
        <ChatWire down={down} light={light?.wire === "chat" ? light.forth : null} moment={moment} />
        <div className="adapt-app">
          <ConversationFilm
            locale={locale}
            dark={dark}
            layout={down ? "phone" : "desktop"}
            alt={s.film}
            state={state}
            playing={active && !held}
            onTime={onTime}
            onEnd={onEnd}
          />
          <span ref={middle} className="adapt-middle" />
        </div>
        <ModelWire
          down={down}
          light={light?.wire === "model" ? light.forth : null}
          moment={moment}
          vendor={inUse.vendor}
          drawn={state === "playing"}
        />
        <div className="adapt-models">
          <VendorList s={s} inUse={inUse} />
          {down && <h3 className="look-subtitle">{s.modelLine}</h3>}
          <Specs s={s} inUse={inUse} />
        </div>
      </div>
      <p className="look-note adapt-note">{s.demo}</p>
    </div>
  );
}
