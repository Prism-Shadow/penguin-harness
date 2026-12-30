/**
 * What is better about the result, in words: each thing with how it was and how it is now. The
 * later state is the one to read, so it has the ink; the earlier stands beside it, or over it
 * where the card is narrow.
 */
import type { FloeEvolutionGain } from "@prismshadow/floe";
import { useFloeStrings } from "../host";

export function Gains({ title, gains }: { title: string; gains: readonly FloeEvolutionGain[] }) {
  const { was, now } = useFloeStrings().evolution;
  return (
    <div className="floe-gains">
      <div className="floe-stat-label">{title}</div>
      <ul>
        {gains.map(({ what, before, after }) => (
          <li key={what}>
            <span className="floe-gain-what">{what}</span>
            <span className="text-fg-muted">
              <span className="sr-only">{was} </span>
              {before}
            </span>
            <span className="floe-gain-now">
              <span aria-hidden="true" className="text-fg-subtle">
                →
              </span>
              <span>
                <span className="sr-only">{now} </span>
                {after}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
