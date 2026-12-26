import type { WorkbenchPackage, WorkbenchResponse } from "@prismshadow/penguin-server/plugin";

/** What the Agent is told before the first question. Say here what your app is for. */
const BRIEF = `You help somebody write: you shorten, rephrase, answer letters and find titles.
Give the finished text first and at most one sentence about it. Answer in the language of the
question. You have no tools here, so never announce that you will look something up.`;

type State = "starting" | "running" | "done" | "failed" | "stopped";
/** A question and what became of it. */
type Turn = { id: string; at: number; ask: string; answer: string; state: State };
type Chat = {
  id: string;
  sessionId: string | null;
  turns: Turn[];
  /** An answer came that nobody has seen. */
  unread: boolean;
  /** When it was deleted, for a minute in which that can be undone. */
  removed?: number;
};
const MINUTE = 60_000;
const isBusy = (chat: Chat) => ["starting", "running"].includes(chat.turns.at(-1)?.state ?? "");
const refused = (status: number, error: "text" | "busy" | "gone"): WorkbenchResponse => ({
  status,
  body: { error },
});

export default {
  modules: {
    Workbench: {
      create({ use }) {
        const host = use.host;
        const chats = () => (host.getState() as { chats: Chat[] } | null)?.chats ?? [];
        // One change after the other, each on the newest state. Nothing slow happens in here.
        let last: Promise<unknown> = Promise.resolve();
        const change = (edit: (now: Chat[]) => Chat[]) =>
          (last = last
            .catch(() => {})
            .then(() => {
              const kept = edit(chats()).filter(
                ({ removed }) => !removed || Date.now() - removed < MINUTE,
              );
              return host.setState({ chats: kept });
            }));
        const update = (id: string, edit: (chat: Chat) => Partial<Chat>) =>
          change((now) => now.map((chat) => (chat.id === id ? { ...chat, ...edit(chat) } : chat)));
        /** Changes a turn, if it still is in one of the states `from`. */
        const settle = (id: string, turnId: string, from: State[], part: Partial<Turn>) =>
          update(id, (chat) => {
            const old = chat.turns.find((turn) => turn.id === turnId);
            if (!old || !from.includes(old.state)) return {};
            return {
              unread: chat.unread || part.state === "done" || part.state === "failed",
              turns: chat.turns.map((turn) => (turn === old ? { ...turn, ...part } : turn)),
            };
          });

        /** Puts the question to the Agent. It answers later: `look` sees it. */
        async function start(id: string, turn: Turn) {
          try {
            const chat = chats().find((each) => each.id === id)!;
            // Nobody is there to approve a tool call, so none is allowed. Leave "deny-all" out for
            // an Agent that works with its tools, and take the last sentence out of BRIEF.
            const sessionId =
              chat.sessionId ?? (await host.createSession({ approvalMode: "deny-all" })).sessionId;
            await update(id, () => ({ sessionId }));
            // The question first: the Session takes its title from the beginning.
            const text = chat.sessionId ? turn.ask : `${turn.ask}\n\n---\n${BRIEF}`;
            await host.run(sessionId, [{ text }]);
            await settle(id, turn.id, ["starting"], { state: "running" });
          } catch (error) {
            host.log(`The question didn't reach the Agent: ${String(error)}`);
            await settle(id, turn.id, ["starting"], { state: "failed" });
          }
        }
        /** Writes down what has become of the questions that are still open. */
        async function look() {
          for (const chat of chats().filter(isBusy)) {
            const turn = chat.turns.at(-1)!;
            if (turn.state === "starting") {
              // The server ended before the question was on its way.
              if (Date.now() - turn.at > MINUTE)
                await settle(chat.id, turn.id, ["starting"], { state: "failed" });
              continue;
            }
            const { status, text } = await host.sessionResult(chat.sessionId!);
            if (status === "running") continue;
            const part = {
              state: status === "completed" ? "done" : "failed",
              answer: text,
            } as const;
            await settle(chat.id, turn.id, ["running"], part);
          }
        }
        const shown = () =>
          chats()
            .filter((chat) => !chat.removed)
            .map((chat) => ({
              ...chat,
              title: (chat.sessionId && host.sessionTitle(chat.sessionId)) || chat.turns[0]!.ask,
            }));

        return {
          api: {
            main: {
              async handle(req): Promise<WorkbenchResponse> {
                const sent = (req.body ?? {}) as Record<string, unknown>;
                if (req.path === "/chats" && req.method === "GET") {
                  await look();
                  return { body: { chats: shown() } };
                }
                const [, id = "", what] = /^\/chats\/([\w-]+)(?:\/(\w+))?$/.exec(req.path) ?? [];
                const chat = chats().find((each) => each.id === id);
                // A question, the first one too: the page makes the ids, so it can show both at once.
                if (id && what === "turns" && req.method === "POST") {
                  const ask = String(sent.text ?? "").trim();
                  if (!ask) return refused(400, "text");
                  const turn: Turn = {
                    id: String(sent.id ?? crypto.randomUUID()),
                    at: Date.now(),
                    ask,
                    answer: "",
                    state: "starting",
                  };
                  let isTaken = false;
                  await change((now) => {
                    const old = now.find((each) => each.id === id);
                    if (!old)
                      return [{ id, sessionId: null, turns: [turn], unread: false }, ...now];
                    if ((isTaken = isBusy(old))) return now;
                    // The chat that was written in last stands first.
                    const rest = now.filter((each) => each !== old);
                    return [{ ...old, turns: [...old.turns, turn] }, ...rest];
                  });
                  if (isTaken) return refused(409, "busy");
                  await start(id, turn);
                  return { body: {} };
                }
                if (!chat) return refused(404, "gone");
                const turn = chat.turns.at(-1)!;
                if (what === "retry" && req.method === "POST") {
                  if (isBusy(chat)) return refused(409, "busy");
                  const again: Turn = { ...turn, at: Date.now(), answer: "", state: "starting" };
                  await settle(id, turn.id, ["failed", "stopped"], again);
                  await start(id, again);
                  return { body: {} };
                }
                // The page ends the Agent's work; what was written until then is kept.
                if (what === "stop" && req.method === "POST") {
                  const answer = String(sent.text ?? "");
                  await settle(id, turn.id, ["running"], { state: "stopped", answer });
                  return { body: {} };
                }
                if (!what && req.method === "PUT") {
                  const { unread, removed } = sent;
                  await update(id, () => ({
                    ...(typeof unread === "boolean" ? { unread } : {}),
                    ...(typeof removed === "boolean"
                      ? { removed: removed ? Date.now() : undefined }
                      : {}),
                  }));
                  return { body: {} };
                }
                return refused(404, "gone");
              },
            },
          },
        };
      },
    },
  },
} satisfies WorkbenchPackage;
