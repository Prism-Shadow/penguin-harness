/**
 * What the local API token may not loosen (@prismshadow/penguin-library-auth/approval-loosening,
 * @prismshadow/penguin-library-project/loosening), for a request on its way to a machine. A
 * forward reaches the machine as its admin's sign-in, whoever asked here, so the machine cannot
 * tell the token from a person: this server reads what the machine holds first and judges the
 * change before it forwards it.
 */
import type { SessionVia } from "@prismshadow/penguin-library-auth";
import { requireHumanToLoosen } from "@prismshadow/penguin-library-auth/approval-loosening";
import type { ChatDefaultsDto } from "@prismshadow/penguin-library-project";
import {
  requireHumanToLoosenDefaults,
  requireHumanToLoosenSandbox,
} from "@prismshadow/penguin-library-project/loosening";
import type { ApprovalMode, SessionInfo } from "@prismshadow/penguin-library-session";
import type { SandboxLevel } from "@prismshadow/penguin-library-session/sandbox-ceiling";

/** The end of a Session's own path, behind a machine prefix or not. */
const SESSION = /\/api\/sessions\/[^/]+\/?$/;
/** The end of the path of a Project's new-chat defaults. */
const CHAT_DEFAULTS = /\/api\/projects\/[^/]+\/chat-defaults\/?$/;

type Caller = { var: { sessionVia: SessionVia } };

/**
 * Throws 403 `human_required` when `request` is the local API token's change to a looser
 * approval mode or sandbox of a Session, or to a looser approval mode of new chats. `forward`
 * makes a request the way `request` itself is about to go. An answer returned here is the
 * request's answer: what the machine holds could not be read, for the reason it gives. Null
 * lets the request go on.
 */
export async function guardLoosening(
  c: Caller,
  request: Request,
  forward: (request: Request) => Promise<Response | null>,
): Promise<Response | null> {
  if (c.var.sessionVia !== "token") return null;
  const path = decoded(new URL(request.url).pathname);
  const judge =
    request.method === "PATCH" && SESSION.test(path)
      ? judgeSession
      : request.method === "PUT" && CHAT_DEFAULTS.test(path)
        ? requireHumanToLoosenDefaults
        : null;
  if (judge === null) return null;
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => null);
  // No object is no change: the machine's own route refuses it.
  if (typeof body !== "object" || body === null) return null;
  const read = await forward(new Request(request.url));
  if (read === null || !read.ok) return read;
  judge(c, (await read.json()) as ChatDefaultsDto & { session: SessionInfo }, body);
  return null;
}

/** A PATCH of the Session the machine answered with. */
function judgeSession(
  c: Caller,
  { session }: { session: SessionInfo },
  patch: { approvalMode?: ApprovalMode; sandbox?: Partial<SandboxLevel> | null },
): void {
  if (patch.approvalMode !== undefined) {
    requireHumanToLoosen(c, session.approvalMode, patch.approvalMode);
  }
  if (patch.sandbox) {
    const { mode, network } = session.sandbox;
    requireHumanToLoosenSandbox(
      c,
      { mode, network },
      { mode: patch.sandbox.mode ?? mode, network: patch.sandbox.network ?? network },
    );
  }
}

/** The path as the machine's router reads it, percent-escapes undone; a malformed one as it is. */
function decoded(pathname: string): string {
  try {
    return decodeURI(pathname);
  } catch {
    return pathname;
  }
}
