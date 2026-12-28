# The live stream sends a conversation's images as links

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `server`, `session`, `trace`, `web`, `docs`
- **PR:** [#2230](https://github.com/Prism-Shadow/penguin-harness/pull/2230)
- **Issue:** [#2198](https://github.com/Prism-Shadow/penguin-harness/issues/2198)

[中文版](2026-12-14-stream-image-links.zh.md)

In an open conversation, the server echoed every photo a person sent back down the same connection at full size, and the reply, and the answer to the send itself, waited behind those frames. On a 1 Mbps link the reply showed 8.7, 27 and 80 seconds after sending 1, 3 and 9 photos, and the send could time out. The Web App's Session stream now writes each image as a link, and the page loads it like any other image of the conversation.

## Details

- **Images go as links on `GET /api/sessions/:sessionId/stream`.** A PNG, JPEG, GIF or WebP `data:` URL in a user's `image_url`, or in the `images` of a tool output (streamed or complete), is written as `/api/sessions/<sessionId>/stream-image/<sha256>`, the hex SHA-256 of the data URL. This applies over HTTP and over the API socket. The channel's buffer, the Trace, the `/amsp` stream, the Agent API and in-process readers still carry the bytes. History reads are unchanged.
- **`GET /api/sessions/:sessionId/stream-image/:digest` answers the image.** Access is the same as for `/stream`. The image comes with its type, `nosniff` and an immutable private cache. Each Session's channel keeps up to 16 MiB of linked images in memory, oldest out first. For an image it has let go, the route reads the record's Trace by the record's timestamp, a subagent's own Trace for a subagent's image. Anything else answers 404 `stream_image_not_found`, for example an input image a model without vision keeps in the scratchpad. The links go with the channel, and a page that resumes a stream from before then is told to resync and rebuilds from history.
- **The Web App draws one picture per image.** A sent photo or a tool screenshot is fetched from the machine the Session lives on, as history references already were. The overlap check counts the stream's link, a history page's reference and inline bytes as the same image.
- **The CLI.** `penguin session log -f --json` follows the same stream, so its live records carry the links. The terminal shows a placeholder for images, as before.
- The server API docs describe the links and the new route, and the CLI docs say what `session log -f --json` prints for an image.
