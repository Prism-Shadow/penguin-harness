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
import { ChatHeader, ChatHeaderActions, ChatHeaderContent, cn } from "@prismshadow/penguin-kit";
import { FindSlot } from "@prismshadow/penguin-web/internal";

import { ConversationTitle, PlainTitle } from "../../lib/conversation-title";
import { renderMainSessionDetails } from "./main-session-details";
import { OutlineMenuButton } from "../conversation-outline";
import { useArrival } from "../arrival";
import { DockToggles } from "../dock-toggles";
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
// and the start padding is the trigger's room, under the same condition, wider beside a count.
const BAR =
  "group/session-toolbar @container/session-toolbar shrink-0 max-md:in-[[data-slot=sidebar-inset]:not([data-has-banner],[data-phone-count])]:ps-11 max-md:in-[[data-slot=sidebar-inset]:not([data-has-banner],[data-phone-count])]:[--trigger-room:--spacing(7)] max-md:in-[[data-slot=sidebar-inset][data-phone-count]:not([data-has-banner])]:ps-19 max-md:in-[[data-slot=sidebar-inset][data-phone-count]:not([data-has-banner])]:[--trigger-room:--spacing(15)] data-find-open:relative data-find-open:z-handle data-find-open:h-auto data-find-open:flex-wrap data-find-open:gap-y-0";

// An open find bar (`data-find-open`, find-slot.tsx) stands in this bar, and nothing in the bar
// moves for it. The first line keeps the bar's height; the find takes a second one under it, the
// title's place from 48rem, and from 56rem the room beside the title. The run state stands at every
// width: where the title gives its place up, only the state is left of its block (`contents`).
// Beside the folded sidebar the title has more room and keeps it, and this bar is wider by that:
// from which width the find shares the line there is said with the bar's own rules
// (window-chrome.css).
const FIND_TITLE =
  "group-data-find-open/session-toolbar:min-h-[calc(var(--pane-header-height)-1px)] group-data-find-open/session-toolbar:@min-[48rem]/session-toolbar:@max-[56rem]/session-toolbar:in-[.ui-shell:not([data-page-beside=rail])]:contents group-data-find-open/session-toolbar:@min-[48rem]/session-toolbar:@max-[56rem]/session-toolbar:in-[.ui-shell:not([data-page-beside=rail])]:[&>h1]:sr-only";
// That second line starts at the page's own edge, not after what stands on the first alone
// (`--trigger-room`): on a phone the sidebar's trigger with its count, beside the folded sidebar
// the window's buttons. There it is the first line on the card (`--find-room`). The find asks for
// three lines' width and gets one: so no line has room for it beside the title, which a fold draws
// back out of its place.
const FIND_SLOT =
  "hidden min-w-0 group-data-find-open/session-toolbar:flex order-1 ms-[calc(-1*var(--trigger-room,0px))] flex-[0_1_300%] pt-(--find-room,0px) pb-2 @min-[48rem]/session-toolbar:order-none @min-[48rem]/session-toolbar:ms-0 @min-[48rem]/session-toolbar:flex-1 @min-[48rem]/session-toolbar:py-0 @min-[56rem]/session-toolbar:min-w-[26rem] pointer-coarse:@min-[56rem]/session-toolbar:min-w-[28rem] @min-[56rem]/session-toolbar:max-w-[34rem] @min-[56rem]/session-toolbar:flex-[1.5]";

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
            <PlainTitle title={archivedRow.title} />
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
          <ChatHeaderContent
            data-fold-title=""
            className={cn("flex-row items-center gap-3", FIND_TITLE)}
          >
            <ConversationTitle session={selected} />
            {/* Session-level state: the run indicator (run-status.tsx). */}
            <RunStatus
              activity={headerActivity}
              waiting={stream.pendingApprovals.size > 0}
              onShow={subagentQuestions?.onShow}
            />
          </ChatHeaderContent>
          <FindSlot className={FIND_SLOT} />
          <ChatHeaderActions>
            {/* Details entry: the stats are the trigger (main-session-details). Before the buttons, so
                that a figure that arrives or gains a digit moves none of them. */}
            {renderMainSessionDetails(scope)}
            {/* Conversation index fallback: exactly when the gutter tick rail can't show
                (phones without a hover pointer; a desktop window whose gutter a docked panel
                ate) the index moves up here as a menu, so navigation stays reachable. After the
                stats: on a first visit the cost comes later than the messages, and in a narrow
                window it would push this button aside. */}
            {!railFit.shown && (
              <OutlineMenuButton
                entries={outline}
                turnOffset={stream.outlineOffset}
                scrollRef={streamScrollRef}
                running={stream.taskState !== "idle"}
              />
            )}
            {/* Panel switcher: the two dock toggles, bound to the dock store; this page only
                feeds the mark of a subagent that waits. */}
            <DockToggles agents={subagentQuestions} />
          </ChatHeaderActions>
        </PhoneBarHeader>
      )}
    </>
  );
}
