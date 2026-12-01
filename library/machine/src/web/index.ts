/**
 * The machines domain's web half, as the app's composition root and the internal hub read it:
 * the module, the account's provider, and the helpers a test mounts by hand.
 */
export { retryStatus } from "./machine-card";
export { jobFor } from "./machines-view";
export { MachinePicker } from "./machine-picker";
export { readMachine, retryReading, type RetryReading } from "./machines-view";
export { MachinesModule, registerMachineFleet } from "./module";
export {
  MachinesProvider,
  machinesUserEvents,
  publishMachinesChanged,
  subscribeMachinesChanged,
} from "./machines-account";
export { machineConversationViews } from "./offline-history";
export {
  fleetMachines,
  machinesAccountSnapshot,
  publishMachinesAccount,
  subscribeMachinesAccount,
  useMachines,
  type MachinesAccount,
} from "./machines-account";
export { machineLink, type MachineLink } from "./machine-link";

export type { MachineChoice } from "./machine-picker";
