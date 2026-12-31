/** The prompt that hands the map to an Agent: one row to copy it, which unfolds to be read. */
import { useState } from "react";
import { S } from "../../lib/strings";
import { CopyButton } from "./copy-button";

export function Prompt({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const words = S.map.prompt;
  return (
    <div className="map-prompt" data-open={open ? "" : undefined}>
      <button
        type="button"
        className="map-prompt-row"
        aria-expanded={open}
        aria-controls="map-prompt"
        onClick={() => setOpen(!open)}
      >
        <strong>{words.title}</strong>
        <span aria-hidden="true">{text}</span>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      <CopyButton className="map-copy" label={words.copy} text={text} />
      <pre id="map-prompt" hidden={!open}>
        {text}
      </pre>
    </div>
  );
}
