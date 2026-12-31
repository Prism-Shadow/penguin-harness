/**
 * The slice of the app's `internal` face the terminal list reads, from the leaf modules that
 * define it: the machine map (lib/terminal-machines), the sign-in probe and the socket's answer
 * deadline. A suite that re-imports the list per test (vi.resetModules, for a fresh store) mocks
 * `@prismshadow/penguin-web/internal` with this, so each test evaluates these few modules and not
 * the whole face (several hundred modules, with React and the kit behind them) — that import, nine
 * times over, was what pushed terminal-list.test.ts past its deadline on a loaded machine.
 *
 * The values are the real ones: these are re-exports, not stand-ins.
 */
export { probeSession } from "../../src/api/session-probe";
// Through the stand-in, which the app's own imports of the socket resolve to (vitest.config.ts).
export { ANSWER_TIMEOUT_MS } from "../socket-stand-in";
export { apiUrl } from "../../src/lib/server-context";
export {
  machineForTerminal,
  rememberTerminalMachine,
  setTerminalMachines,
  terminalSources,
  terminalUrl,
} from "../../src/lib/terminal-machines";
