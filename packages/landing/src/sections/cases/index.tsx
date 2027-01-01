/**
 * Five things people hand to PenguinHarness, each as the workbench an Agent makes of it: a row of
 * pictures to choose from, and one window of the app in which the chosen one runs and can be used.
 *
 * Only that one is fetched and running, and only when the section is near; its picture stands until
 * then, and where it cannot run. While nobody has touched the section it goes on to the next case by
 * itself; a pointer that rests on it holds it. A further case is a folder in src/cases, its words
 * here and its pictures.
 */
import { Component, useEffect, useId, useRef, useState } from "react";
import type { ComponentType, KeyboardEvent, ReactNode } from "react";
import { useSiteLocale, useSiteTheme } from "@prismshadow/penguin-ui/site";
import { Recreate } from "../../components/recreate/recreate";
import { HomeSection } from "../../components/section";
import { Still } from "../../components/still";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { useMedia } from "../../lib/use-media";
import { assetOf, CASES, LOAD } from "./apps";
import type { CaseId, CaseProps } from "./apps";
import { picturesOf, SIZES } from "./pictures";
import { useCasesCopy } from "./strings";
import "./cases.css";

/** How long a case is shown before the next one: its own work, 8 s at most, and a look at it. */
const TURN_MS = 12_000;

const STEPS: Record<string, (at: number) => number> = {
  ArrowRight: (at) => at + 1,
  ArrowLeft: (at) => at - 1 + CASES.length,
  Home: () => 0,
  End: () => CASES.length - 1,
};

export function Cases() {
  const copy = useCasesCopy();
  const { locale } = useSiteLocale();
  const { dark } = useSiteTheme();
  const [chosen, setChosen] = useState<CaseId>(CASES[0]);
  const id = useId();
  const row = useRef<HTMLDivElement>(null);
  const still = usePrefersReducedMotion();
  const [active, setActive] = useState(false);
  /** The visitor has the section, or has the pointer on it. */
  const [touched, setTouched] = useState(false);
  const [held, setHeld] = useState(false);
  const touch = () => setTouched(true);

  const choose = (next: CaseId) => {
    setChosen(next);
    const tabs = row.current!;
    const tab = tabs.children[CASES.indexOf(next)] as HTMLElement;
    // On a phone the row runs off the edge: the chosen one comes to its middle.
    tabs.scrollTo({ left: tab.offsetLeft - (tabs.clientWidth - tab.offsetWidth) / 2 });
  };
  const own = active && !still && !touched && !held;
  useEffect(() => {
    if (!own) return;
    const next = CASES[(CASES.indexOf(chosen) + 1) % CASES.length]!;
    void LOAD[next]().catch(() => {});
    const timer = window.setTimeout(() => choose(next), TURN_MS);
    return () => window.clearTimeout(timer);
  }, [own, chosen]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    const next = step(CASES.indexOf(chosen)) % CASES.length;
    choose(CASES[next]!);
    (row.current!.children[next] as HTMLElement).focus({ preventScroll: true });
  };

  return (
    <HomeSection id="cases" title={copy.title}>
      <div
        onPointerDown={touch}
        onKeyDown={touch}
        onPointerEnter={(event) => setHeld(event.pointerType === "mouse")}
        onPointerLeave={() => setHeld(false)}
      >
        <div
          ref={row}
          role="tablist"
          aria-label={copy.title}
          className="case-row"
          onKeyDown={onKeyDown}
        >
          {CASES.map((one) => (
            <button
              key={one}
              type="button"
              role="tab"
              id={`${id}-${one}`}
              aria-selected={one === chosen}
              aria-controls={`${id}-window`}
              tabIndex={one === chosen ? 0 : -1}
              onClick={() => choose(one)}
            >
              <span className="case-small">
                <Still
                  src={picturesOf(one, locale, dark).small}
                  alt=""
                  width={440}
                  height={244}
                  loading="lazy"
                  decoding="async"
                />
              </span>
              <span className="case-name">
                {/* A line does not end in the middle of a word with a hyphen. */}
                {copy[one].name.split(/(\S+-\S+)/).map((part, i) =>
                  i % 2 ? (
                    <span key={i} className="whitespace-nowrap">
                      {part}
                    </span>
                  ) : (
                    part
                  ),
                )}
              </span>
            </button>
          ))}
        </div>
        <div id={`${id}-window`} role="tabpanel" aria-labelledby={`${id}-${chosen}`}>
          <Window
            key={`${chosen}-${locale}`}
            id={chosen}
            shows={copy[chosen].shows}
            active={active}
            onActive={setActive}
          />
          <Recreate key={chosen} id={chosen} />
        </div>
      </div>
    </HomeSection>
  );
}

/** A workbench that breaks leaves its picture, and the rest of the page as it is. */
class Guard extends Component<{ instead: ReactNode; children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  render() {
    return this.state.broken ? this.props.instead : this.props.children;
  }
}

/** The app's window with one workbench in it. */
function Window({
  id,
  shows,
  active,
  onActive,
}: {
  id: CaseId;
  shows: string;
  /** Enough of it is on the screen. */
  active: boolean;
  onActive: (change: (was: boolean) => boolean) => void;
}) {
  const { locale } = useSiteLocale();
  const { dark } = useSiteTheme();
  const still = usePrefersReducedMotion();
  const layout = useMedia("(max-width: 767.98px)") ? "phone" : "desktop";
  const pictures = picturesOf(id, locale, dark);
  const strip = pictures.strip(layout);
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [App, setApp] = useState<ComponentType<CaseProps> | null>(null);

  useEffect(() => {
    const coming = new IntersectionObserver(([entry]) => entry!.isIntersecting && setNear(true), {
      rootMargin: "800px 0px",
    });
    // It starts when enough of it is seen, and rests once it is as good as gone.
    let share = 0;
    const update = () => onActive((was) => !document.hidden && share >= (was ? 0.05 : 0.4));
    const seen = new IntersectionObserver(
      ([entry]) => {
        share = entry!.intersectionRatio;
        update();
      },
      { threshold: [0, 0.05, 0.4] },
    );
    coming.observe(box.current!);
    seen.observe(box.current!);
    document.addEventListener("visibilitychange", update);
    return () => {
      coming.disconnect();
      seen.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [onActive]);
  useEffect(() => {
    if (!near) return;
    let gone = false;
    // Not to be had: the picture stays.
    LOAD[id]().then(
      (made) => gone || setApp(() => made),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [near, id]);

  const picture = (
    <Still src={pictures.full(layout)} alt={shows} {...SIZES[layout]} decoding="async" />
  );
  return (
    <div className="case-window">
      <div className="case-strip" aria-hidden="true">
        <img src={strip.tab} alt="" />
        <img src={strip.buttons} alt="" />
      </div>
      <div ref={box} className="case-app">
        {App ? (
          <Guard instead={picture}>
            <App lang={locale} dark={dark} active={active} still={still} asset={assetOf(id)} />
          </Guard>
        ) : (
          picture
        )}
      </div>
    </div>
  );
}
