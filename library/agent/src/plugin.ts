import { Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import type { Paths } from "@prismshadow/penguin-library-http/host-ports";
import type { Log } from "@prismshadow/penguin-library-log";
import type { AgentIndex } from "@prismshadow/penguin-library-project";
import type { Clock } from "@prismshadow/penguin-library-sys";
import { AgentConfigService } from "./agent-config-service.js";
import { AgentConfig, Memory, Snapshots } from "./contract.js";
import { MemoryService } from "./memory-service.js";
import { SnapshotService } from "./snapshot-service.js";

/** Agent config and the index of built-ins it may initialize on first access. */
@Module()
export class AgentConfigProvider {
  @Use() private readonly paths!: Paths;
  @Use() private readonly agents!: AgentIndex;
  @Provide() agentConfig!: AgentConfig;

  setup() {
    this.agentConfig = Object.assign(new AgentConfigService(), {
      paths: this.paths,
      agents: this.agents,
    });
  }
}

/** Agent snapshot service bound to the host's `Paths`, `Log`, and `Clock` capabilities. */
@Module()
export class SnapshotProvider {
  @Use() private readonly paths!: Paths;
  @Use() private readonly log!: Log;
  @Use() private readonly clock!: Clock;
  @Provide() snapshots!: Snapshots;

  setup() {
    this.snapshots = Object.assign(new SnapshotService(), {
      paths: this.paths,
      log: this.log,
      clock: this.clock,
    });
  }
}

/** Agent memory service bound to the host's `Paths` capability and `AgentConfig`. */
@Module()
export class MemoryProvider {
  @Use() private readonly paths!: Paths;
  @Use() private readonly agentConfig!: AgentConfig;
  @Provide() memory!: Memory;

  setup() {
    this.memory = Object.assign(new MemoryService(), {
      paths: this.paths,
      agentConfigService: this.agentConfig,
    });
  }
}

/** Agent config, snapshot, and memory services behind `AgentConfig`, `Snapshots`, and `Memory`. */
@Module({
  children: [AgentConfigProvider, SnapshotProvider, MemoryProvider],
  exports: [AgentConfig, Snapshots, Memory],
})
export class AgentCoreModule {}

export default { modules: [AgentCoreModule] } satisfies Plugin;
