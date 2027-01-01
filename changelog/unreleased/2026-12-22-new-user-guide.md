# A guide through the first six steps for new users

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `plugins`, `web`, `server`, `ui`
- **PR:** [#2355](https://github.com/Prism-Shadow/penguin-harness/pull/2355)

[中文版](2026-12-22-new-user-guide.zh.md)

A small panel in the page's bottom-right corner takes a new account through six first steps: set up a model, send a message, run one self-evolution, install an app, change a plugin, connect a messaging app. It is the preinstalled plugin `getting-started`.

## What a user sees

- One step is open at a time: its name, one line on what it gives, a button and Skip. The button opens the place where the step is done, with the message written or the panel open; nothing is sent, installed or paid for until the user does it there.
- A step is ticked when the server can see it was done, inside the guide or not. Pressing a button ticks nothing.
- The self-evolution step opens the Self-Evolution Workbench at its example: evaluate the agent there, then optimize it. While that runs, the step says so and leads to the conversation, and the next steps can be taken. It is ticked once an optimization the user started there has come to rest, whatever it scored.
- All steps are always listed. One that someone else has to act for (an administrator downloads apps from the market; a Project's owner sets its model and connects messaging) says so in place of its button.
- The panel folds into a pill with the progress, such as "2/6", and closes in one click; both are kept with the account. It stands clear of the composer, approvals, progress cards and downloads, and folds where it has no room. All six steps are listed where they fit; short of that, the list ends at a whole step and a line under it says how many more there are and leads to them. Opened by hand in a conversation without room for it, the conversation leaves its height free at the end, so the last message still ends above it.
- A prompt written for the user (by the guide or a "Create with AI" button) opens at its first line. On a phone a long one used to open at its end, its beginning out of sight.
- Settings › Get started lists the steps and shows the guide again. Once every step is done or skipped the guide says one closing line and does not come back by itself.
- Accounts that already used the product do not get it opened. While it takes a new account to its first model, the model setup dialog does not open by itself; with the plugin off, the dialog works as before.

## Fixed on the way

- An app installed from its page in the plugin market (a link to it, or its detail) was downloaded but never put on the agent: the install stopped once the download was done. It now goes on to the agent, also when the page is closed meanwhile.

## For plugin authors

- New slot `WebAppModule.firstRunGuides`: a plugin says whether it is leading the first run (`pending`, `active`, `open`, `idle`); the app's own first-run dialog leaves the first word to it.
- New abilities in `@prismshadow/penguin-web-plugin`: `openChat` (a new conversation with a message written, Skills chosen), `openModelSetup`, `useCurrentProject` and `usePageCorner` (where a small panel may stand in the page's corner without covering anything).
- New components in `@prismshadow/penguin-ui`: `GuidePanel`, `GuidePill` and `GuideClosing`, with a gallery board.
