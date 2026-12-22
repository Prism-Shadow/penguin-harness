/**
 * Says, while it lasts, that PenguinHarness itself cannot be reached (the server stopped,
 * restarted, or the network to it went): what happened, that the page keeps trying by itself, and,
 * once it has lasted, what to do. It is the one place that says so (lib/server-reach.ts), and goes
 * by itself; it has no close button. It stands in the strip under the header (page-strip.tsx).
 */
import { useEffect, useState } from "react";
import { AlertAction, AlertDescription, Button } from "@prismshadow/penguin-kit";
import { UnplugIcon } from "lucide-react";
import { retryServer, useServerReach } from "../lib/server-reach";
import { S } from "../lib/strings";
import { useUpdateFlow } from "../lib/use-update-flow";
import { windowBridge } from "../lib/window-bridge";
import { PageStrip } from "./page-strip";

/** How long a press on Try now holds the button: a refused attempt is back within a millisecond. */
const TRYING_MS = 800;

export function ServerAwayNotice() {
  const reach = useServerReach();
  const { flow } = useUpdateFlow();
  const [trying, setTrying] = useState(false);
  useEffect(() => {
    if (!trying) return;
    const id = setTimeout(() => setTrying(false), TRYING_MS);
    return () => clearTimeout(id);
  }, [trying]);

  const words = S.serverAway;
  return (
    <PageStrip show={reach !== "here"} variant="warning" data-server-away="">
      <UnplugIcon />
      <AlertDescription className="flex flex-wrap items-center gap-x-2">
        <span className="font-medium">
          {flow.kind === "restarting" ? words.restarting : words.title}
        </span>
        <span>
          {reach !== "longAway"
            ? words.trying
            : windowBridge() !== null
              ? words.longDesktop
              : words.long}
        </span>
      </AlertDescription>
      <AlertAction>
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={trying}
          onClick={() => {
            setTrying(true);
            retryServer();
          }}
        >
          {trying ? words.tryingNow : words.tryNow}
        </Button>
      </AlertAction>
    </PageStrip>
  );
}
