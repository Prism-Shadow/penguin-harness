import { Interface, Module, Provide } from "@prismshadow/penguin-core/kernel";

/** Where this server's persistent data root lives on disk. */
@Interface()
export abstract class DataRoot {
  abstract readonly root: string;
}

/** Provides a static {@link DataRoot} directory path into a module tree. */
@Module()
export class DataRootModule {
  @Provide() dataRoot!: DataRoot;
  constructor(private readonly root: string) {}
  setup() {
    this.dataRoot = { root: this.root };
  }
}
