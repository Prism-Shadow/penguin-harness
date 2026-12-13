/**
 * L1 Reassembly port: triggers in-process module-tree re-assembly when the active plugin set
 * changes. Lives in L1 `library/plugin-host` (keeping `@prismshadow/penguin-server#Reassembly`
 * as its contract ID for existing plugins).
 */
import { Interface, Module, Provide } from "@prismshadow/penguin-core/kernel";
import type { ReassemblyChange } from "@prismshadow/penguin-library-http/plugin-ports";

export type { ReassemblyChange };

/** Triggers in-process App tree re-assembly when the active plugin set changes. */
@Interface("@prismshadow/penguin-server#Reassembly")
export abstract class Reassembly {
  /** Whether the re-assembled tree is the one now running; false when its boot failed and the previous one was restored. */
  abstract reassemble(change?: ReassemblyChange): Promise<boolean>;
}

@Module()
export class AppReassembly {
  @Provide() reassembly!: Reassembly;
  constructor(private readonly run: (change?: ReassemblyChange) => Promise<boolean>) {}
  setup() {
    this.reassembly = { reassemble: this.run };
  }
}
