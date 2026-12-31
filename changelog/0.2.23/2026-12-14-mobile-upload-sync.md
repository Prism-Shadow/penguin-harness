# Phone photos: always sent small, uploads that survive a bad link, replies that show after the camera

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`, `session`, `server`
- **PR:** [#2213](https://github.com/Prism-Shadow/penguin-harness/pull/2213)
- **Issue:** [#2198](https://github.com/Prism-Shadow/penguin-harness/issues/2198)

[中文版](2026-12-14-mobile-upload-sync.zh.md)

On a phone, a camera photo picked through **Upload file** went up whole (9 MB on mobile data) and the model's file reader then refused it at its 5 MB image limit. A HEIC photo only said it could not be read. And after sending a photo, the reply often did not stream in until the page was reloaded: opening the camera sends the page to the background, the phone drops its connection, and the page kept waiting on the dead one.

- **Photos picked as files join the images.** A JPEG, PNG, WebP, GIF, AVIF or HEIC chosen through **Upload file** (on a phone that entry opens the camera too) is normalized on the device like a dropped or pasted image: at most 2000 px and about 1.5 MB. SVGs and other files stay files. A HEIC photo whose type the browser left empty is recognized by its extension.
- **Decoding falls back step by step.** `createImageBitmap` honouring the EXIF orientation, then without the option, then an `<img>` element on the page (which reads Safari's HEIC). A small JPEG that its EXIF turns is re-encoded upright instead of being sent as is.
- **HEIC says what to do.** A HEIC photo the browser cannot decode gets its own message on the tile: set the camera to JPEG, or share the photo as a JPEG.
- **Uploads ride out a bad link.** One upload at a time. An upload that loses its connection, or makes no progress for 30 seconds, is sent again by itself up to five times (1 s, doubling to 16 s, or at once when the network or the page comes back); the tile stays on "uploading" meanwhile, and only then stops on the error, where a tap retries it.
- **The connection is checked when the page comes back, and before a message goes out.** When the page returns from the background, or a call is about to be sent, a socket that has heard nothing for 30 seconds is replaced first, so the message rides a live connection. A socket closed for silence is dropped immediately rather than after the browser's close handshake, which on a dead link could take a minute while every call was sent into it.
- **A cut-off upload is not a server error.** An upload whose connection drops midway is answered as a bad request and leaves nothing staged, instead of being logged as an unhandled server exception.
