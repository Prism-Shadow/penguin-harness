/**
 * The site of journey-web-operations.spec: a small shop's back office behind a sign-in, with the
 * day's orders on one page and a report form on another. A page asked for without the session
 * cookie leads to the sign-in.
 */
import { randomUUID } from "node:crypto";
import http from "node:http";

export const SHOPKEEPER = { user: "keeper", password: "open sesame" };

const page = (title, body) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>${title}</title>
    <link rel="icon" href="data:,">
    <style>
      body { font: 16px sans-serif; margin: 32px; max-width: 640px; }
      td, th { padding: 6px 16px 6px 0; text-align: left; }
      label { display: block; margin: 12px 0; }
    </style>
  </head>
  <body>
    <nav><a href="/orders">Orders</a> <a href="/report">Daily report</a></nav>
    <h1>${title}</h1>
    ${body}
  </body>
</html>
`;

const field = (label, name, type = "text") =>
  `<label>${label} <input name="${name}" type="${type}"></label>`;

/** Starts the shop. `orders` holds each order's total; `reports` the filed ones, oldest first. */
export async function startShop() {
  const session = randomUUID();
  const orders = [40, 35.5, 24.5];
  const reports = [];

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
    const { pathname } = new URL(req.url, "http://shop");
    const show = (title, body) =>
      res.writeHead(200, { "content-type": "text/html" }).end(page(title, body));
    const go = (location, headers = {}) => res.writeHead(303, { location, ...headers }).end();

    if (pathname === "/signin") {
      if (req.method === "POST" && form.get("password") === SHOPKEEPER.password) {
        return go("/orders", { "set-cookie": `session=${session}; HttpOnly; Path=/` });
      }
      return show(
        "Sign in",
        `<form method="post">${field("User", "user")}${field("Password", "password", "password")}
        <button>Sign in</button></form>`,
      );
    }
    if (!(req.headers.cookie ?? "").includes(`session=${session}`)) return go("/signin");
    if (pathname === "/orders") {
      const rows = orders.map(
        (total, at) => `<tr><td>${at + 1}</td><td class="total">${total.toFixed(2)}</td></tr>`,
      );
      return show(
        "Orders today",
        `<table><tr><th>Order</th><th>Total</th></tr>${rows.join("")}</table>`,
      );
    }
    if (pathname === "/report") {
      if (req.method === "POST") {
        reports.push({ orders: form.get("orders"), total: form.get("total") });
        return go("/report");
      }
      const filed = reports.map((r) => `<li>${Number(r.orders)} orders, ${Number(r.total)}</li>`);
      return show(
        "Daily report",
        `<form method="post">${field("Number of orders", "orders")}${field("Total", "total")}
        <button>File the report</button></form>
        <h2>Filed reports</h2><ul>${filed.join("")}</ul>`,
      );
    }
    res.writeHead(404, { "content-type": "text/html" }).end(page("Not found", ""));
  });
  await new Promise((resolve) => {
    server.listen(Number(process.env.JOURNEY_PORT ?? 0), "127.0.0.1", resolve);
  });
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    orders,
    reports,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
