# Browser Workbench preview

With the Penguin CLI installed, run
`published-sites build <workbench-directory> <new-site-directory>`.
Use `published-sites --help` for deploy and withdraw on an existing static host.
Use a trusted Workbench, not the enclosing plugin. The builder bundles the declared
`main` from `pek build`. For older packages without a main the bundler reads
index.ts directly. The iframe entry and assets must be under ui/.

Serve the output under a directory on a dedicated HTTPS origin (localhost for development).
Share the directory URL. It stays in the address bar while the site registers its
worker and opens the original UI in a frame. Paths are not a security boundary.
The site runs the handler locally and stores JSON state in Cache Storage. Clearing
site data loses those edits. The worker is not a sandbox for untrusted apps.

Only relative api/ requests with JSON or no body are supported. No Node built-ins,
session, model, or filesystem service is provided. An App that needs those capabilities
requires another host. Review the UI and its network dependencies before publishing.
