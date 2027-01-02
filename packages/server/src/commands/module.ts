/**
 * The server runtime's `CommandsModule`: symmetric counterpart to the web runtime's
 * `CommandsModule` (PRFC-0017). Collects `"CommandsModule.commands"` contributions from server
 * domain modules and plugins into a {@link CommandRegistry} and provides {@link Commands}.
 */
import {
  Interface,
  Module,
  Provide,
  type ClassCtx,
  type Slot,
} from "@prismshadow/penguin-core/kernel";
import {
  CommandRegistry,
  type CommandCode,
  type CommandContext,
  type CommandData,
  type CommandDescriptor,
  type CommandOutcome,
  type CommandRegistration,
  type RemoteCommandProvider,
} from "@prismshadow/penguin-core/commands";

@Interface()
export abstract class Commands {
  abstract register(id: string, registration: CommandRegistration): () => void;
  abstract addRemoteProvider(provider: RemoteCommandProvider): () => void;
  abstract list(ctx?: CommandContext): readonly CommandDescriptor[];
  abstract canExecute(id: string): boolean;
  abstract hasHandler(id: string): boolean;
  abstract execute(id: string, input?: unknown, ctx?: CommandContext): Promise<CommandOutcome>;
  abstract executeSync(id: string, input?: unknown, ctx?: CommandContext): boolean;
  abstract watch(listener: () => void): () => void;
}

export interface CommandsSlots {
  /** A headless command contributed by a server module or plugin; its handler is the code half. */
  commands: Slot<CommandData, CommandCode>;
}

@Module()
export class CommandsModule {
  @Provide() commands!: Commands;

  setup({ contributions, effect }: ClassCtx): void {
    const registry = new CommandRegistry();
    const seen = new Map<string, string>();
    for (const c of contributions.commands ?? []) {
      const prior = seen.get(c.id);
      if (prior !== undefined) {
        throw new Error(
          `CommandsModule: duplicate command id "${c.id}" contributed by ${prior} and ${c.from}`,
        );
      }
      seen.set(c.id, c.from);
      const data = c.data as unknown as CommandData;
      const code = c.code as CommandCode;
      effect(
        registry.register(c.id, {
          descriptor: data,
          run: code.run,
          when: code.when,
        }),
      );
    }
    this.commands = registry;
  }
}
