/**
 * The browser runtime's singleton command registry (PRFC-0017).
 *
 * Holds static `CommandsModule.commands` contributions, scoped live registrations (including
 * global shortcuts registered through `lib/shortcuts/dispatcher.ts`), and federated remote
 * providers (such as `/api/command` offers from the server and desktop host). Both human UI
 * surfaces and a future browser-side harness execute commands through this one registry.
 */
import {
  CommandRegistry,
  type CommandContext,
  type CommandDescriptor,
  type CommandOutcome,
  type CommandRegistration,
  type RemoteCommandProvider,
} from "@prismshadow/penguin-core/commands";

export const webCommands = new CommandRegistry();

/** Executes a local or federated command by id, returning its structured outcome. */
export function executeCommand<I = unknown, O = unknown>(
  id: string,
  input?: I,
  ctx?: CommandContext,
): Promise<CommandOutcome<O>> {
  return webCommands.execute<I, O>(id, input, ctx);
}

/** Registers a scoped command handler on the browser runtime; returns the unregister callback. */
export function registerCommand<I = unknown, O = unknown>(
  id: string,
  registration: CommandRegistration<I, O>,
): () => void {
  return webCommands.register<I, O>(id, registration);
}

/** Whether `id` currently has an available local handler or federated remote offer. */
export function canExecuteCommand(id: string): boolean {
  return webCommands.canExecute(id);
}

/** Lists discoverable local and federated command descriptors in the browser runtime. */
export function listCommands(ctx?: CommandContext): readonly CommandDescriptor[] {
  return webCommands.list(ctx);
}

/** Attaches a federated remote command provider to the browser runtime registry. */
export function addRemoteCommandProvider(provider: RemoteCommandProvider): () => void {
  return webCommands.addRemoteProvider(provider);
}

/** Subscribes to changes in registered local handlers or federated remote offers. */
export function watchCommandRegistry(listener: () => void): () => void {
  return webCommands.watch(listener);
}

/** Synchronous dispatch fast-path used by the window keydown shortcut listener. */
export function executeCommandSync(id: string, input?: unknown, ctx?: CommandContext): boolean {
  return webCommands.executeSync(id, input, ctx);
}
