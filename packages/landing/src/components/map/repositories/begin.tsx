/** Taking part, in one line: a button that copies the prompt, and what to do with it. */
import { useId, useState } from "react";
import { S } from "../../../lib/strings";
import { CopyButton } from "../copy-button";
import { Arrow } from "../designs/parts";
import { MapIcon } from "../map-icon";

export function Begin({ prompt }: { prompt: string | null }) {
  const [open, setOpen] = useState(false);
  const body = useId();
  const words = S.map.repositories.begin;
  return (
    <div className="rp-begin map-card">
      <ol>
        <li>
          <CopyButton className="rp-action" label={words.copy} text={prompt} />
        </li>
        {words.steps.map((step) => (
          <li key={step}>
            <Arrow to="right" />
            {step}
          </li>
        ))}
      </ol>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? body : undefined}
        disabled={prompt === null}
        onClick={() => setOpen(!open)}
      >
        {words.preview}
        <MapIcon name="chevronDown" />
      </button>
      {open && (
        <pre id={body} className="rp-prompt">
          {prompt}
        </pre>
      )}
    </div>
  );
}
