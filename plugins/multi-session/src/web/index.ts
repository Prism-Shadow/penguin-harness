/** The web half (`./web`), which the Web App compiles in at build time: its module and its endpoint wrappers. */
import * as api from "./api";
import { MultiSessionWebModule } from "./module";

export default { modules: [MultiSessionWebModule], api };
