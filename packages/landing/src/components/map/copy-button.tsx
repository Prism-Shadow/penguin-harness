/** Copies a prompt whole, and says so for a moment. */
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { writeSiteClipboard } from "@prismshadow/penguin-ui/site";
import { S } from "../../lib/strings";

export function CopyButton({
  text,
  label,
  icon,
  className,
}: {
  /** null while it has not loaded. */
  text: string | null;
  label: string;
  /** Before the words. */
  icon?: ReactNode;
  className: string;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2400);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      className={className}
      disabled={text === null}
      data-copied={copied ? "" : undefined}
      onClick={() => {
        void writeSiteClipboard(text!).then(setCopied);
      }}
    >
      {icon}
      {/* Both texts keep their room, so nothing beside the button moves. */}
      <span aria-hidden={copied}>{label}</span>
      <span aria-hidden={!copied} aria-live="polite">
        {copied && S.map.copied}
      </span>
    </button>
  );
}
