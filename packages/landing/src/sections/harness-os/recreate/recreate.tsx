/**
 * Hands the game to the visitor's own Agent: one press copies a prompt that names the page the
 * Agent builds after (`recreate/night-racer/README.md` on this site). Where the clipboard is
 * refused, the prompt stands there to be copied by hand.
 */
import { useEffect, useRef, useState } from "react";
import { writeSiteClipboard } from "@prismshadow/penguin-ui/site";
import { Link } from "react-router";
import type { HarnessOsCopy } from "../strings";
import { CheckIcon, CopyIcon } from "../../../components/icons";
import { RECREATE_PATH } from "./address";

export function Recreate({ copy }: { copy: HarnessOsCopy["recreate"] }) {
  const [state, setState] = useState<"idle" | "copied" | "refused">("idle");
  const byHand = useRef<HTMLTextAreaElement>(null);
  // Read by an Agent elsewhere, so the address is a whole one.
  const readme = `${import.meta.env.BASE_URL}${RECREATE_PATH}README.md`;
  const prompt = () => copy.prompt(new URL(readme, window.location.origin).href);

  useEffect(() => {
    if (state !== "refused") return;
    byHand.current?.focus({ preventScroll: true });
    byHand.current?.select();
  }, [state]);

  return (
    <div className="os-recreate">
      <button
        type="button"
        onClick={async () => setState((await writeSiteClipboard(prompt())) ? "copied" : "refused")}
      >
        {state === "copied" ? <CheckIcon className="h-4 w-4" /> : <CopyIcon className="h-4 w-4" />}
        {copy.button}
      </button>
      <p role="status">
        {copy[state]}
        {state === "copied" && (
          <>
            {" "}
            <Link to="/download">{copy.install}</Link>
          </>
        )}
      </p>
      {state === "refused" && (
        <textarea ref={byHand} readOnly rows={7} value={prompt()} aria-label={copy.refused} />
      )}
    </div>
  );
}
