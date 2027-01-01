/** The Agent the loop is about: always the same card, its version, its scores, and one line. */
import type { ReactNode } from "react";
import type { Case } from "./records";

const LOGO = `${import.meta.env.BASE_URL}penguin-logo.svg`;

export function AgentCard({
  version,
  cases,
  scored,
  children,
}: {
  version: 1 | 2;
  cases: readonly Case[];
  /** Whether its run has been scored yet. */
  scored: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="tl-agent" data-version={version}>
      <img src={LOGO} alt="" />
      <div>
        <b>
          Agent <span>v{version}</span>
          <span className="tl-marks" data-scored={scored}>
            {cases.map((item, i) => (
              <i key={i} data-lost={version === 1 && item.lost} />
            ))}
          </span>
        </b>
        <p>{children}</p>
      </div>
    </div>
  );
}
