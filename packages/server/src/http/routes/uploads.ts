/**
 * The composer's upload staging, under the current user (`/api/me/uploads`): each image or file
 * goes up on its own as raw bytes before the message that names it by `uploadId`
 * (@prismshadow/penguin-library-messaging/upload-staging says why and how long it is kept).
 *
 *   POST   /?kind=image|file&name=<file name>&type=<media type>   body: the bytes
 *          (`application/octet-stream`) → 201 { uploadId, size }
 *   DELETE /:uploadId                                             → 204
 *
 * The per-file ceilings are the ones a message's inline parts obey — 20MB for an image, the
 * admin's per-file attachment cap for a file — answered as the same 413 codes, so the composer
 * reads a refused upload exactly as it read a refused message.
 */
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Settings } from "@prismshadow/penguin-library-setting";
import { toAttachmentLimits } from "@prismshadow/penguin-library-setting/attachment-limits";
import type {
  UploadKind,
  UploadStaging,
} from "@prismshadow/penguin-library-messaging/upload-staging";
import { badRequest } from "../validate.js";

/** What this route group reaches — bound by its module (routes/sessions.ts SessionApiRoutes). */
export interface UploadsRouteDeps {
  staging: UploadStaging;
  serverSettingsRepo: Settings;
}

export function uploadsRoutes(deps: UploadsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post("/", async (c) => {
    const kind = c.req.query("kind");
    if (kind !== "image" && kind !== "file") throw badRequest("kind must be image or file.");
    const name = c.req.query("name") ?? "";
    const mime = c.req.query("type") ?? "";
    const length = c.req.header("content-length");
    const declaredSize = length !== undefined && /^\d+$/.test(length) ? Number(length) : null;
    const staged = await deps.staging.put(
      c.var.user.userId,
      { kind: kind as UploadKind, name, mime, declaredSize },
      c.req.raw.body,
      toAttachmentLimits(deps.serverSettingsRepo.getAttachmentLimitsMb()),
    );
    return c.json(staged, 201);
  });

  app.delete("/:uploadId", async (c) => {
    await deps.staging.remove(c.var.user.userId, c.req.param("uploadId"));
    return c.body(null, 204);
  });

  return app;
}
