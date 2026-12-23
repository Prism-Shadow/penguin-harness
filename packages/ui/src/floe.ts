/**
 * The Floe renderer: a reply written in Floe as prose with solid blocks in it. An entry of its
 * own, with no Markdown stack, so a page that is not the Web App (the public site's replays) can
 * draw the product's own blocks with a light renderer of its own (`FloeMarkdownProvider`).
 *
 * The reply's actions are the conversation's (`A2uiActionsProvider`): what a button may put in
 * the composer, the language, and where answers in progress are kept.
 */
export * from "./components/content/floe";
export { A2uiActionsProvider } from "./components/content/a2ui/actions";
export type { A2uiActions, A2uiDrafts, LaterResults } from "./components/content/a2ui/actions";
