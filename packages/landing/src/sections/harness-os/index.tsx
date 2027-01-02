/**
 * Harness OS: Vibe Coding as it happens in the app. The film is the app itself; the game an agent
 * made in it is real, lies over the app's dock and can be played. The film sends the first
 * sentence, and goes on by itself until the visitor takes the wheel or sends the next one: then
 * it waits for them. Under reduced motion nothing moves until it is started.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useSiteTheme } from "@prismshadow/penguin-ui/site";
import { Still } from "../../components/still";
import { HomeSection } from "../../components/section";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { useMedia } from "../../lib/use-media";
import { useVisibleActivity } from "../../lib/visible-activity";
import { filmOf } from "./films";
import { Race } from "./race";
import { Recreate } from "../../components/recreate/recreate";
import { endOf, featuresOf, FRAME, PARTS, versionAt } from "./story";
import type { Place } from "./story";
import { GAME, SENTENCES, useHarnessOsCopy } from "./strings";
import still1 from "./stills/v1.webp";
import still2 from "./stills/v2.webp";
import still3 from "./stills/v3.webp";
import still4 from "./stills/v4.webp";
import "./race.css";
import "./harness-os.css";

const STILLS = [still1, still2, still3, still4];

/** A frame of the films, s. */
const FRAME_S = 1 / 30;
/** How long the game is looked at before the film sends the next sentence, ms. */
const LOOK_MS = 5000;

const at = ({ left, top, width, height }: Place) => ({
  left: `${left * 100}%`,
  top: `${top * 100}%`,
  width: `${width * 100}%`,
  height: `${height * 100}%`,
});

export function HarnessOs() {
  const T = useHarnessOsCopy();
  const { dark } = useSiteTheme();
  const phone = useMedia("(max-width: 767.98px)");
  const reduced = usePrefersReducedMotion();
  const layout = phone ? "phone" : "desktop";
  const frame = FRAME[layout];
  const film = filmOf(layout, dark ? "dark" : "light");

  const { ref, active } = useVisibleActivity<HTMLDivElement>();
  const video = useRef<HTMLVideoElement>(null);
  const [near, setNear] = useState(false);
  /** The pictures come first and early: nobody arrives at an empty box. */
  const [soon, setSoon] = useState(false);
  /** Half of the game has been on the screen: from then on the film goes on. */
  const stage = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  /** The part that plays or has played, and whether it is done. */
  const [part, setPart] = useState(0);
  const [done, setDone] = useState(false);
  const [reached, setVersion] = useState(0);
  // The phone's film opens on the finished app: the game is there before the film moves.
  const version = Math.max(reached, versionAt(0, layout));
  /** The visitor has taken over. */
  const [yours, setYours] = useState(false);
  /** The film cannot play, or the page is on paper: its last picture beside the finished game. */
  const [failed, setFailed] = useState(false);
  const paper = useMedia("print");
  const broken = failed || paper || film.sources.length === 0;

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setNear(true);
      },
      { rootMargin: "900px 0px" },
    );
    observer.observe(ref.current!);
    const early = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setSoon(true);
      },
      { rootMargin: "2400px 0px" },
    );
    early.observe(ref.current!);
    const half = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setSeen(true);
      },
      { threshold: 0.5 },
    );
    half.observe(stage.current!);
    return () => {
      observer.disconnect();
      early.disconnect();
      half.disconnect();
    };
  }, [ref]);

  // Another film (theme, width) goes on where this one was.
  const source = film.sources[0]?.src;
  const since = useRef(0);
  useEffect(() => {
    const element = video.current;
    if (!element || !near) return;
    element.load();
    element.currentTime = done
      ? endOf(part, layout) - FRAME_S
      : Math.min(since.current, endOf(part, layout));
  }, [source, near]);

  useEffect(() => {
    if (broken) {
      setPart(PARTS - 1);
      setVersion(PARTS);
      setDone(true);
    }
    const element = video.current;
    if (!near || done || broken || !element) return;
    const end = endOf(part, layout);
    const arrive = () => {
      element.pause();
      // A frame before the end: on the next one the hand is already on its way to the next part.
      since.current = end - FRAME_S;
      element.currentTime = since.current;
      setVersion(versionAt(end, layout));
      setDone(true);
    };
    if (reduced) {
      arrive();
      return;
    }
    if (!active || !seen) {
      element.pause();
      return;
    }
    void element.play().catch((error: DOMException) => {
      if (error.name !== "AbortError") setFailed(true);
    });
    let request = 0;
    const watch = () => {
      since.current = element.currentTime;
      setVersion(versionAt(element.currentTime, layout));
      if (element.currentTime >= end - 0.02) arrive();
      else request = requestAnimationFrame(watch);
    };
    request = requestAnimationFrame(watch);
    return () => cancelAnimationFrame(request);
  }, [near, active, seen, done, part, layout, reduced, broken, source]);

  const features = useMemo(() => featuresOf(version), [version]);
  const next = part + 1 < PARTS ? part + 1 : null;
  const waiting = done && next !== null;
  const send = () => {
    if (!waiting) return;
    setPart(next);
    setDone(false);
  };
  const auto = waiting && active && !yours && !reduced;
  useEffect(() => {
    if (!auto) return;
    const timer = window.setTimeout(send, LOOK_MS);
    return () => window.clearTimeout(timer);
  });

  return (
    <HomeSection id="harness-os" title={T.title}>
      <div
        ref={ref}
        className="os look-panel"
        data-layout={layout}
        style={{ aspectRatio: `${frame.width} / ${frame.height}` }}
      >
        <Still
          src={broken ? film.last : film.first}
          alt={T.film}
          width={frame.width}
          height={frame.height}
          loading={soon ? "eager" : "lazy"}
          decoding="sync"
        />
        {near && !broken && (
          <video ref={video} muted playsInline preload="auto" aria-hidden="true">
            {film.sources.map(({ src, type }, i) => (
              <source
                key={src}
                src={src}
                type={type}
                onError={() => {
                  if (i + 1 === film.sources.length) setFailed(true);
                }}
              />
            ))}
          </video>
        )}
        <div
          ref={stage}
          lang="en"
          className="os-game"
          data-made={version > 0}
          style={at(frame.game)}
        >
          <Race
            version={version}
            features={features}
            photo={soon || paper ? STILLS[Math.max(0, version - 1)] : undefined}
            near={near || paper}
            active={active}
            still={reduced}
            copy={GAME}
            onTake={() => setYours(true)}
          />
        </div>
        {waiting && (
          <button
            type="button"
            className="os-send"
            style={at(frame.composer)}
            aria-label={T.send(SENTENCES[next]!)}
            onClick={() => {
              setYours(true);
              send();
            }}
          />
        )}
        {waiting && <span className="os-send-mark" style={at(frame.send)} aria-hidden="true" />}
        <p className="sr-only" aria-live={yours ? "polite" : "off"}>
          {version > 1 && T.updated(version)}
        </p>
      </div>
      <div className="os-foot">
        <p className="os-note look-note">
          {done && next === null && !broken && (
            <button
              type="button"
              onClick={() => {
                since.current = 0;
                if (video.current) video.current.currentTime = 0;
                setVersion(0);
                setPart(0);
                setDone(false);
                setYours(false);
              }}
            >
              {T.replay}
            </button>
          )}
        </p>
        <Recreate id="night-racer" />
      </div>
    </HomeSection>
  );
}
