/** The winners' film: one shot a prize, the grand prize last, drawn live with their names. */
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { Won } from "./draw";
import type { Words } from "./strings";

const SHOT_S = 2.6;

export function Film({
  words: T,
  won,
  moving,
  still,
  onClose,
}: {
  words: Words;
  won: Won;
  moving: boolean;
  still: boolean;
  onClose: () => void;
}) {
  const [run, setRun] = useState(0);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => close.current?.focus({ preventScroll: true }), []);
  const shots = T.prizes
    .map((prize, n) => ({ ...prize, names: won[n]! }))
    .filter(({ names }) => names.length > 0)
    .reverse();
  const at = (n: number) => ({ "--at": `${n * SHOT_S}s`, "--long": `${SHOT_S}s` }) as CSSProperties;
  return (
    <div
      className="raffle-over raffle-film"
      role="dialog"
      aria-label={T.film}
      data-moving={moving}
      data-still={still}
      onKeyDown={(event) => event.key === "Escape" && onClose()}
    >
      <div key={run} className="raffle-reel">
        <div className="raffle-shot" style={at(0)}>
          <h4>{T.filmTitle}</h4>
        </div>
        {shots.map((shot, n) => (
          <div
            key={shot.name}
            className="raffle-shot"
            style={at(n + 1)}
            data-count={shot.names.length}
          >
            <p>{shot.name}</p>
            <ul>
              {shot.names.map((name, i) => (
                <li key={name} style={{ "--i": i } as CSSProperties}>
                  {name}
                </li>
              ))}
            </ul>
            <p>{shot.gift}</p>
          </div>
        ))}
        <div className="raffle-shot raffle-last" style={at(shots.length + 1)}>
          <h4>{T.filmEnd}</h4>
          <p>{T.title}</p>
        </div>
        <i
          className="raffle-time"
          style={{ "--all": `${(shots.length + 2) * SHOT_S}s` } as CSSProperties}
        />
      </div>
      <div className="raffle-film-tools">
        <button type="button" onClick={() => setRun(run + 1)}>
          {T.replay}
        </button>
        <button ref={close} type="button" onClick={onClose}>
          {T.close}
        </button>
      </div>
    </div>
  );
}
