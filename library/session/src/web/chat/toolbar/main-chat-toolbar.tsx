/**
 * The chat page's top bar over an open conversation, on the kit's ChatHeader: the Session title
 * (the page's h1) and its run state on the start side; the live statistics that open the
 * details card and the outline's menu fallback on the end, before the panels' switches. An archived row shows
 * its title alone.
 *
 * The bar is a size container (the kit's `chat-header`): the run state's word, the figures and an
 * open find bar stand by the bar's own width, which the docks squeeze, not by the viewport's.
 */
import { useLayoutEffect, useRef, type ComponentProps } from "react";
import { ChatHeader, ChatHeaderActions, ChatHeaderContent } from "@prismshadow/penguin-kit";
import { FindSlot, windowDrag } from "@prismshadow/penguin-web/internal";

import { ConversationTitle, PlainTitle } from "../../lib/conversation-title";
import { renderMainSessionDetails } from "./main-session-details";
import { OutlineMenuButton } from "../conversation-outline";
import { DockToggles } from "../dock-toggles";
import { useArrival } from "../arrival";
import { RunStatus } from "../run-status";
import type { MainChatView } from "../body/main-chat-view";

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
// and the start padding is the trigger's room, under the same condition, wider beside a count. An
// open find bar's own line gives that room back (`--trigger-room`).
const BAR =
  "style-penguin max-md:in-[[data-slot=sidebar-inset]:not([data-has-banner],[data-phone-count])]:ps-11 max-md:in-[[data-slot=sidebar-inset]:not([data-has-banner],[data-phone-count])]:[--trigger-room:--spacing(7)] max-md:in-[[data-slot=sidebar-inset][data-phone-count]:not([data-has-banner])]:ps-19 max-md:in-[[data-slot=sidebar-inset][data-phone-count]:not([data-has-banner])]:[--trigger-room:--spacing(15)]";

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
          {...windowDrag()}
          data-wallpaper-surface="canvas"
          className={BAR}
        >
          <ChatHeaderContent data-fold-title="">
            <PlainTitle title={archivedRow.title} />
          </ChatHeaderContent>
        </PhoneBarHeader>
      )}
      {selected && (
        <PhoneBarHeader
          data-session-toolbar
          data-top-row=""
          {...windowDrag()}
          data-wallpaper-surface="canvas"
          className={BAR}
        >
          <ChatHeaderContent data-fold-title="" className="flex-row items-center gap-3">
            <ConversationTitle session={selected} />
            {/* Session-level state: the run indicator (run-status.tsx). */}
            <RunStatus
              activity={headerActivity}
              waiting={stream.pendingApprovals.size > 0}
              onShow={subagentQuestions?.onShow}
            />
          </ChatHeaderContent>
          <FindSlot />
          <ChatHeaderActions>
            {/* Details entry: the stats are the trigger (main-session-details). Before the buttons, so
                that a figure that arrives or gains a digit moves none of them. */}
            {renderMainSessionDetails(scope)}
            {/* Conversation index fallback: exactly when the gutter tick rail can't show
                (phones without a hover pointer; a desktop window whose gutter a docked panel
                ate) the index moves up here as a menu, so navigation stays reachable. After the
                stats: on a first visit the cost comes later than the messages, and in a narrow
                window it would push this button aside. */}
            <OutlineMenuButton
              fit={railFit}
              entries={outline}
              turnOffset={stream.outlineOffset}
              scrollRef={streamScrollRef}
              running={stream.taskState !== "idle"}
            />
            <DockToggles agentsPending={subagentQuestions !== null} />
          </ChatHeaderActions>
        </PhoneBarHeader>
      )}
    </>
  );
}
