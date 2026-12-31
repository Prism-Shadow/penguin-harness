/** What the wide figure and the narrow one both show. */
import type { Case } from "./records";

/** A version and its scores, one mark a case. */
export function Version({ of, cases }: { of: 1 | 2; cases: readonly Case[] }) {
  return (
    <div className="tl-version" data-version={of}>
      <b>v{of}</b>
      <span>
        {cases.map((item, i) => (
          <i key={i} data-lost={of === 1 && item.lost} />
        ))}
      </span>
    </div>
  );
}
