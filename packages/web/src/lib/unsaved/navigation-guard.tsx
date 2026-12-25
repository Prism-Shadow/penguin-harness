/**
 * The route half of the unsaved-changes guard: while any form holds unsaved edits, a navigation
 * that would leave the current page asks first, through the same prompt every other leave uses
 * (unsaved-prompt.tsx, the kit's `AlertDialog`).
 *
 * One `useBlocker` on the data router catches every navigation the app makes — a sidebar link,
 * `navigate()` from any feature, a `<Navigate>` redirect, a `?tab=` switch (a replace), and the
 * browser's back and forward buttons, which the router reverts until the answer is in. Mounted
 * once, above every route (router.tsx); a second blocker would see the same dirty forms and race
 * this one for the answer.
 *
 * A navigation that keeps the path and the query (a state-only replace, a hash) leaves no form
 * behind and is let through, and so is the page's own step from `/chat` to a conversation: it
 * names none until the list is there, and a dialog opened meanwhile stays open. On "discard"
 * every dirty form is reset before the navigation proceeds, so nothing asks twice; on "keep
 * editing" the address stays where it was.
 */
import { useEffect } from "react";
import { matchPath, useBlocker, type BlockerFunction } from "react-router";

import { confirmDiscard, discardUnsaved, hasUnsaved } from "@prismshadow/penguin-kit";
import { hasUnsavedPages } from "../frame-unsaved";
import "../../older-plugins/unsaved";

/** Whether this navigation leaves the page while a form holds unsaved edits. */
const leavesUnsavedForm: BlockerFunction = ({
  currentLocation: from,
  nextLocation: to,
  historyAction,
}) => {
  if (!hasUnsaved()) return false;
  if (from.search !== to.search) return true;
  const goesOn =
    historyAction === "REPLACE" && from.pathname === "/chat" && to.pathname.startsWith("/chat/");
  return from.pathname !== to.pathname && !goesOn;
};

/** Whether it goes to a company of another Project, which ends this one's running apps. */
const endsUnsavedApp: BlockerFunction = ({ nextLocation }) => {
  const project = matchPath("/org/:projectId/*", nextLocation.pathname)?.params.projectId;
  return project !== undefined && hasUnsavedPages(project);
};

export const leavesUnsaved: BlockerFunction = (move) =>
  leavesUnsavedForm(move) || endsUnsavedApp(move);

export function NavigationGuard() {
  const blocker = useBlocker(leavesUnsaved);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    let live = true;
    void confirmDiscard().then((discard) => {
      // A newer blocked navigation replaced this one while the prompt was up; its own effect
      // holds the same answer and settles it.
      if (!live) return;
      if (discard) {
        discardUnsaved();
        blocker.proceed();
      } else {
        blocker.reset();
      }
    });
    return () => {
      live = false;
    };
  }, [blocker]);
  return null;
}
