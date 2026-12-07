/**
 * The sandbox capability's paths in the server: what the platform bundle has always found
 * here. The service, its capability interface and the MODULE half (the assembly that collects
 * the plugins' backends and reads the plugin host by them) are
 * `@prismshadow/penguin-library-sandbox`; this file only re-exports them.
 */
export { SandboxService } from "@prismshadow/penguin-library-sandbox/service";
// Sandbox stays a VALUE re-export: the class carries the interface table's decorations, and a
// `@Use(SandboxModule) sandbox!: Sandbox` field's type reads it through this module's face.
export { Sandbox } from "@prismshadow/penguin-library-sandbox/service";
export type { SandboxSlots } from "@prismshadow/penguin-library-sandbox/service";
export { SandboxModule } from "@prismshadow/penguin-library-sandbox/module";
