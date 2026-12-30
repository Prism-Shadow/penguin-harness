import type { WorkbenchPackage, WorkbenchResponse } from "@prismshadow/penguin-server/plugin";

type Order = {
  id: string;
  name: string;
  kind: string;
  amount: number;
  due: string;
  note: string;
  done: boolean;
};
const KINDS = ["sale", "repair", "rental"];

/** A code, not a sentence: the page says it in the reader's language (TEXT, `refused`). */
const refused = (error: "name" | "kind" | "amount"): WorkbenchResponse => ({
  status: 400,
  body: { error },
});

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
                  const sent = req.body as (Partial<Order> & { was?: Partial<Order> }) | null;
                  const name = String(sent?.name ?? "").trim();
                  // An empty field comes as null, which Number() takes for 0.
                  const amount = Number(sent?.amount ?? NaN);
                  const kind = String(sent?.kind ?? "");
                  if (!name) return refused("name");
                  if (!KINDS.includes(kind)) return refused("kind");
                  if (!(amount >= 0)) return refused("amount");
                  const order: Order = {
                    id: id ?? crypto.randomUUID(),
                    name,
                    kind,
                    amount,
                    due: String(sent?.due ?? ""),
                    note: String(sent?.note ?? ""),
                    done: sent?.done === true,
                  };
                  // Another window may have changed the order since this one read it: only what
                  // differs from `was` is new. If it was deleted there, it comes back.
                  const { was } = sent!;
                  const edited = Object.fromEntries(
                    Object.entries(order).filter(([key, value]) => value !== was?.[key as "id"]),
                  );
                  await change((now) =>
                    now.some((old) => old.id === id)
                      ? now.map((old) => (old.id === id ? { ...old, ...edited } : old))
                      : [order, ...now],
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
