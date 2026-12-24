import type { WorkbenchPackage, WorkbenchResponse } from "@prismshadow/penguin-server/plugin";

type Order = { id: string; name: string; amount: number; due: string; note: string; done: boolean };

/** A code, not a sentence: the page says it in the reader's language (TEXT, `refused`). */
const refused = (error: "name" | "amount"): WorkbenchResponse => ({ status: 400, body: { error } });

export default {
  modules: {
    Workbench: {
      create({ use }) {
        const host = use.host;
        const orders = () => (host.getState() as { orders: Order[] } | null)?.orders ?? [];
        // One change after the other, each on the newest state.
        let last: Promise<unknown> = Promise.resolve();
        const change = (edit: (now: Order[]) => Order[]) =>
          (last = last.catch(() => {}).then(() => host.setState({ orders: edit(orders()) })));
        return {
          api: {
            main: {
              async handle(req): Promise<WorkbenchResponse> {
                const id = /^\/orders\/([\w-]+)$/.exec(req.path)?.[1];
                if (req.path === "/orders" && req.method === "GET")
                  return { body: { orders: orders() } };
                if (id && req.method === "DELETE") {
                  await change((now) => now.filter((order) => order.id !== id));
                  return { body: {} };
                }
                if (
                  (req.path === "/orders" && req.method === "POST") ||
                  (id && req.method === "PUT")
                ) {
                  const sent = req.body as Partial<Order> | null;
                  const name = String(sent?.name ?? "").trim();
                  const amount = Number(sent?.amount);
                  if (!name) return refused("name");
                  if (!(amount >= 0)) return refused("amount");
                  const order: Order = {
                    id: id ?? crypto.randomUUID(),
                    name,
                    amount,
                    due: String(sent?.due ?? ""),
                    note: String(sent?.note ?? ""),
                    done: sent?.done === true,
                  };
                  await change((now) =>
                    id ? now.map((old) => (old.id === id ? order : old)) : [order, ...now],
                  );
                  return { body: { order } };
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
