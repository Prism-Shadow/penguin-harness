import type { WorkbenchPackage, WorkbenchResponse } from "@prismshadow/penguin-server/plugin";

type Entry = { id: string; at: string; text: string };
type Ticket = {
  id: string;
  title: string;
  from: string;
  opened: string;
  done: boolean;
  entries: Entry[];
};

export default {
  modules: {
    Workbench: {
      create({ use }) {
        const host = use.host;
        const tickets = () => (host.getState() as { tickets: Ticket[] } | null)?.tickets ?? [];
        // One change after the other, each on the newest state.
        let last: Promise<unknown> = Promise.resolve();
        const change = (edit: (now: Ticket[]) => Ticket[]) =>
          (last = last.catch(() => {}).then(() => host.setState({ tickets: edit(tickets()) })));
        const update = (id: string, edit: (ticket: Ticket) => Ticket) =>
          change((now) => now.map((ticket) => (ticket.id === id ? edit(ticket) : ticket)));
        return {
          api: {
            main: {
              async handle(req): Promise<WorkbenchResponse> {
                const sent = (req.body ?? {}) as Record<string, unknown>;
                const text = (key: string) => String(sent[key] ?? "").trim();
                if (req.path === "/tickets" && req.method === "GET")
                  return { body: { tickets: tickets() } };
                if (req.path === "/tickets" && req.method === "POST") {
                  if (!text("title")) return { status: 400, body: { error: "Enter a title." } };
                  const ticket: Ticket = {
                    id: crypto.randomUUID(),
                    title: text("title"),
                    from: text("from"),
                    opened: new Date().toISOString(),
                    done: false,
                    entries: [],
                  };
                  await change((now) => [ticket, ...now]);
                  return { body: { ticket } };
                }
                const [, id, what] = /^\/tickets\/([\w-]+)\/(entries|done)$/.exec(req.path) ?? [];
                if (id && what === "entries" && req.method === "POST") {
                  if (!text("text")) return { status: 400, body: { error: "Write a note first." } };
                  const entry = {
                    id: crypto.randomUUID(),
                    at: new Date().toISOString(),
                    text: text("text"),
                  };
                  await update(id, (now) => ({ ...now, entries: [...now.entries, entry] }));
                  return { body: { entry } };
                }
                if (id && what === "done" && req.method === "PUT") {
                  await update(id, (now) => ({ ...now, done: sent.done === true }));
                  return { body: {} };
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
