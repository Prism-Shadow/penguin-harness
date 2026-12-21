# Composer attachments: many images no longer freeze the tab or fail the send

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `web`, `ui`, `server`, `session`, `messaging`
- **PR:** [#2167](https://github.com/Prism-Shadow/penguin-harness/pull/2167)

[中文版](2026-12-11-composer-image-uploads.zh.md)

Attaching dozens of photos used to stall typing while every image was read into a data URL and drawn at full size, and then fail the send as a bare network error: the whole batch rode one API-socket frame, and past 100MiB the socket closed (thirty phone photos were enough; sixty crashed the tab).

- **Images are prepared off the main thread.** Each picked image is a tile at once, decoded on a worker (`createImageBitmap` + `OffscreenCanvas`, falling back to the page's asynchronous APIs), two at a time. The tile shows a 128px thumbnail; what is sent is a normalized copy, at most 2000px on its long edge and about 1.5MB, re-encoded only when it is larger, in another format, or a non-provider format such as HEIC. A picked original may be up to 50MB; only its normalized copy leaves the browser.
- **Every attachment uploads on its own.** Images and files go up as raw bytes to the new `POST /api/me/uploads` (two at a time, over HTTP) and a message names them by `uploadId`; the server resolves the references before validating the message, so the Trace still records the image inline, only smaller. Staged uploads are kept 24 hours, at most 100 per user, and dropped when a tile is removed or the message is accepted. A server without the route (an older machine), or one already holding the user's 100, gets the attachment inline instead.
- **Each tile shows its state, in one size.** Staged images in the composer are all one 4:3 tile, the picture cropped to fill it (whole when opened), so photos and wide screenshots line up; sent messages keep each image at its own ratio. A spinner while it is processed, a ring filled to the share uploaded, an alert mark with the reason on hover when it fails; a failed upload retries on click. Sending waits for every attachment, with a toast saying why.
- **One message carries at most 20 images.** The composer refuses the excess when it is picked; the task and steer routes answer `400 too_many_images` past it (API callers included), and bytes brought in by reference count toward the per-message attachment total. The limit is on `/api/me` as `uploadLimits.imageMaxCount`.
