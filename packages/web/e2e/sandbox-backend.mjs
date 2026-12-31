/**
 * A sandbox backend with settings, which only a server that runs one names: its page
 * (`/settings/access/<package>`) and its row on Agent access are drawn from the server's answer,
 * so the answer gets one more group, in the shape of a group the server does send.
 */
import { watchSocket } from "./api-socket.mjs";

export const BACKEND = "@penguinharness/sandbox-seatbelt";

/** Installed before `goto`, signed in as the administrator. */
export async function withSandboxBackend(page) {
  const path = "/api/admin/plugin-config";
  const { plugins } = await (await page.request.get(process.env.BASE_URL + path)).json();
  const sent = plugins.find((group) => group.plugin !== undefined);
  const group = {
    ...sent,
    name: "sandbox-seatbelt",
    plugin: BACKEND,
    pluginTitle: "Seatbelt",
    pluginTitleZh: "Seatbelt",
  };
  const socket = await watchSocket(page);
  socket.answer("GET", path, { status: 200, body: { plugins: [...plugins, group] } });
}
