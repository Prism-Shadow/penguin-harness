/**
 * The new-user guide's server module: reads each step's fact from what the host keeps, remembers
 * the account's guide under a ui_prefs key of its own, and mounts the routes the panel calls.
 *
 * It starts nothing and sends nothing, and keeps no table: with the plugin off, nothing is left
 * running and the web half is not drawn.
 */
import { Bind, Module, Use } from "@prismshadow/penguin-core/plugin";
import type { Hono } from "hono";
import type {
  Access,
  AgentConfig,
  AgentSkills,
  AppEnv,
  Clock,
  DataLayout,
  Log,
  MessagingBindings,
  PluginLibrary,
  ProjectModels,
  Projects,
  SessionActivity,
  SessionDrivers,
  SessionIndex,
  Settings,
  UiPrefsStore,
  Users,
  Workbenches,
} from "@prismshadow/penguin-server/plugin";
import { GuideService } from "./guide.js";
import { guideRoutes } from "./routes.js";

@Module({
  contributes: {
    "HttpModule.routes": [
      {
        id: "GettingStartedModule.routes",
        prefix: "/api/getting-started",
        auth: "user",
        order: 277,
      },
    ],
    "MeRoutes.ownedPrefs": [
      {
        // A step kept as done is a fact the server saw; a plain prefs write could invent one.
        id: "GettingStartedModule.pref",
        key: "gettingStarted",
        message: "gettingStarted is changed through PATCH /api/getting-started, not the prefs.",
      },
    ],
  },
})
export class GettingStartedModule {
  @Use() private readonly access!: Access;
  @Use() private readonly models!: ProjectModels;
  @Use() private readonly projects!: Projects;
  @Use() private readonly sessions!: SessionIndex;
  @Use() private readonly drivers!: SessionDrivers;
  @Use() private readonly activity!: SessionActivity;
  @Use() private readonly bindings!: MessagingBindings;
  @Use() private readonly workbenches!: Workbenches;
  @Use() private readonly library!: PluginLibrary;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly skills!: AgentSkills;
  @Use() private readonly layout!: DataLayout;
  @Use() private readonly prefs!: UiPrefsStore;
  @Use() private readonly settings!: Settings;
  @Use() private readonly users!: Users;
  @Use() private readonly clock!: Clock;
  @Use() private readonly log!: Log;
  @Bind("GettingStartedModule.routes") routes!: Hono<AppEnv>;

  setup() {
    const guide = new GuideService({
      access: this.access,
      models: this.models,
      projects: this.projects,
      sessions: this.sessions,
      drivers: this.drivers,
      activity: this.activity,
      bindings: this.bindings,
      workbenches: this.workbenches,
      library: this.library,
      agentConfig: this.agentConfig,
      skills: this.skills,
      layout: this.layout,
      prefs: this.prefs,
      settings: this.settings,
      users: this.users,
      now: () => this.clock.now(),
      log: (line) => this.log.line(line),
    });
    guide.markArrival();
    this.routes = guideRoutes(guide);
  }
}
