import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";

// A Workbench must provide main. Browser-First needs no private API or Session of its own.
export default {
  modules: {
    Workbench: {
      create() {
        return { api: { main: { handle: async () => ({ status: 404 }) } } };
      },
    },
  },
} satisfies WorkbenchPackage;
