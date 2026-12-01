/**
 * The machines domain's web half, as the app's composition root and the internal hub read it:
 * the module, the account's provider, and the helpers a test mounts by hand.
 */
export { retryStatus } from "./machine-card";
export { jobFor } from "./machines-view";
export { MachinePicker } from "./machine-picker";
export { readMachine, retryReading, type RetryReading } from "./machines-view";
export { MachinesModule } from "./module";
export {
  MachinesProvider,
  machinesUserEvents,
  publishMachinesChanged,
  subscribeMachinesChanged,
} from "./machines-account";
export { machineConversationViews } from "./offline-history";

export type { MachineChoice } from "./machine-picker";
