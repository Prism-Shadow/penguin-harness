import type { WorkbenchPackage, WorkbenchResponse } from "@prismshadow/penguin-server/plugin";

type Card = {
  id: string;
  title: string;
  due: string;
  labels: string[];
  stage: string;
  /** When it came into its column, in milliseconds: the newest stands first. */
  since: number;
};
/** `labels` are all that were ever used, the oldest first: a label keeps its color by its place. */
type Board = { cards: Card[]; labels: string[] };

const STAGES = ["todo", "doing", "done"];
/** A code, not a sentence: the page says it in the reader's language (TEXT, `refused`). */
const refused = (error: "title" | "stage"): WorkbenchResponse => ({ status: 400, body: { error } });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export default {
  modules: {
    Workbench: {
      create({ use }) {
        const host = use.host;
        const board = () => (host.getState() as Board | null) ?? { cards: [], labels: [] };
        // One change after the other, each on the newest state.
        let last: Promise<unknown> = Promise.resolve();
        const change = (edit: (now: Card[]) => Card[]) =>
          (last = last
            .catch(() => {})
            .then(() => {
              const cards = edit(board().cards);
              const used = cards.flatMap((card) => card.labels);
              return host.setState({ cards, labels: [...new Set([...board().labels, ...used])] });
            }));
        return {
          api: {
            main: {
              async handle(req): Promise<WorkbenchResponse> {
                const id = /^\/cards\/([\w-]+)$/.exec(req.path)?.[1];
                if (req.path === "/cards" && req.method === "GET") return { body: board() };
                if (id && req.method === "DELETE") {
                  await change((now) => now.filter((card) => card.id !== id));
                  return { body: {} };
                }
                if (
                  (req.path === "/cards" && req.method === "POST") ||
                  (id && req.method === "PUT")
                ) {
                  const sent = req.body as (Partial<Card> & { was?: Partial<Card> }) | null;
                  const title = String(sent?.title ?? "").trim();
                  const stage = String(sent?.stage ?? "");
                  if (!title) return refused("title");
                  if (!STAGES.includes(stage)) return refused("stage");
                  const labels = Array.isArray(sent?.labels) ? sent.labels.map(String) : [];
                  const card: Card = {
                    id: id ?? crypto.randomUUID(),
                    title,
                    due: String(sent?.due ?? ""),
                    labels: [...new Set(labels.map((label) => label.trim()).filter(Boolean))],
                    stage,
                    since: Number(sent?.since) || Date.now(),
                  };
                  // Another window may have changed the card since this one read it: only what
                  // differs from `was` is new. If it was deleted there, it comes back.
                  const was = sent?.was;
                  const edited = Object.fromEntries(
                    Object.entries(card).filter(([key, value]) => !same(value, was?.[key as "id"])),
                  );
                  await change((now) =>
                    now.some((old) => old.id === id)
                      ? now.map((old) => (old.id === id ? { ...old, ...edited } : old))
                      : [...now, card],
                  );
                  return { body: { card } };
                }
                return { status: 404, body: { error: "no such route" } };
              },
            },
          },
        };
      },
    },
  },
} satisfies WorkbenchPackage;
