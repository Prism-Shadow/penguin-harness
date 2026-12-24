/**
 * The commands a list of command classes contributes, read off the classes themselves.
 *
 * A host that runs commands in a process of its own (the CLI) starts once per invocation, and a
 * command class needs nothing a module tree gives: it takes no `@Use` field, and both halves of
 * its command are on it — the `contributes` entry its decorator recorded and the `@Bind` field
 * its `setup()` assigns. So the host reads them here instead of booting a tree, which first loads
 * the schema checker and the generated interface table. What the tree checks — each class against
 * its manifest, each entry against the slot's data type — is a property of the build, and the
 * host's tests check it (the CLI's `test/command-trees.test.ts`).
 */
import type { ModuleClass } from "../kernel/decorators.js";
import { fieldsOf, metaOf } from "../kernel/decorators.js";
import type { CliCommandCode, CliCommandMessages, CliCommandSummary } from "./index.js";

/** One collected command: its data half and the code half its class bound. */
export interface ContributedCommand<M extends CliCommandMessages = CliCommandMessages> {
  readonly id: string;
  readonly key: string;
  readonly summary: CliCommandSummary;
  readonly code: CliCommandCode<M>;
}

/** What the class's fields hold once `setup()` has run, by field name. */
type CommandInstance = Record<string, unknown> & { setup?: () => void | Promise<void> };

/**
 * What `classes` contribute to `slot` (`CliCommandsModule.commands`), in the order of the list and
 * of each class's entries. Throws, naming the class, for one that is no command class: undecorated,
 * with a requirement, or with an entry whose code half it leaves unassigned.
 */
export async function contributedCommands<M extends CliCommandMessages>(
  classes: readonly ModuleClass[],
  slot: string,
): Promise<ContributedCommand<M>[]> {
  const commands: ContributedCommand<M>[] = [];
  for (const cls of classes) {
    const meta = metaOf(cls);
    if (meta === undefined) throw new Error(`class '${cls.name}' is not a @Component`);
    const instance = new (cls as unknown as new () => CommandInstance)();
    const fields = fieldsOf(cls);
    if (fields.use.size > 0) {
      const names = [...fields.use.keys()].join("', '");
      throw new Error(`${meta.name}: a command class takes no @Use field ('${names}')`);
    }
    await instance.setup?.();
    const bound = new Map([...fields.bind].map(([field, id]) => [id, instance[field]]));
    for (const entry of meta.contributes?.[slot] ?? []) {
      const code = bound.get(entry.id) as CliCommandCode<M> | undefined;
      if (code === undefined) {
        throw new Error(`${meta.name}: '${entry.id}' has no code half: no @Bind field holds it`);
      }
      commands.push({
        id: entry.id,
        key: entry.key as string,
        summary: entry.summary as unknown as CliCommandSummary,
        code,
      });
    }
  }
  return commands;
}
