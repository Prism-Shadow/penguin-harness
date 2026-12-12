import { CodemodeWorkerPool } from "@prismshadow/penguin-core/codemode";
import {
  Interface,
  Module,
  Provide,
  Use,
  type Opaque,
  type Resources,
} from "@prismshadow/penguin-core/kernel";
import { pushedCodemodeAssetsDir } from "../hmr/asset-archives.js";
import { Hmr, ResourceGroups } from "../hmr/capabilities.js";

/** Versioned HMR resource group for CodeMode runtime state (`codemode_v1:*`). */
export const CODEMODE_RESOURCE_GROUP = "codemode_v1";

/** Registry ID of the handed-over `CodemodeWorkerPool` instance. */
export const CODEMODE_POOL_RESOURCE_ID = `${CODEMODE_RESOURCE_GROUP}:pool`;

@Interface()
export abstract class CodemodePool {
  abstract readonly pool: Opaque<"CodemodeWorkerPool", CodemodeWorkerPool>;
  abstract dispose(): Promise<void>;
  abstract commit(resources: Opaque<"Resources", Resources>): void;
}

@Module({})
export class CodemodePoolModule {
  @Use() private readonly hmr!: Hmr;
  @Use() private readonly resourceGroups!: ResourceGroups;
  @Provide() codemodePool!: CodemodePool;

  setup() {
    const assetsDir = pushedCodemodeAssetsDir(this.hmr.assetsDir());

    const canAdopt = this.resourceGroups.adoptable(CODEMODE_RESOURCE_GROUP);
    const handed = canAdopt
      ? this.hmr.resources.claim<CodemodeWorkerPool>(CODEMODE_POOL_RESOURCE_ID)
      : undefined;

    const pool = handed ?? new CodemodeWorkerPool();

    this.codemodePool = {
      pool,
      dispose() {
        return pool.dispose();
      },
      commit(resources: Resources) {
        pool.setAssetsDir(assetsDir);
        resources.register(CODEMODE_POOL_RESOURCE_ID, pool, () => {
          void pool.dispose();
        });
      },
    };
  }
}
