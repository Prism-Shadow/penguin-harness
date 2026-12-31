import { expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";

/**
 * Opens a conversation, leaves it for the App Center and comes back. The notice about the model's
 * window stands only on a visit that begins with the window and the Agent's threshold known, so
 * the first one on a freshly loaded page shows none. Expects an English page.
 */
export async function openTwice(page, url, socket) {
  const watched = socket ?? (await watchSocket(page));
  const known = Promise.all(
    [/\/projects\/[^/]+\/models$/, /\/agents\/[^/]+\/config$/].map((path) =>
      watched.nextAnswer((call) => call.method === "GET" && path.test(call.path)),
    ),
  );
  await page.goto(url);
  await known;
  // The composer has read them once its gauge counts against the threshold.
  await expect(page.getByRole("button", { name: /^Context usage .*\/\s?\d/ })).toBeVisible();
  const address = page.url();
  // A phone keeps the sidebar behind the button in its top bar.
  const drawer = page.getByRole("banner").getByRole("button", { name: /^Chats/ });
  const center = page.getByRole("link", { name: /^App Center/ }).filter({ visible: true });
  await expect(drawer.or(center).first()).toBeVisible();
  if (await drawer.isVisible()) await drawer.click();
  await center.click();
  await expect(page).toHaveURL(/\/apps$/);
  // Back only once the conversation is off the screen: before that it is still the first visit. It
  // stays drawn, and is only covered, until the App Center is ready.
  const left = page.locator(
    `[data-workspace-page="chat:${new URL(address).pathname.split("/").at(-1)}"]`,
  );
  await expect(left).toHaveCSS("visibility", "hidden");
  await page.goBack();
  await expect(page).toHaveURL(address);
}
