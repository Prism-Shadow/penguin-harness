/**
 * Desktop routes (served by every server; see the setting library's desktop-routes.ts): the route groups moved to the setting domain library
 * (@prismshadow/penguin-library-setting/desktop-routes, services+routes restack S14). This
 * file keeps the @Components that compose them into the platform tree — what the shell's
 * window may ask of the shell is policy, so the binding stays here — and re-exports the moved
 * shapes for the server's own import paths. The shell service arrives as the platform's
 * DesktopApi claim; the moved groups take the setting package's full DesktopService type, so
 * the binding narrows it (the desktop routes touch only the relay members).
 */
import { Hono } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import {
  desktopPrivacySettingsRoutes,
  desktopRoutes,
  desktopTrayRoutes,
  desktopUpdateRoutes,
  desktopWindowRoutes,
} from "@prismshadow/penguin-library-setting/desktop-routes";
import type { DesktopService } from "@prismshadow/penguin-library-setting/desktop-service";
import type { SessionActivity } from "@prismshadow/penguin-library-session/runtime/session-activity";
import type { Terminals } from "@prismshadow/penguin-library-terminal/manager";
import type { Desktop } from "../../hmr/capabilities.js";

export {
  desktopPrivacySettingsRoutes,
  desktopRoutes,
  desktopTrayRoutes,
  desktopUpdateRoutes,
  desktopWindowRoutes,
  type DesktopRouteDeps,
  type DesktopStopDeps,
} from "@prismshadow/penguin-library-setting/desktop-routes";

@Component({
  contributes: {
    "HttpModule.routes": [
      // A session gate, not a token one: the shell stops a server with the session it minted
      // into the data root (`via = desktop`), whoever started that server.
      { id: "DesktopRoutes.routes", prefix: "/api/desktop", auth: "user", order: 5 },
    ],
  },
})
export class DesktopRoutes {
  @Use() private readonly desktop!: Desktop;
  @Use() private readonly sessions!: SessionActivity;
  @Use() private readonly terminals!: Terminals;
  @Bind("DesktopRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    this.routes = desktopRoutes({
      desktop: this.desktop.current() as DesktopService | null,
      work: async () => {
        const jobs = await this.terminals.runningJobs();
        return {
          ...this.sessions.workInProgress(),
          terminals: jobs.length,
          programs: jobs.flat(),
        };
      },
    });
  }
}

@Component({
  contributes: {
    "HttpModule.routes": [
      { id: "DesktopUpdateRoutes.routes", prefix: "/api/desktop/update", auth: "user", order: 10 },
    ],
  },
})
export class DesktopUpdateRoutes {
  @Use() private readonly desktop!: Desktop;
  @Bind("DesktopUpdateRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    this.routes = desktopUpdateRoutes({
      desktop: this.desktop.current() as DesktopService | null,
    });
  }
}

@Component({
  contributes: {
    "HttpModule.routes": [
      { id: "DesktopTrayRoutes.routes", prefix: "/api/desktop/tray", auth: "user", order: 10 },
    ],
  },
})
export class DesktopTrayRoutes {
  @Use() private readonly desktop!: Desktop;
  @Bind("DesktopTrayRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    this.routes = desktopTrayRoutes({
      desktop: this.desktop.current() as DesktopService | null,
    });
  }
}

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "DesktopPrivacySettingsRoutes.routes",
        prefix: "/api/desktop/privacy-settings",
        auth: "user",
        order: 10,
      },
    ],
  },
})
export class DesktopPrivacySettingsRoutes {
  @Use() private readonly desktop!: Desktop;
  @Bind("DesktopPrivacySettingsRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    this.routes = desktopPrivacySettingsRoutes({
      desktop: this.desktop.current() as DesktopService | null,
    });
  }
}

@Component({
  contributes: {
    "HttpModule.routes": [
      { id: "DesktopWindowRoutes.routes", prefix: "/api/desktop/window", auth: "user", order: 10 },
    ],
  },
})
export class DesktopWindowRoutes {
  @Use() private readonly desktop!: Desktop;
  @Bind("DesktopWindowRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    this.routes = desktopWindowRoutes({
      desktop: this.desktop.current() as DesktopService | null,
    });
  }
}
