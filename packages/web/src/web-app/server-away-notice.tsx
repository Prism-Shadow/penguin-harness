/**
 * The banner across the top of the page while PenguinHarness itself cannot be reached (the server
 * stopped, restarted, or the network to it went): what happened, that the page keeps trying by
 * itself, and, once it has lasted, what to do. It is the one place that says so (lib/server-reach.ts),
 * stays for as long as it is true and goes by itself; it has no close button.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AlertAction,
  AlertBanner,
  AlertDescription,
  AlertTitle,
  Button,
} from "@prismshadow/penguin-kit";
import { UnplugIcon } from "lucide-react";
import { retryServer, useServerReach } from "../lib/server-reach";
import { S } from "../lib/strings";
import { usePresence } from "../lib/swap-fade";
import { useUpdateFlow } from "../lib/use-update-flow";
import { windowBridge } from "../lib/window-bridge";

/** How long a press on Try now holds the button: a refused attempt is back within a millisecond. */
const TRYING_MS = 800;

/** `onShown` tells the shell that the banner stands over the page, its exit included. */
export function ServerAwayNotice({ onShown }: { onShown: (shown: boolean) => void }) {
  const reach = useServerReach();
  const { flow } = useUpdateFlow();
  const ref = useRef<HTMLDivElement>(null);
  const away = reach !== "here";
  const mounted = usePresence(ref, away);
  useLayoutEffect(() => {
    onShown(mounted);
    return () => onShown(false);
  }, [mounted, onShown]);

  const [trying, setTrying] = useState(false);
  useEffect(() => {
    if (!trying) return;
    const id = setTimeout(() => setTrying(false), TRYING_MS);
    return () => clearTimeout(id);
  }, [trying]);

  // The words it left with stay while it closes.
  const words = S.serverAway;
  const said =
    reach === "longAway"
      ? windowBridge() !== null
        ? words.longDesktop
        : words.long
      : words.trying;
  const last = useRef(said);
  if (away) last.current = said;
  if (!mounted) return null;
  return (
    <AlertBanner ref={ref} variant="warning" data-banner="" data-server-away="" inert={!away}>
      <UnplugIcon />
      <AlertTitle>{flow.kind === "restarting" ? words.restarting : words.title}</AlertTitle>
      <AlertDescription>{last.current}</AlertDescription>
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
    </AlertBanner>
  );
}
