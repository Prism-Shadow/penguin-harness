/**
 * Copies the coding-agent prompt that reads `rfcs/PRFC-0028-rsi-api.md` and scaffolds a thin
 * `/api/rsi/v1` Adapter for a target harness. Shared by the hero and quickstart sections.
 */
import { useEffect, useState } from "react";
import { CheckIcon, TerminalIcon, writeSiteClipboard } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { RSI_API_SPEC_URL } from "../lib/links";

/** How long the button shows its check after a copy. */
const COPIED_MS = 2000;

export function CopyRsiPromptButton({ compact = false }: { compact?: boolean }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    if (await writeSiteClipboard(S.rsiApi.agentPrompt(RSI_API_SPEC_URL))) {
      setCopied(true);
    }
  };

  const size = compact ? "h-8 px-3 text-xs font-semibold" : "h-11 px-5 text-sm font-medium";
  return (
    <>
      <button
        type="button"
        onClick={() => void copy()}
        className={`inline-flex items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white whitespace-nowrap text-gray-900 shadow-sm transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:hover:bg-gray-800 ${size}`}
      >
        {copied ? (
          <CheckIcon className="site-copy-done h-4 w-4" />
        ) : (
          <TerminalIcon className="h-4 w-4" />
        )}
        {S.rsiApi.copyPrompt}
      </button>
      <span role="status" className="sr-only">
        {copied ? S.rsiApi.copied : ""}
      </span>
    </>
  );
}
