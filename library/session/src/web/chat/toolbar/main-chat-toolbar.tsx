/**
 * The chat page's top bar over an open conversation, on the kit's ChatHeader: the Session title
 * (the page's h1) and its run state on the start side; the live statistics that open the
 * details card, the outline's menu fallback and the dock toggles on the end. An archived row shows
 * its title alone.
 *
 * The bar is a size container (`@container/session-toolbar`): the run state's word and the stat
 * chips appear by the bar's own width, which the docks squeeze, not by the viewport's.
 */
import { useLayoutEffect, useRef, type ComponentProps } from "react";
import { ChatHeader, ChatHeaderActions, ChatHeaderContent } from "@prismshadow/penguin-kit";
import { S, Truncated } from "@prismshadow/penguin-web/internal";

import { renderMainSessionDetails } from "./main-session-details";
import { OutlineMenuButton } from "../conversation-outline";
import { useArrival } from "../arrival";
import { DockToggles } from "../dock-toggles";
import { RunStatus } from "../run-status";
import type { MainChatView } from "../body/main-chat-view";

/**
 * The bar's title: the page's h1, in the kit's chat header title type (ChatHeaderTitle is an h2
 * and takes no `render`).
 */
function ToolbarTitle({ title }: { title: string | null | undefined }) {
  return (
    <h1 className="flex min-w-0 font-heading text-sm font-medium leading-tight">
      <Truncated text={title ?? S.chat.defaultSessionTitle} />
    </h1>
  );
}

const phoneBarCounts = new WeakMap<HTMLElement, number>();
const phoneBarPendingFlush = new WeakSet<HTMLElement>();

/** Mirrors this header's phone-bar presence onto the enclosing SidebarInset so CSS avoids :has(). */
function PhoneBarHeader(props: ComponentProps<typeof ChatHeader>) {
  const ref = useRef<HTMLDivElement>(null);
  useArrival(ref);
  useLayoutEffect(() => {
    const inset = ref.current?.closest<HTMLElement>('[data-slot="sidebar-inset"]');
    if (!inset) return;
    const next = (phoneBarCounts.get(inset) ?? 0) + 1;
    phoneBarCounts.set(inset, next);
    if (!inset.hasAttribute("data-has-phone-bar")) {
      inset.setAttribute("data-has-phone-bar", "");
    }
    return () => {
      const remaining = (phoneBarCounts.get(inset) ?? 1) - 1;
      if (remaining <= 0) {
        phoneBarCounts.delete(inset);
        // Defer attribute removal by a microtask so switching between two conversations
        // (1 -> 0 -> 1 in the same commit) never toggles an attribute on SidebarInset and
        // never triggers a full-subtree style recalculation. Navigating to a page without a
        // phone bar still removes it before paint in the same frame.
        if (!phoneBarPendingFlush.has(inset)) {
          phoneBarPendingFlush.add(inset);
          queueMicrotask(() => {
            phoneBarPendingFlush.delete(inset);
            if ((phoneBarCounts.get(inset) ?? 0) <= 0) {
              inset.removeAttribute("data-has-phone-bar");
            }
          });
        }
      } else {
        phoneBarCounts.set(inset, remaining);
      }
    };
  }, []);
  return <ChatHeader ref={ref} data-phone-bar data-arriving="" {...props} />;
}

// The kit's bar as it is: the pane-header height and the canvas fill, so its rule is one line
// with the dock header's and the sidebar header's beside it.
// Marked as the canvas surface, so the shell's wallpaper rules clear it with the page under it.
// On a phone it is the one top bar: `data-phone-bar` lets the shell lay its sidebar trigger over
// the bar's leading edge instead of drawing a bar of its own above (app-layout.tsx PhoneTopBar),
// and the start padding is the trigger's room, under the same condition, wider beside a count.
const BAR =
  "@container/session-toolbar shrink-0 max-md:in-[[data-slot=sidebar-inset]:not([data-has-banner],[data-phone-count])]:ps-11 max-md:in-[[data-slot=sidebar-inset][data-phone-count]:not([data-has-banner])]:ps-19";

export function renderMainChatToolbar(scope: MainChatView) {
  const {
    selected,
    archivedRow,
    stream,
    outline,
    streamScrollRef,
    railFit,
    subagentQuestions,
    headerActivity,
  } = scope;
  return (
    <>
      {archivedRow && (
        <PhoneBarHeader
          data-session-toolbar
          data-top-row=""
          data-wallpaper-surface="canvas"
          className={BAR}
        >
          <ChatHeaderContent data-fold-title="">
            <ToolbarTitle title={archivedRow.title} />
          </ChatHeaderContent>
        </PhoneBarHeader>
      )}
      {selected && (
        <PhoneBarHeader
          data-session-toolbar
          data-top-row=""
          data-wallpaper-surface="canvas"
          className={BAR}
        >
          <ChatHeaderContent data-fold-title="" className="flex-row items-center gap-3">
            <ToolbarTitle title={selected.title} />
            {/* Session-level state: the run indicator (run-status.tsx). */}
            <RunStatus
              activity={headerActivity}
              waiting={stream.pendingApprovals.size > 0}
              onShow={subagentQuestions?.onShow}
            />
          </ChatHeaderContent>
          <ChatHeaderActions>
            {/* Conversation index fallback: exactly when the gutter tick rail can't show
                (phones without a hover pointer; a desktop window whose gutter a docked panel
                ate) the index moves up here as a menu, so navigation stays reachable. It comes
                and goes with the room, so it stands before the others and moves none of them. */}
            {!railFit.shown && (
              <OutlineMenuButton
                entries={outline}
                turnOffset={stream.outlineOffset}
                scrollRef={streamScrollRef}
                running={stream.taskState !== "idle"}
              />
            )}
            {/* Details entry: the stats are the trigger (main-session-details). Before the toggles, so
                that a figure that arrives or gains a digit moves no button. */}
            {renderMainSessionDetails(scope)}
            {/* Panel switcher: the two dock toggles, bound to the dock store; this page only
                feeds the mark of a subagent that waits. */}
            <DockToggles agents={subagentQuestions} />
          </ChatHeaderActions>
        </PhoneBarHeader>
      )}
    </>
  );
}
