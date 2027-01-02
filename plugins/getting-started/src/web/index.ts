/**
 * The guide's web half (`./web`), which the Web App compiles in at build time: the module that
 * contributes the panel, its Settings page and its word on the first run, and its endpoint
 * wrappers. Drawn only while the plugin's server module runs.
 */
import * as api from "./api";
import { GettingStartedWebModule } from "./module";

export default { modules: [GettingStartedWebModule], api };
