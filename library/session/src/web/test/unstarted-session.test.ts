/**
 * Discarding a Session whose first Task was refused (features/chat/unstarted-session.ts), with
 * the real sessions store and the real delete wrapper against the fetch fake.
 *
 * - The id is marked deleted in the list before the delete request goes out, so no list
 *   snapshot answered after that can bring the row back.
 * - A delete that fails settles quietly, and the id stays marked deleted.
 * - The next Session for the same message is asked for under another key, since the server answers
 *   the first one with the Session being deleted. Other messages' keys stay as they are.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { deleteSession, createSessionsStore } from "@prismshadow/penguin-web/internal";
import {
  discardUnstartedSession,
  sessionKey,
} from "@prismshadow/penguin-library-session/web/chat/unstarted-session";
import { apiError, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

let store: ReturnType<typeof createSessionsStore>;
beforeEach(() => {
  store = createSessionsStore();
  store.setState({ projectId: "p", agentIds: ["a1"] });
});
const deps = () => ({ remove: store.getState().remove, deleteSession });

describe("discarding an unstarted Session", () => {
  it("marks the id deleted before the delete request goes out", async () => {
    let markedWhenAsked: boolean | null = null;
    const fetch = stubFetch(() => {
      markedWhenAsked = store.getState().deletedSessionIds.has("session-new");
      return new Response(null, { status: 204 });
    });
    await discardUnstartedSession("session-new", "k", deps());
    expect(fetch.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      "DELETE /api/sessions/session-new",
    ]);
    expect(markedWhenAsked).toBe(true);
  });

  it("settles quietly when the delete fails, and the id stays marked deleted", async () => {
    stubFetch(() => apiError(500, "internal"));
    await expect(discardUnstartedSession("session-new", "k", deps())).resolves.toBeUndefined();
    expect(store.getState().deletedSessionIds.has("session-new")).toBe(true);
  });

  it("asks for the message's next Session under a key of its own", async () => {
    stubFetch(() => new Response(null, { status: 204 }));
    expect(sessionKey("again")).toBe("again");
    const keys = [];
    for (const id of ["session-1", "session-2"]) {
      void discardUnstartedSession(id, "again", deps());
      keys.push(sessionKey("again"));
    }
    expect(new Set(["again", ...keys]).size).toBe(3);
    expect(sessionKey("other")).toBe("other");
  });
});
