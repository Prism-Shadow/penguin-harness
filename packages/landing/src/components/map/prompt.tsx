/** What the map hands to an Agent: a row to each prompt, to copy it, which unfolds to be read. */
import { useId, useState } from "react";
import { CopyButton } from "./copy-button";

export interface PromptText {
  title: string;
  /** On the button that copies it. */
  copy: string;
  text: string;
}

function Prompt({ title, copy, text }: PromptText) {
  const [open, setOpen] = useState(false);
  const body = useId();
  return (
    <div className="map-prompt" data-open={open ? "" : undefined}>
      <button
        type="button"
        className="map-prompt-row"
        aria-expanded={open}
        aria-controls={body}
        onClick={() => setOpen(!open)}
      >
        <strong>{title}</strong>
        <span aria-hidden="true">{text}</span>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      <CopyButton className="map-copy" label={copy} text={text} />
      {/* There while it is folded, so that it unfolds and folds at the same pace. */}
      <div id={body} className="map-prompt-body">
        <pre>{text}</pre>
      </div>
    </div>
  );
}

export function Prompts({ of }: { of: readonly PromptText[] }) {
  return (
    <div className="map-prompts">
      {of.map((prompt) => (
        <Prompt key={prompt.title} {...prompt} />
      ))}
    </div>
  );
}
