/** Operator command for an existing static host. No listener or Harness startup. */
import { Command, Option } from "commander";
import { publishedSites } from "./published-sites.js";

const command = new Command()
  .name("published-sites")
  .addOption(
    new Option("--store <dir>", "dedicated site store")
      .env("PENGUIN_SITE_STORE")
      .makeOptionMandatory(),
  )
  .addOption(
    new Option("--base <url>", "static URL serving <store>/public/")
      .env("PENGUIN_SITE_BASE")
      .makeOptionMandatory(),
  );

function sites() {
  const { store, base } = command.opts<{ store: string; base: string }>();
  return publishedSites(store, new URL(base));
}

command
  .command("deploy <directory>")
  .description("Publish a finished static site and print its new URL")
  .action(async (directory: string) => {
    const url = await sites().deploy(directory);
    console.log(url.href);
  });

command
  .command("withdraw <url>")
  .description("Remove one version and release its unshared files")
  .action((url: string) => sites().withdraw(new URL(url)));

try {
  await command.parseAsync();
} catch (error) {
  command.error(error instanceof Error ? error.message : String(error));
}
