# @penguinharness/plugin-webui

## Overview

WebUI plugin management surface built on the L1 `@prismshadow/penguin-library-plugin` substrate: curated marketplace document and picture proxy, server-module approval governance, plugin management HTTP route factories, and browser management pages.

## Boundary

Marketplace curation separates editorial metadata from package installation. The market reader parses a configured or embedded catalog document with fallback to the embedded copy when remote fetches fail or are malformed, while the picture cache proxies and stores only raster assets named by the current document.

Server-module governance implements {@link PluginModules} (declared in `@prismshadow/penguin-library-plugin`) over Project plugin tables, the durable approval ledger, and host re-assembly (`PRFC-0030`, `PRFC-0031`). Installing or explicitly requesting a hybrid plugin writes only this server's machine-local `[plugins.<machineId>]` table rather than the shared table, triggering a re-assembly only when the effective closure changes and undoing the table write if the new tree fails to boot. Built-in add-only modules and administrator actions proceed directly, whereas unapproved external requests from non-admins record a pending ledger entry until an authenticated human administrator decides.

HTTP route factories cover the plugin market, library and registry listings, Agent-scoped plugin and MCP installation, Project installed-plugin management with cancellable install streams, admin server-wide uninstall, and server-module approval endpoints. Narrow route ports (`PluginMachineId`, `PluginAgentConfig`, and `PluginSessions`) decouple these factories from host server classes. On the browser side, `PluginsModule` contributes the management pages to the Web App shell and consumes shared wire types from `@prismshadow/penguin-library-plugin`.

**Non-goals:** No L1 plugin loader, interface checker, transactional prefix engine, or declarative configuration store (owned by `@prismshadow/penguin-library-plugin`), no cold-start system-app relisting or preinstall boot hooks (owned by `@prismshadow/penguin-server`), no browser module JIT compilation (owned by `@prismshadow/penguin-library-toolchain`), no Agent skills or hooks HTTP routes (owned by `@prismshadow/penguin-library-agent`), and no remote CLI command dispatch.

## Invariants

### Machine-local provisioning and human-gated module approval

> Automated server-module provisioning (`PRFC-0030`, `PRFC-0031`) writes only to this server's `[plugins.<machineId>]` table, non-admin requests for unapproved external modules wait for an authenticated human administrator decision, and failed re-assemblies undo the table write.

Mutating shared Project tables leaks machine-local installs across machines, allowing non-admins or automated tokens to activate external server code bypasses trust boundaries, and keeping a failed table write breaks subsequent boots.

### Locked built-in system-app modules

> A built-in add-only package with explicit `preinstall: true` declaring {@link SystemAppModule.apps} cannot be declined or removed through Project plugin-table edits (refused with `409 system_app_module_locked`).

Allowing manual table edits or declines to remove a system-app module leaves shipped system apps unavailable across Projects.

### Allowlisted market pictures and fallback catalog

> The market picture route serves only raster image paths referenced by the active validated market document, and malformed or unreachable remote market documents fall back cleanly to the embedded catalog.

Proxying arbitrary paths turns the market asset route into an open file or network proxy, while surfacing malformed remote catalogs breaks plugin discovery.
