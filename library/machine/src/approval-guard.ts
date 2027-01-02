/**
 * The rule on loosening an approval mode (@prismshadow/penguin-library-auth/approval-loosening)
 * for a Session a machine holds. A forward reaches the machine as its admin's sign-in, whoever
 * asked here, so the machine cannot tell the local API token from a person: this server asks
 * the Session's mode first and judges the change before it forwards it.
 */
import type { SessionVia } from "@prismshadow/penguin-library-auth";
import { requireHumanToLoosen } from "@prismshadow/penguin-library-auth/approval-loosening";
import type { ApprovalMode, SessionInfo } from "@prismshadow/penguin-library-session";

/** The end of a Session's own path, behind a machine prefix or not. */
const SESSION = /\/api\/sessions\/[^/]+\/?$/;

/**
 * Throws 403 `human_required` when `request` is the local API token's PATCH to a looser mode.
 * `forward` makes a request the way `request` itself is about to go. An answer returned here is
 * the request's answer: the Session's mode could not be read, for the reason it gives. Null
 * lets the request go on.
 */
export async function guardApprovalLoosening(
  c: { var: { sessionVia: SessionVia } },
  request: Request,
  forward: (request: Request) => Promise<Response | null>,
): Promise<Response | null> {
  if (c.var.sessionVia !== "token" || request.method !== "PATCH") return null;
  if (!SESSION.test(decoded(new URL(request.url).pathname))) return null;
  const body = (await request
    .clone()
    .json()
    .catch(() => null)) as { approvalMode?: ApprovalMode } | null;
  if (body?.approvalMode === undefined) return null;
  const read = await forward(new Request(request.url));
  if (read === null || !read.ok) return read;
  const { session } = (await read.json()) as { session: SessionInfo };
  requireHumanToLoosen(c, session.approvalMode, body.approvalMode);
  return null;
}

/** The path as the machine's router reads it, percent-escapes undone; a malformed one as it is. */
function decoded(pathname: string): string {
  try {
    return decodeURI(pathname);
  } catch {
    return pathname;
  }
}
