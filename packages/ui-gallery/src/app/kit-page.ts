/**
 * Runs a bundled Workbench page made of the component kit (`ui/app.tsx`) in its frame. The server
 * compiles such a page when it is opened; here the gallery's own build has done it, and the page's
 * `app.js` is this module, which reads from the address which page it is (mock/workbench-assets.ts).
 */
// The React plugin's development code asks for these, and no document of ours sets them up here.
Object.assign(window, { $RefreshReg$: () => {}, $RefreshSig$: () => (type: unknown) => type });

const pages = import.meta.glob("../../../../plugins/*/workbenches/*/ui/app.tsx");
const id = /\/workbenches\/([^/]+)\/ui\//.exec(location.pathname)?.[1];
const page = Object.keys(pages).find((file) => file.endsWith(`/workbenches/${id}/ui/app.tsx`));
if (page === undefined) throw new Error(`no bundled page for the workbench ${id}`);
await import("./kit-page.css");
await pages[page]!();
