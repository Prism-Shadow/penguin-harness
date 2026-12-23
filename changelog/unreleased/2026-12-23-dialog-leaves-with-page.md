# A dialog goes with the page you opened it on

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `kit`

[中文版](2026-12-23-dialog-leaves-with-page.zh.md)

If you went back from a page with a dialog open, the dialog stayed on top of the page you went to. For example, "Change key" in a conversation opens the model's settings; after Back you were in the conversation again, with those settings still over it, and Escape did not close them. Now a dialog leaves with its page. Go back to that page and it is open again, with what you had typed and the cursor where it was.

## Details

- This holds for dialogs, side sheets, pictures shown large and confirmations, however you leave: Back and Forward, the sidebar, a link, search, or an app that keeps running.
- The page you go to works at once: the keyboard, clicks, scrolling and Escape are its own.
- Menus, popovers, lists and tooltips close when you leave, and stay closed when you return.
- If a menu was open in the dialog as you left, the dialog still has the keyboard when you return. What you type doesn't go into the page behind it.
- This also holds for signing in to a model provider, with the code you pasted, and for the folder picker, in the folder you had reached.
- If a pasted sign-in code has expired, the dialog now says so in your language and tells you to start again.
- A form with unsaved changes still asks before you leave it.
- The panel of a plugin download stays in its corner, since the download goes on.
- The dialog for the default models and the one for a provider's key belong to the page you opened them from.
- For developers: `PageOverlays` and `PageOverlaysProvider` in the kit let any app that hides its pages do the same. Without them nothing changes.
