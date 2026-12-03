import { CodemodeWorkerPool } from "@prismshadow/penguin-core/codemode";
import { Interface, Module, Provide, type Opaque } from "@prismshadow/penguin-core/kernel";

@Interface()
export abstract class CodemodePool {
  abstract readonly pool: Opaque<"CodemodeWorkerPool", CodemodeWorkerPool>;
  abstract dispose(): Promise<void>;
}

@Module({})
export class CodemodePoolModule {
  @Provide() codemodePool!: CodemodePool;

  setup() {
    const pool = new CodemodeWorkerPool();
    this.codemodePool = {
      pool,
      dispose: () => pool.dispose(),
    };
  }
}
