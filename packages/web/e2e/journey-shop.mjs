/**
 * The site of journey-web-operations.spec: the practice shop people open at
 * https://penguin.ooo/practice/shop/, served from this checkout. It is one page without a server of
 * its own, so whoever opens it has the shop's orders, reports and sign-in in their own browser.
 */
import { readFile } from "node:fs/promises";
import http from "node:http";

const PAGE = new URL("../../landing/public/practice/shop/index.html", import.meta.url);

export async function startShop() {
  const page = await readFile(PAGE);
  const server = http.createServer((req, res) => {
    const found = new URL(req.url, "http://shop").pathname === "/practice/shop/";
    res.writeHead(found ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
    res.end(found ? page : "Not found");
  });
  await new Promise((resolve) => {
    server.listen(Number(process.env.JOURNEY_PORT ?? 0), "127.0.0.1", resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}/practice/shop/`,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
