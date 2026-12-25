/**
 * The transport directory's one door (see library-machine's transport for the substance).
 * The transport itself lives in @prismshadow/penguin-library-machine/transport — this
 * re-export keeps the server's own import paths stable, and carries the two pieces that
 * stay server-side: the forward key's spelling and the timings sink the telemetry
 * binding connects (timings.ts).
 */
export {
  MachineConnection,
  MACHINE_SESSION_IFACE,
  MachineSession,
  SESSION_GROUP,
  SESSION_SHAPE_ID,
  attachSessionRegistry,
  closeAllConnections,
  closeConnectionTo,
  connectionTo,
  execFailureText,
  forgetRefusal,
  heldSessionOf,
  onSessionChange,
  passwordSignIn,
  sessionOf,
  PASSWORD_ENV,
} from "@prismshadow/penguin-library-machine/transport";
export type {
  AskpassPlan,
  ExecResult,
  HeldSession,
  MachineChannel,
  SessionListener,
  ShellSession,
} from "@prismshadow/penguin-library-machine/transport";
export type { ShellResult, ShellRunOptions } from "@prismshadow/penguin-library-machine/transport/ssh-session";

/** A stable key for a forward: what a wanted set and its facts are matched by. */
export function forwardKey(spec: {
  direction: string;
  localPort: number;
  remotePort: number;
}): string {
  return `${spec.direction}:${spec.localPort}:${spec.remotePort}`;
}
export type { ForwardFact } from "../../mechanisms/machines.js";
export { emit, round, setTimingsSink, timingsSink } from "./timings.js";
export type { MachineSample, TimingsSink } from "./timings.js";
