# Input images live in the Session scratchpad; the Trace records a reference

- **Date:** 2026-12-10
- **Type:** feature
- **Scope:** `core`, `amsp`, `trace`, `server`, `web`, `cli`, `docs`
- **PR:** [#2134](https://github.com/Prism-Shadow/penguin-harness/pull/2134)
- **Issue:** [#2104](https://github.com/Prism-Shadow/penguin-harness/issues/2104)

[中文版](2026-12-10-trace-image-paths.zh.md)

Every image sent with a message is now written to the Session scratchpad as `upload-<8hex>.<ext>` and named at the end of the user text by an `[attached image: <path>]` line, on every model. Before, only a model without image input got this. The Agent can now find a picture by path: read it again with `read_file`, crop it, or hand it to a subagent.

On a model that takes images, the image record stays as well, right after the text that names it. Its `image_url` is now `penguin-file:<file name>`, a file in the Session's own scratchpad, instead of a base64 `data:` URL. `GenerativeModel` reads and encodes the file when it assembles the request (new `GenerativeModelConfig.scratchpadDir`). The result is memoized per file (path, mtime and size), so the turn that sends a picture, every later turn and a resumed Session send identical bytes. If the file has been deleted, the request carries one line saying the image is unavailable, and the run continues. A Trace record for a pasted screenshot is now a few dozen bytes instead of megabytes.

Readers:

- `GET …/sessions/:id/trace-image` reads a referenced image from that Session's scratchpad. It answers only when the file stays inside that directory (no traversal, no symlink out) and its bytes are PNG, JPEG, GIF or WebP; otherwise it returns 404 `trace_image_not_found`. Windowed history pages reference these records like inline images. The Web App's own full read carries the reference as recorded.
- No `penguin-file:` reference leaves the Agent API. Its full history read, `live` and every stream frame (run stream, Session stream, and the cookie door's `GET /api/sessions/:id/amsp`) carry `…/sessions/:id/trace-image?name=<file name>` under the door's own prefix instead. That new form of the route serves the image by file name, with the same checks. The AMSP `SessionReader` and the Web App's stream model treat the bytes, the reference and the route URL as one image.
- The chat draws each picture once, from its path line, even though the image record follows. The Trace panel loads a referenced image from the Session's scratchpad.
- On a machine's Session, the hub forwards a referenced image to the machine, because its Trace copy holds only the reference.
- The CLI shows such an image by its path line, as it shows an attached file. `[image]` stays only for an image that no line names, such as one in an old Trace.

Image bytes now count toward the per-message attachment total, together with the files: in a task's `input` and in a steering message. The 20MB per-image cap stays.

Old Traces keep their inline images, which still render and are still sent. See [backward compatibility](2026-12-10-backward-compatibility.md).
