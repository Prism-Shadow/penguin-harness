/**
 * The machines domain's web half: the machines page (a system app, admin-only); the one live
 * account of the machines, mounted as a session provider — the raw answer in the domain's own
 * store, a resolved projection published to the app's servers seam (state/servers.tsx), and the
 * machines aggregate's subscription — with the reading of the machines registered as the app's
 * fleet at setup, so an app without this module runs none of it; the machines' share of the user
 * event stream (the list changed on this server); and the conversation surfaces that say where a
 * conversation's machine stands — its restart notice above the composer, the cover for its
 * composer while the machine is out of reach, and the offline view and standing its history read
 * waits under.
 */
import { Bind, Module, type ClassCtx } from "@prismshadow/penguin-core/kernel";

import { MachinesPage } from "./machines-page";
import { MachinesProvider, machinesUserEvents, registerMachineFleet } from "./machines-account";

export { registerMachineFleet } from "./machines-account";
import { MachineRestartNotice } from "./machine-restart-notice";
import { useListedAwayCover } from "./machine-cover";
import { machineConversationViews } from "./offline-history";

@Module({
  contributes: {
    "WebAppModule.pages": [
      {
        id: "machines.page",
        key: "machines",
        path: "/machines",
        frame: "shell",
        nav: "none",
        admin: true,
        released: true,
        order: 50,
        title: "Machines",
        titleZh: "机器管理",
        icon: "server",
        app: { order: 30 },
      },
    ],
    "WebAppModule.sessionProviders": [{ id: "machines.provider", order: 5 }],
    "SessionsModule.userEvents": [{ id: "machines.events", order: 5 }],
    "ChatModule.composerNotices": [{ id: "machines.restart-notice", order: 10 }],
    "ChatModule.sessionCovers": [{ id: "machines.session-cover", order: 10 }],
    "ChatModule.offlineHistory": [{ id: "machines.conversation-views", order: 10 }],
  },
})
export class MachinesModule {
  @Bind("machines.page") page = MachinesPage;
  @Bind("machines.provider") provider = MachinesProvider;
  @Bind("machines.events") events = machinesUserEvents;
  @Bind("machines.restart-notice") restartNotice = MachineRestartNotice;
  @Bind("machines.session-cover") sessionCover = useListedAwayCover;
  @Bind("machines.conversation-views") conversationViews = machineConversationViews;
  setup(ctx: ClassCtx): void {
    // The app's fleet reading, undone at the module's own teardown: the kernel drains
    // ctx.effect's disposers on dispose (children first), so a disposed module leaves
    // nothing registered — a boot after it answers nothing about machines.
    ctx.effect(registerMachineFleet());
  }
}
