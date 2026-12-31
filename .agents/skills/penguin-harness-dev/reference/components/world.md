# World (chat apps)

Connects a Session to a bot in Feishu, Telegram, QQ or WeChat: relays messages in, replies and files out. The app calls it Remote control. It adds nothing to what the Agent can do, and it is not a public API; those are the Session runtime's and the Agent API's.

## Where it lives

| Path | Holds |
| --- | --- |
| `library/messaging/src/bridge.ts` | One live connection per enabled binding; everything all channels share |
| `library/messaging/src/connector.ts` | The seam a channel implements |
| `library/messaging/src/{feishu,telegram,qq,wechat}-connector.ts` | One channel each, with its API client and its Markdown renderer beside it |
| `library/messaging/src/routes.ts`, `channel-specs.ts` | `/api/sessions/:id/messaging/…` and what differs per channel there |
| `library/messaging/src/scan-flow.ts`, `scan-routes.ts` | Connecting by QR code |
| `library/messaging/src/account-routes.ts`, `account-holders.ts` | Which server has a bot switched on |
| `library/messaging/src/inbound-bundles.ts`, `task-attachments.ts`, `reply-files.ts` | Joining split messages, attachments in, files out |
| `library/messaging/src/repos/` | Bindings and per-chat delivery state, in `web.db` |
| `packages/server/src/runtime/messaging/module.ts` | Binds it to the server |
| `library/messaging/src/web/` | The dialog and the dock panel, one form with a part per channel |

## Rules

- A Session has at most one enabled channel (409 `another_channel_enabled`), and an account is enabled for one Session at a time (409 `account_enabled_elsewhere`), on this server and its machines. Saving the same bot in many places stays allowed.
- Saving is not connecting. Only the state route switches a connection; saving an enabled binding restarts it, so that what is stored and what is live never differ.
- Mask every secret on the way out. A blank field keeps the stored one; clearing is explicit. A scan's key or handle stays on the server and never reaches the browser.
- Writes are for the Project's owner; any member may read and test.
- Mark an inbound message processed only after its work is done. Channels deliver twice and processes die: the message must come again, not vanish.
- Hand an inbound message over as plain user input with `queueIfBusy`. The model is not told where it came from.
- Hold back only a message that may belong to an attachment. Plain text goes at once.
- When part of a message fails, deliver the rest and name what is missing. When no attachment arrives, deliver nothing.
- Never replay a backlog: a connection switched on after a week must not start a week of Tasks.
- Send in one chain per binding, so replies arrive in the order they were finished. In a group only a run's first reply threads.
- Relay completed assistant messages of the main conversation only. No compaction summary, and nothing of a run joined halfway.
- Never hold the approval notice back, whatever the delivery options say: a blocked run is when the chat must hear something.
- Send a file only when the reply names it, it exists inside the Workspace and this run wrote it. Report what was not sent as an error record.
- When a channel limits replies, combine or hold them. Text that cannot go out raises an error; it never disappears.
- Prove `connected` with a call that fails when the credentials or another poller are in the way. Never delete a webhook someone else set.
- Parse Markdown once (`markdown.ts`); each channel only renders. When the rendering is refused, send the plain text.
- Keep what is true of every channel in the bridge and what is true of one in its connector. A shared file names no channel.
- Load the Feishu SDK only when that channel is used.
- There is no list of allowed senders. Say so wherever a bot is connected.

## Change together

- A new channel: a connector with its fake transport, `channel-specs.ts`, the module's children, `web/channels/` with its registry entry, both dictionaries, `remote-control` in both languages.
- A field of a binding: `vocabulary.ts`, the route, the form, the browser's cached copy (`messaging-binding-cache.ts`).
- Limits and formatting: the tables in `remote-control` and `penguin-orchestration/reference/world.md`.

## Prove it

- Bridge and routes: `packages/server/test/messaging.test.ts`, then the file of the channel: `messaging-telegram`, `messaging-qq`, `messaging-wechat`
- Restart and machines: `messaging-restart.test.ts`, `messaging-on-machine.test.ts` in the same folder
- Wire formats, Markdown, scans: `library/messaging/test/`
- Form: `library/messaging/src/web/test/`

Tests use a fake of the channel's API. A change to a wire format also needs one round trip with a real bot.

## Read more

- `packages/docs/content/remote-control.en.md`, `server-api.en.md` (Bot accounts across servers)
