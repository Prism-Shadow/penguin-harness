/** Multi-session mode's server half: the workers of a conversation, for `penguin worker` and for the board. */
import { Bind, Module, Use } from "@prismshadow/penguin-core/plugin";
import type { CliCommandCode } from "@prismshadow/penguin-core/cli";
import type { Hono } from "hono";
import type {
  Access,
  AppEnv,
  Clock,
  DataLayout,
  SessionIndex,
  Sessions,
  SessionServiceIface,
  Traces,
} from "@prismshadow/penguin-server/plugin";
import { askCommand, listCommand, newCommand, reportCommand, stopCommand } from "../cli.js";
import { ProjectEvents } from "./host.js";
import { workerRoutes } from "./routes.js";
import { Workers } from "./workers.js";

@Module({
  contributes: {
    "PluginCliCommandsProvider.commands": [
      {
        id: "multi-session.cli.ask",
        key: "worker.ask",
        summary: {
          en: "Print the question in which folder each request belongs",
          zh: "打印「每个需求在哪个文件夹里做」的提问",
        },
        access: "member",
      },
      {
        id: "multi-session.cli.new",
        key: "worker.new",
        summary: {
          en: "Open a worker Session for one task in a folder",
          zh: "为一件事在一个文件夹里开一个工作会话",
        },
        access: "member",
      },
      {
        id: "multi-session.cli.list",
        key: "worker.list",
        summary: {
          en: "Show how this conversation's workers stand",
          zh: "查看本对话的工作会话各自的状态",
        },
        access: "member",
      },
      {
        id: "multi-session.cli.stop",
        key: "worker.stop",
        summary: { en: "Stop what a worker does now", zh: "停止一个工作会话正在做的事" },
        access: "member",
      },
      {
        id: "multi-session.cli.report",
        key: "worker.report",
        summary: {
          en: "In a worker: say what came of the work",
          zh: "在工作会话里：说明做得怎么样",
        },
        access: "member",
      },
    ],
    "HttpModule.routes": [
      {
        id: "multi-session.routes",
        prefix: "/api/sessions/:sessionId/workers",
        auth: "user",
        order: 310,
      },
    ],
  },
})
export class MultiSessionModule {
  @Use() private readonly sessions!: Sessions;
  @Use() private readonly sessionService!: SessionServiceIface;
  @Use() private readonly index!: SessionIndex;
  @Use() private readonly traces!: Traces;
  @Use() private readonly layout!: DataLayout;
  @Use() private readonly access!: Access;
  @Use() private readonly clock!: Clock;
  @Use() private readonly events!: ProjectEvents;
  @Bind("multi-session.cli.ask") askCli!: CliCommandCode;
  @Bind("multi-session.cli.new") newCli!: CliCommandCode;
  @Bind("multi-session.cli.list") listCli!: CliCommandCode;
  @Bind("multi-session.cli.stop") stopCli!: CliCommandCode;
  @Bind("multi-session.cli.report") reportCli!: CliCommandCode;
  @Bind("multi-session.routes") routes!: Hono<AppEnv>;

  setup() {
    const { sessions, sessionService, index, traces, layout, access, clock, events } = this;
    const workers = new Workers({
      sessions,
      sessionService,
      index,
      traces,
      layout,
      events,
      now: () => clock.now(),
    });

    this.askCli = askCommand(workers);
    this.newCli = newCommand(workers);
    this.listCli = listCommand(workers);
    this.stopCli = stopCommand(workers);
    this.reportCli = reportCommand(workers);
    this.routes = workerRoutes({ workers, index, access });
  }
}
