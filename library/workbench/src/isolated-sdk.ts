// The selected bytes are the only capability of this SDK. No API client, path resolver or writes.
export const isolatedSdk = `
let deliver, connected, received = false;
const selected = new Promise(resolve => { deliver = resolve; });
export function onFileContext(listener) { selected.then(listener); }

window.addEventListener("message", event => {
  if (event.source !== window.parent || event.data?.type !== "penguin:isolated" || !event.ports[0]) return;
  connected?.close();
  connected = event.ports[0];
  document.documentElement.lang = event.data.lang;
  connected.onmessage = ({ data }) => {
    if (data === "ping") return connected.postMessage("pong");
    if (!data?.file || received) return;
    received = true;
    const { file, name, path } = data;
    deliver({ name, path, scope: location.origin, readOnly: true, changes: new EventTarget(),
      read: async () => ({ file, revision: null }) });
  };
  connected.postMessage(received ? "pong" : "ready");
});
`;
