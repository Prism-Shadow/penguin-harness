/** Operator command for an existing static host. No listener or Harness startup. */
import { Command, Option } from "commander";
import { buildSite } from "./build-site.js";
import { publishedSites } from "./published-sites.js";

const command = new Command()
  .name("published-sites")
  .addOption(new Option("--store <dir>", "dedicated site store").env("PENGUIN_SITE_STORE"))
  .addOption(
    new Option("--base <url>", "static URL serving <store>/public/").env("PENGUIN_SITE_BASE"),
  );

function sites() {
  const { store, base } = command.opts<{ store: string; base: string }>();
  if (!store || !base) command.error("Provide --store and --base for deploy or withdraw");
  return publishedSites(store, new URL(base));
}

command
  .command("build <workbench> <output>")
  .description("Bundle a trusted HTML Workbench into a new static site directory")
  .action(buildSite);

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
