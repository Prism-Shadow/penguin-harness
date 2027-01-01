/**
 * The images and files staged in an existing Session's composer, kept for as long as the window is
 * open, beside the text its draft cache keeps (draft-cache.ts): looking at another conversation, or
 * a page closed for the limit on open pages, loses neither. Sending empties them; deleting the
 * Session and signing out drop them.
 *
 * The machine is part of the name: the same Session id can be open from two servers, and a staged
 * copy lives on the one it was uploaded to.
 */
import {
  draftUploads,
  forgetDraftUploads,
  type DraftUploads,
} from "@prismshadow/penguin-web/internal";

const nameOf = (sessionId: string, machineId: string | null): string =>
  machineId === null ? sessionId : `${machineId}/${sessionId}`;

export function sessionUploads(
  userId: string,
  projectId: string,
  sessionId: string,
  machineId: string | null,
): DraftUploads {
  return draftUploads(userId, projectId, nameOf(sessionId, machineId));
}

export function forgetSessionUploads(
  userId: string,
  projectId: string,
  sessionId: string,
  machineId: string | null,
): void {
  forgetDraftUploads(userId, projectId, nameOf(sessionId, machineId));
}
