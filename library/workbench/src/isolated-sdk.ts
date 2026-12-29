// Served in place of the signed-in page SDK on a workbench site. Nothing from
// the app's document, API base, cookies or session transport crosses this port.
export const isolatedSdk = `
let deliver;
const selected = new Promise(resolve => { deliver = resolve; });
export function onFileContext(callback) { selected.then(callback); }

function apply({lang, dark, fontSize, vars, attrs}) {
  const root = document.documentElement;
  root.lang = lang;
  root.classList.toggle("dark",dark);
  root.style.colorScheme = dark ? "dark" : "light";
  root.style.fontSize = fontSize;
  for (const [name,value] of Object.entries(vars)) root.style.setProperty(name,value);
  for (const [name,value] of Object.entries(attrs)) root.setAttribute(name,value);
}

function connect(event) {
  if (event.source !== window.parent || event.data?.type !== "penguin:isolated" || !event.ports[0]) return;
  window.removeEventListener("message",connect);
  const port = event.ports[0];
  function call(op, payload={}) {
    return new Promise((resolve,reject) => {
      const {port1,port2}=new MessageChannel();
      port1.onmessage=({data})=>{
        port1.close();
        if (data.error) reject(Object.assign(new Error(data.error),{status:data.status}));
        else resolve(data.value);
      };
      port.postMessage({op,...payload},[port2]);
    });
  }
  const {file,theme}=event.data;
  apply(theme);
  port.onmessage=({data})=>{
    if (data === "ping") port.postMessage("pong");
    else if (data.theme) apply(data.theme);
    else if (file && data.version) {
      file.version=data.version;
      file.changes.dispatchEvent(new Event("change"));
    }
  };
  port.postMessage("ready");
  if (!file) return;
  file.changes = new EventTarget();
  file.read = () => call("read");
  file.pin = enabled => call("pin",{enabled});
  file.readPinned = path => call("pinned",{path});
  if (file.canCite) file.addReference = (anchor,excerpt,version) => call("cite",{anchor,excerpt,version});
  if (!file.readOnly) file.saveText = (text,version) => call("save",{blob:new Blob([text]),version});
  deliver(file);
}
window.addEventListener("message",connect);
`;
