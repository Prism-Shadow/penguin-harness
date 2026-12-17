import { Diff, DiffContent, DiffHeader, DiffStat, DiffTitle } from "@prismshadow/penguin-kit"

import { toolchain } from "../blocks/demo-data"

// “Bump Vite and fix the build”: Vite 7 needs Node 20.19 or later.
const patch = `diff --git a/package.json b/package.json
--- a/package.json
+++ b/package.json
@@ -20,5 +20,5 @@
   "devDependencies": {
     "@vitejs/plugin-react": "^5.0.4",
     "typescript": "^5.9.3",
-    "vite": "^6.3.5"
+    "vite": "^${toolchain.vite}"
   },
@@ -34,3 +34,3 @@
   "engines": {
-    "node": ">=18"
+    "node": ">=20.19"
   }`

export function DiffPatch() {
  return (
    <Diff patch={patch} language="json" className="w-full max-w-2xl">
      <DiffHeader>
        <DiffTitle>package.json</DiffTitle>
        <DiffStat />
      </DiffHeader>
      <DiffContent />
    </Diff>
  )
}
