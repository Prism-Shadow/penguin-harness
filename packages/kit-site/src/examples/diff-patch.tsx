import { Diff, DiffContent, DiffHeader, DiffStat, DiffTitle } from "@prismshadow/penguin-kit"

const patch = `diff --git a/package.json b/package.json
--- a/package.json
+++ b/package.json
@@ -12,7 +12,7 @@
   "dependencies": {
     "react": "^19.1.0",
-    "react-markdown": "^9.0.0",
+    "react-markdown": "^10.1.0",
     "remark-gfm": "^4.0.1"
   },
@@ -30,4 +30,5 @@
   "scripts": {
     "build": "vite build",
+    "typecheck": "tsc --noEmit"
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
