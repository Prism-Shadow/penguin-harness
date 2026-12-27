/**
 * The blocks of a reply that other modules draw from live data (`ChatModule.liveBlocks`), recorded
 * by the chat module at boot. `LiveBlocks` stands around a conversation's replies and binds each
 * block to that conversation. A block whose module's server half does not run is left out, and the
 * replies' language shows its text instead.
 */
import { useMemo, useSyncExternalStore } from "react";
import type { ReactElement, ReactNode } from "react";
import type { LiveBlock } from "@prismshadow/penguin-web-plugin";
import { FloeLiveProvider } from "@prismshadow/penguin-ui/floe";
import type { FloeLiveBlocks } from "@prismshadow/penguin-ui/floe";
import { contributionShown, subscribeModuleGates } from "@prismshadow/penguin-web/internal";

interface Entry {
  name: string;
  block: LiveBlock;
  /** The contributing module. */
  from: string;
}

let entries: readonly Entry[] = [];

/** The chat module's side: the contributed blocks, in order; the first of a name draws it. */
export function setLiveBlocks(next: readonly Entry[]): void {
  entries = next.filter((entry, i) => next.findIndex(({ name }) => name === entry.name) === i);
}

const running = (): string =>
  entries
    .filter((entry) => contributionShown(entry.from))
    .map(({ name }) => name)
    .join(" ");

export function LiveBlocks({
  sessionId,
  children,
}: {
  sessionId: string | null;
  children: ReactNode;
}): ReactElement {
  const names = useSyncExternalStore(subscribeModuleGates, running, running);
  const blocks = useMemo((): FloeLiveBlocks => {
    if (sessionId === null) return {};
    const shown = new Set(names.split(" "));
    return Object.fromEntries(
      entries
        .filter(({ name }) => shown.has(name))
        .map(({ name, block: Block }) => [
          name,
          (props) => <Block sessionId={sessionId} {...props} />,
        ]),
    );
  }, [names, sessionId]);
  return <FloeLiveProvider blocks={blocks}>{children}</FloeLiveProvider>;
}
